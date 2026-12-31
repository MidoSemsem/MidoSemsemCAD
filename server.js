import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const UNPACKED_DIR = path.join(__dirname, 'unpacked');
const INDEX_HTML = path.join(PUBLIC_DIR, 'index.html');
const PKG_JSON = path.join(__dirname, 'package.json');

// Spec Item #31 & Merge 3.1: Single matching version-timestamp-commitHash from unpacked/build-meta.json
function computeBuildVersion() {
  try {
    const metaPath = path.join(UNPACKED_DIR, 'build-meta.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta && typeof meta.buildVersion === 'string' && meta.buildVersion.trim()) {
        return meta.buildVersion.trim();
      }
    }
  } catch (_e) {
    // Fallback below if build-meta.json is unavailable
  }
  let pkgVersion = '1.1.98';
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG_JSON, 'utf8'));
    if (pkg && pkg.version) pkgVersion = String(pkg.version);
  } catch (_e) {
    // Fallback to default version
  }
  let mtime = new Date();
  try {
    const appStat = fs.statSync(path.join(UNPACKED_DIR, 'app.js'));
    if (appStat && appStat.mtime) mtime = appStat.mtime;
  } catch (_e) {
    // Fallback to current clock
  }
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${String(mtime.getFullYear()).slice(-2)}${pad(mtime.getMonth() + 1)}${pad(mtime.getDate())}-${pad(mtime.getHours())}${pad(mtime.getMinutes())}`;
  return `${pkgVersion}-${stamp}-dev`;
}

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/vendor/fflate.js', (_req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'fflate', 'umd', 'index.js'));
});
app.use('/unpacked', express.static(UNPACKED_DIR, { maxAge: 0, etag: true }));
app.use(express.static(PUBLIC_DIR, { index: false }));

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, version: computeBuildVersion() });
});

app.get('*', (_req, res) => {
  const version = computeBuildVersion();
  const html = fs.readFileSync(INDEX_HTML, 'utf8').replace('__BUILD_VERSION__', version);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.status(200).send(html);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MidoSemsemCAD Studio (${computeBuildVersion()}) listening on http://0.0.0.0:${PORT}`);
});
