#!/usr/bin/env node
/**
 * MidoSemsemCAD Non-Skippable Build Gate (Review Item #7)
 *
 * Runs three mandatory gates in order. There is no flag to skip any gate.
 * Any failure prints the exact failing gate name and exits non-zero.
 *
 *   GATE 1 [syntax-check]       : node --check on all JS entrypoints & engine modules
 *   GATE 2 [engine-unit-tests]  : node scripts/test-engine-and-fixtures.mjs
 *   GATE 3 [browser-smoke]      : boot built app on an ephemeral port, open in Chromium,
 *                                 click 1-Up, 3D, and Montage tabs, verify every tab
 *                                 reports clicked/active, assert 0 console errors & 0 page errors.
 */
import { spawn, spawnSync } from 'child_process';
import { createRequire } from 'module';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function failGate(gateName, reason) {
  console.error(`\n[BUILD GATE FAILED] ${gateName}: ${reason}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// GATE 1: Syntax & parse check across all runtime JS files
// ---------------------------------------------------------------------------
function runSyntaxGate() {
  const gateName = 'GATE 1 [syntax-check]';
  const files = [
    'server.js',
    'unpacked/evdEngine.js',
    'unpacked/tray25050835.js',
    'unpacked/extendedBoxLibrary.js',
    'unpacked/buildAFamilies.js',
    'unpacked/engineFixes.js',
    'unpacked/studioUI.js',
    'scripts/apply-spec-patches.mjs',
    'scripts/build-gate.mjs',
    'unpacked/app.js',
  ];
  for (const rel of files) {
    const res = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      failGate(gateName, `${rel} failed syntax check:\n${res.stderr || res.stdout}`);
    }
  }
  console.log(`[PASS] ${gateName} (${files.length} files clean)`);
}

// ---------------------------------------------------------------------------
// GATE 2: Engine geometry, EVD importer & verifier unit/fixture suite
// ---------------------------------------------------------------------------
function runUnitTestsGate() {
  const gateName = 'GATE 2 [engine-unit-tests]';
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'test-engine-and-fixtures.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    failGate(gateName, `unit/fixture tests failed:\n${res.stdout}\n${res.stderr}`);
  }
  const summaryLine = (res.stdout || '').trim().split('\n').pop() || 'all passed';
  console.log(`[PASS] ${gateName} (${summaryLine})`);
}

// ---------------------------------------------------------------------------
// GATE 3: Live browser smoke (1-Up, 3D, Montage tabs + 0 console/page errors)
// ---------------------------------------------------------------------------
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch (_e) {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  const candidates = [
    'playwright',
    '/usr/local/share/bun-global/node_modules/playwright',
    '/usr/local/lib/node_modules/playwright',
  ];
  for (const id of candidates) {
    try {
      return req(id);
    } catch (_e) {
      // try next path
    }
  }
  return null;
}

async function runBrowserSmokeGate() {
  const gateName = 'GATE 3 [browser-smoke]';
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
  }
  const pw = loadPlaywright();
  if (!pw || !pw.chromium) {
    failGate(gateName, 'Playwright Chromium is unavailable — browser smoke gate cannot be skipped.');
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverStderr = '';
  serverProc.stderr.on('data', (chunk) => {
    serverStderr += chunk.toString();
  });

  let browser = null;
  try {
    const healthy = await waitForHealth(`${baseUrl}/health`, 10000);
    if (!healthy) {
      failGate(gateName, `built server failed to become healthy on ${baseUrl}: ${serverStderr}`);
    }

    browser = await pw.chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore benign container WebSocket HMR warnings if any, never ignore app/runtime errors
        if (!/WebSocket connection.*ws:/i.test(text)) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err && err.stack ? err.stack : err));
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 20000 });
    await page.waitForSelector('[data-testid="preview-box-header"]', { timeout: 10000 });

    const tabsToCheck = [
      { name: '1-Up', selector: 'button[title="1-Up Design"]', activeClass: 'border-sky-600' },
      { name: '3D', selector: 'button[title="3D Fold"]', activeClass: 'border-emerald-600' },
      { name: 'Montage', selector: 'button[title^="Montage"]', activeClass: 'border-sky-600' },
      { name: '1-Up (return)', selector: 'button[title="1-Up Design"]', activeClass: 'border-sky-600' },
    ];

    const clickedTabs = [];
    for (const tab of tabsToCheck) {
      const btn = page.locator(tab.selector).first();
      const visible = await btn.isVisible().catch(() => false);
      if (!visible) {
        failGate(gateName, `tab button "${tab.name}" (${tab.selector}) is not visible`);
      }
      await btn.click();
      await page.waitForTimeout(350);
      const cls = (await btn.getAttribute('class')) || '';
      if (!cls.includes(tab.activeClass)) {
        failGate(gateName, `tab "${tab.name}" did not report active after click (class="${cls}")`);
      }
      clickedTabs.push(tab.name);
    }

    if (pageErrors.length > 0) {
      failGate(gateName, `${pageErrors.length} page error(s):\n${pageErrors.join('\n')}`);
    }
    if (consoleErrors.length > 0) {
      failGate(gateName, `${consoleErrors.length} console error(s):\n${consoleErrors.join('\n')}`);
    }

    console.log(
      `[PASS] ${gateName} (tabs clicked: ${clickedTabs.join(' -> ')}; runtime clean)`
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    serverProc.kill('SIGTERM');
  }
}

async function main() {
  console.log('Running MidoSemsemCAD non-skippable build gate...');
  runSyntaxGate();
  runUnitTestsGate();
  await runBrowserSmokeGate();
  console.log('ALL BUILD GATES PASSED.');
}

main().catch((err) => {
  failGate('BUILD GATE [unexpected-error]', String(err && err.stack ? err.stack : err));
});
