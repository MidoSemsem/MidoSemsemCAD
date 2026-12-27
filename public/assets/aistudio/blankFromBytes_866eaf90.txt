/**
 * The blank's own size, read straight from a file's bytes, without the template library or the identification.
 *
 * The Studio's import screen saves a type and prints that type's blank, so it needs the blank and nothing else. It
 * used to measure the frame over the whole cutting layer, which printed 745.25 x 250.50 mm for a 507.25 mm blank
 * (register C-005). Reading it through the full report instead would pull the 3.8 MB template library and the
 * matcher into a build that has no use for either, so this reads the geometry and the outline only.
 *
 * The choice of which drawing to measure follows the report reader: the main drawing the file names, when it holds
 * geometry, otherwise the first drawing that does.
 */
import { unzlibSync } from 'fflate';
import { readOleStreams } from './evdReader';
import { readEvdGeometry, type EvdGeometryInfo } from './evdGeometry';
import { readEvdLibrary } from './evdLibrary';
import { readBeziers } from '../../standalone/evdBezier';
import { findBlankOutline, type BlankOutline } from './blankOutline';

interface Candidate {
  path: string;
  geo: EvdGeometryInfo;
  buf: Uint8Array;
  geometry: boolean;
}

export function blankFromBytes(bytes: Uint8Array): BlankOutline | null {
  let library: ReturnType<typeof readEvdLibrary> = null;
  try { library = readEvdLibrary(bytes); } catch { library = null; }

  const candidates: Candidate[] = [];
  for (const s of readOleStreams(bytes)) {
    if (s.name !== 'ZContents') continue;
    let buf: Uint8Array;
    try { buf = unzlibSync(s.bytes); } catch { continue; }
    let geo: EvdGeometryInfo;
    try { geo = readEvdGeometry(buf); } catch { continue; }
    const geometry = geo.shapes.some((sh) => (sh.kind === 'line' || sh.kind === 'arc') && Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) > 1e-6);
    candidates.push({ path: s.path, geo, buf, geometry });
  }
  if (candidates.length === 0) return null;

  const mainPath = library?.mainDrawing ? `${library.mainDrawing.path}/ZContents` : null;
  const chosen =
    candidates.find((c) => c.path === mainPath && c.geometry) ??
    candidates.find((c) => c.geometry) ??
    candidates[0];

  let beziers: ReturnType<typeof readBeziers> = [];
  try { beziers = readBeziers(chosen.buf); } catch { beziers = []; }
  return findBlankOutline(chosen.geo.shapes, beziers);
}
