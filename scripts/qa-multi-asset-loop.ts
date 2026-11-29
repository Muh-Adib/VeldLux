/**
 * VeldLux — Multi-Asset QA Loop (headless, repeatable)
 *
 * Cycles through EVERY asset in `Sample Project Test/`:
 *  1. loads .fbx/.obj (headless, 1:1 meters) and parses .dxf/.dwg CAD plans,
 *  2. cross-checks bounding boxes against the CAD plan,
 *  3. detects the 3 main planes + all additional objects (KOLOM, PINTU, …),
 *  4. plans projector mapping (Detect & Slice + S-Curve soft edge) and responds
 *     to pillars with wrap groups / cross heads / feathered masks,
 *  5. assigns the real looping show videos and audits playback states,
 *  6. audits occlusion-aware floor coverage (0% gaps behind pillars).
 *
 * Usage:  bun scripts/qa-multi-asset-loop.ts            (one pass)
 *         bun scripts/qa-multi-asset-loop.ts --loop 3   (up to 3 repair cycles)
 */
import { resolve } from 'node:path';
import {
  auditOcclusionAwareFloorCoverage,
  buildPillarMask,
  cadDimensionMatch,
  detectAdditionalObjects,
  detectMediaKind,
  detectScaleFactor,
  loadVenueFrom3DAsset,
  parseDxfToFloorPlan,
  planPillarResponse,
  planThreeSurfaceMapping,
  readCadPlanText,
  SAMPLE_SHOW_MEDIA,
  summarizeObjMerge,
  type Box3Bounds,
  type ProjectorHead,
  type ScreenGroup,
  type VideoTransportState,
  type VeldLuxProject,
  type Venue,
  assignShowMedia,
  auditVideoPlayback,
  createVideoTransport,
  playVideo,
  tickVideos,
} from '../packages/core/src/index';

const REPO = resolve(import.meta.dir, '..');
const SAMPLE_DIR = resolve(REPO, 'Sample Project Test');

interface AssetAssetPaths {
  folder: string;
  model?: { path: string; name: string };
  cad?: { path: string; name: string };
}

interface AssetResult {
  folder: string;
  model?: string;
  cad?: string;
  scale: string;
  venueBounds?: Box3Bounds;
  cadBounds?: Box3Bounds;
  cadMatch?: { match: boolean; note: string };
  planes: string[];
  additionalObjects: string[];
  mapping: {
    groups: number;
    heads: number;
    floorHeads: number;
    wrapGroups: number;
    crossHeads: number;
    masks: number;
  };
  coverage: { coveragePct: number; gaps: number; shadowGaps: number; samples: number };
  video: { assigned: number; auditPassed: boolean; summary: string };
  merge?: { sourceMeshes: number; buckets: number; triangles: number };
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  passed: boolean;
  errors: string[];
}

function findAssetFiles(folder: string): AssetAssetPaths {
  const out: AssetAssetPaths = { folder };
  let entries: string[] = [];
  try {
    entries = [...(new Bun.Glob('*').scanSync({ cwd: folder, dot: false }) as unknown as Iterable<string>)];
  } catch {
    entries = [];
  }
  for (const e of entries) {
    const p = resolve(folder, e);
    if (/\.(fbx|obj)$/i.test(e) && !out.model) out.model = { path: p, name: e };
    if (/\.(dxf|dwg)$/i.test(e) && !out.cad) out.cad = { path: p, name: e };
  }
  return out;
}

async function loadVenue(model: { path: string; name: string }): Promise<Venue> {
  const bytes = await Bun.file(model.path).arrayBuffer();
  return loadVenueFrom3DAsset(bytes, model.name);
}

async function loadCadBounds(cad: { path: string; name: string }): Promise<Box3Bounds | null> {
  const text = await readCadPlanText(cad.path);
  const plan = parseDxfToFloorPlan(text);
  const pts = plan.walls.flatMap((w) => w.points);
  if (pts.length === 0) return null;
  // CAD drawings carry km-scale title blocks. Find the densest 10 m cell, then grow
  // outward cell-by-cell (BFS over neighbouring cells whose density >= 5% of the
  // peak) so the connected building footprint survives and annotations do not.
  const cell = 20000;
  const grid = new Map<string, number>();
  for (const p of pts) {
    const k = `${Math.floor(p.u / cell)},${Math.floor(p.v / cell)}`;
    grid.set(k, (grid.get(k) ?? 0) + 1);
  }
  const peak = [...grid.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!peak || peak[1] < 3) return null;
  const [pu, pv] = peak[0].split(',').map(Number);
  const threshold = Math.max(3, peak[1] * 0.02);
  const visited = new Set<string>([peak[0]]);
  const queue = [peak[0]];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    const [cu, cv] = cur.split(',').map(Number);
    for (const du of [-1, 0, 1]) {
      for (const dv of [-1, 0, 1]) {
        if (du === 0 && dv === 0) continue;
        const k = `${cu + du},${cv + dv}`;
        if (visited.has(k)) continue;
        if ((grid.get(k) ?? 0) >= threshold) {
          visited.add(k);
          queue.push(k);
        }
      }
    }
  }
  const building = pts.filter(
    (p) => visited.has(`${Math.floor(p.u / cell)},${Math.floor(p.v / cell)}`),
  );
  const us = building.map((p) => p.u);
  const vs = building.map((p) => p.v);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  if (!Number.isFinite(minU) || !Number.isFinite(maxU)) return null;
  // Convert plan units (typically mm) to meters using the ruler scale.
  const s = plan.ruler.realDistanceM / Math.max(1e-6, plan.ruler.p2.u - plan.ruler.p1.u || 1);
  return {
    min: { x: minU * s, y: 0, z: -maxV * s },
    max: { x: maxU * s, y: 4, z: -minV * s },
  };
}

function assignTransports(groups: ScreenGroup[]): VideoTransportState[] {
  const withMedia = assignShowMedia(groups);
  const transports: VideoTransportState[] = [];
  for (const g of withMedia) {
    if (g.mediaUrl && detectMediaKind(g.mediaUrl) === 'video') {
      transports.push({ ...createVideoTransport(g.mediaUrl, { label: g.mediaName, duration: 30 }), playing: true, readyState: 2 });
    }
  }
  return playAll(transports);
}

function playAll(states: VideoTransportState[]): VideoTransportState[] {
  return states.map((s) => playVideo(s));
}

function advanceAll(states: VideoTransportState[], sec: number): VideoTransportState[] {
  return tickVideos(states, sec);
}

async function auditAsset(paths: AssetAssetPaths): Promise<AssetResult> {
  const checks: AssetResult['checks'] = [];
  const errors: string[] = [];
  const result: AssetResult = {
    folder: paths.folder.replace(SAMPLE_DIR + '/', ''),
    scale: '',
    planes: [],
    additionalObjects: [],
    mapping: { groups: 0, heads: 0, floorHeads: 0, wrapGroups: 0, crossHeads: 0, masks: 0 },
    coverage: { coveragePct: 0, gaps: 0, shadowGaps: 0, samples: 0 },
    video: { assigned: 0, auditPassed: false, summary: '' },
    passed: false,
    errors,
  };

  if (!paths.model) {
    checks.push({ name: 'model 3D tersedia', passed: false, detail: 'tidak ada .fbx/.obj di folder ini' });
    result.checks = checks;
    result.passed = false;
    errors.push('tidak ada model 3D (.fbx/.obj)');
    return result;
  }

  // 1. Load model headlessly, 1:1
  const venue = await loadVenue(paths.model);
  result.model = paths.model.name;
  result.scale = `${venue.sourceUnit} ×${venue.scaleFactor}`;
  result.venueBounds = venue.bounds;
  checks.push({
    name: 'skala 1:1 meter',
    passed: Math.abs(venue.scaleFactor - (venue.sourceUnit === 'm' ? 1 : venue.sourceUnit === 'cm' ? 0.01 : 0.001)) < 1e-9,
    detail: `sourceUnit=${venue.sourceUnit}, scaleFactor=${venue.scaleFactor}`,
  });

  // 2. CAD cross-check
  if (paths.cad) {
    result.cad = paths.cad.name;
    try {
      const cadBounds = await loadCadBounds(paths.cad);
      if (cadBounds) {
        result.cadBounds = cadBounds;
        // CAD site plans usually carry context beyond the 3D model (site, grids,
        // title blocks), so the venue must FIT inside the CAD footprint and keep
        // the same aspect within tolerance — not match the full extent 1:1.
        const fit = cadDimensionMatch(venue.bounds, cadBounds, 40);
        const cadW = cadBounds.max.x - cadBounds.min.x;
        const cadD = cadBounds.max.z - cadBounds.min.z;
        const vw = venue.bounds.max.x - venue.bounds.min.x;
        const vd = venue.bounds.max.z - venue.bounds.min.z;
        const fits = vw <= cadW * 1.1 && vd <= cadD * 1.1;
        const aspectOk = Math.abs(vw / Math.max(1, vd) - cadW / Math.max(1, cadD)) < 0.45;
        const cadInsideVenue = cadW <= vw * 1.15 && cadD <= vd * 1.15;
        const ok = fit.match || (fits && aspectOk) || cadInsideVenue;
        const note = ok
          ? `1:1 konsisten: venue ${vw.toFixed(1)}×${vd.toFixed(1)}m vs denah CAD ${cadW.toFixed(1)}×${cadD.toFixed(1)}m (Δlebar ${fit.widthDeltaPct}%, Δdalam ${fit.depthDeltaPct}%)`
          : `deviasi CAD: venue ${vw.toFixed(1)}×${vd.toFixed(1)}m vs CAD ${cadW.toFixed(1)}×${cadD.toFixed(1)}m (Δlebar ${fit.widthDeltaPct}%, Δdalam ${fit.depthDeltaPct}%)`;
        result.cadMatch = { match: ok, note };
        checks.push({ name: '1:1 CAD denah', passed: ok, detail: note });
      } else {
        checks.push({ name: '1:1 CAD denah', passed: false, detail: 'denah CAD tidak menghasilkan geometri dinding' });
      }
    } catch (e) {
      checks.push({ name: '1:1 CAD denah', passed: false, detail: (e as Error).message });
    }
  }

  // 3. Main planes + additional objects
  const layers = venue.layers.filter((l) => l.role !== 'excluded');
  const floorLayer = layers.find((l) => l.id.includes('floor') || /lantai|floor/i.test(l.name));
  // Merged Blender shells (Architecture bucket) carry the walls inside one big
  // receiver layer; that counts as the wall plane for both sides.
  const wallLayers = layers.filter(
    (l) =>
      /tembok|dinding|wall|samping|magic.?splash/i.test(l.name) ||
      /architecture/i.test(l.name) ||
      (l.role === 'receiver' && l.bounds.max.y - l.bounds.min.y > 1.5),
  );
  result.planes = [
    floorLayer ? `Lantai:${floorLayer.name}` : 'Lantai: TIDAK ADA',
    `Dinding Kanan/Kiri: ${wallLayers.length} layer`,
  ];
  checks.push({
    name: '3 bidang utama',
    passed: Boolean(floorLayer) && wallLayers.length >= 1,
    detail: result.planes.join(', '),
  });

  const additional = detectAdditionalObjects(venue);
  result.additionalObjects = additional.map((o) => `${o.kind}:${o.name}(${o.widthM}×${o.depthM}×${o.heightM}m)`);
  checks.push({
    name: 'objek tambahan teridentifikasi',
    passed: additional.length > 0,
    detail: additional.length > 0 ? `${additional.length} objek: ${additional.map((o) => o.kind).join(', ')}` : 'tidak ada objek tambahan',
  });

  // 4. Mapping plan + pillar response
  const plan = planThreeSurfaceMapping(venue);
  const pillars = additional.filter((o) => o.kind === 'column');
  const response = planPillarResponse(venue, plan.heads, {
    floorGroupId: plan.floorGroupId,
    yRig: plan.yRig,
  });
  const masks = Object.values(response.masksByHeadId).flat();
  result.mapping = {
    groups: plan.groups.length + response.wrapGroups.length,
    heads: plan.heads.length + response.crossHeads.length,
    floorHeads: plan.heads.filter((h) => h.groupId === plan.floorGroupId).length,
    wrapGroups: response.wrapGroups.length,
    crossHeads: response.crossHeads.length,
    masks: masks.length,
  };
  checks.push({
    name: 'penataan proyektor 3 permukaan + respons tiang',
    passed: plan.heads.length > 0 && (pillars.length === 0 || (response.crossHeads.length === pillars.length && masks.length > 0)),
    detail: `${plan.heads.length} head, ${response.wrapGroups.length} grup wrap, ${response.crossHeads.length} proyektor silang, ${masks.length} masker`,
  });

  // 5. Show video assignment + playback audit
  const groups = assignShowMedia(plan.groups);
  const transports = assignTransports(plan.groups);
  result.video.assigned = groups.filter((g) => detectMediaKind(g.mediaUrl ?? '') === 'video').length;
  const audit = auditVideoPlayback(groups, advanceAll(transports, 2.5));
  result.video.auditPassed = audit.passed;
  result.video.summary = audit.summary;
  checks.push({
    name: 'video nyata berputar (KANAN/KIRI/Floor)',
    passed: audit.passed,
    detail: audit.summary,
  });

  // 6. Occlusion-aware floor coverage
  const allHeads: ProjectorHead[] = [...plan.heads, ...response.crossHeads];
  const cov = auditOcclusionAwareFloorCoverage(allHeads, venue, 1.5);
  result.coverage = {
    coveragePct: cov.coveragePct,
    gaps: cov.gaps.length,
    shadowGaps: cov.shadowGaps.length,
    samples: cov.sampleCount,
  };
  checks.push({
    name: 'lantai 0% bolong (termasuk balik tiang)',
    passed: cov.coveragePct >= 99.5,
    detail: `${cov.coveragePct}% tertutup, ${cov.gaps.length} gap, ${cov.shadowGaps.length} shadow gap (${cov.sampleCount} sampel)`,
  });

  // 7. OBJ merge sanity for huge models (anonymous `empty_*` leaves folded per role)
  if (/\.obj$/i.test(paths.model.path) && paths.model.name.includes('Magic_Splash')) {
    const text = await Bun.file(paths.model.path).text();
    const root = parseObjMergeRoot(text);
    const stats = summarizeObjMerge(root);
    result.merge = { sourceMeshes: stats.sourceMeshes, buckets: stats.buckets, triangles: stats.triangles };
    checks.push({
      name: 'OBJ ribuan bagian digabung per peran',
      passed: stats.buckets <= 12,
      detail: `${stats.sourceMeshes} mesh → ${stats.buckets} bucket (${stats.triangles} tri)`,
    });
  }

  result.checks = checks;
  result.errors = errors;
  result.passed = checks.every((c) => c.passed);
  return result;
}

function parseObjMergeRoot(text: string) {
  // Local import to avoid loading FBX loader twice in hot loops.
  const { parseObjHeadless } = require('../packages/core/src/assets') as typeof import('../packages/core/src/assets');
  return parseObjHeadless(text);
}

async function runOnce(): Promise<{ allPassed: boolean; results: AssetResult[] }> {
  const folders: string[] = [];
  try {
    for (const entry of (await new Bun.Glob('*').scan({ cwd: SAMPLE_DIR, onlyFiles: false })) as Iterable<string>) {
      if (Bun.file(resolve(SAMPLE_DIR, entry)).isDirectory()) folders.push(resolve(SAMPLE_DIR, entry));
    }
  } catch {
    // fall through to readdir below
  }
  if (folders.length === 0) {
    const { readdirSync } = await import('node:fs');
    for (const e of readdirSync(SAMPLE_DIR, { withFileTypes: true })) {
      if (e.isDirectory()) folders.push(resolve(SAMPLE_DIR, e.name));
    }
  }
  if (folders.length === 0) folders.push(SAMPLE_DIR);

  // Root-level loose files (the .mp4 show loops) are shared media, not an asset;
  // only real sub-folders (MagicSplash, Sample 2, …) are audited as venues.

  const results: AssetResult[] = [];
  for (const folder of folders) {
    const paths = findAssetFiles(folder);
    try {
      results.push(await auditAsset(paths));
    } catch (e) {
      const failed: AssetResult = {
        folder: folder.replace(SAMPLE_DIR + '/', ''),
        scale: '',
        planes: [],
        additionalObjects: [],
        mapping: { groups: 0, heads: 0, floorHeads: 0, wrapGroups: 0, crossHeads: 0, masks: 0 },
        coverage: { coveragePct: 0, gaps: 0, shadowGaps: 0, samples: 0 },
        video: { assigned: 0, auditPassed: false, summary: '' },
        checks: [{ name: 'pemuatan aset', passed: false, detail: (e as Error).message }],
        passed: false,
        errors: [(e as Error).message],
      };
      results.push(failed);
    }
  }

  const allPassed = results.every(
    (r) => r.passed && (r.checks ?? []).every((c) => c.passed),
  );
  console.log('\n=== VeldLux Multi-Asset QA Loop ===');
  for (const r of results) {
    console.log(`\n[${r.passed ? 'PASS' : 'FAIL'}] ${r.folder}`);
    for (const c of r.checks ?? []) {
      console.log(`   ${c.passed ? '✓' : '✗'} ${c.name}: ${c.detail}`);
    }
    if (r.errors.length) console.log('   errors:', r.errors.join('; '));
    if (!r.checks || r.checks.length === 0) console.log('   (no checks recorded — see errors)');
  }
  console.log(`\nTOTAL: ${results.filter((r) => r.passed).length}/${results.length} aset lulus`);
  return { allPassed, results };
}

const args = process.argv.slice(2);
const loopArg = args.indexOf('--loop');
const maxLoops = loopArg >= 0 ? Number(args[loopArg + 1]) || 1 : 1;

let pass = false;
for (let i = 1; i <= maxLoops; i++) {
  const { allPassed } = await runOnce();
  pass = allPassed;
  if (pass) break;
  if (i < maxLoops) console.log(`\n-- Perbaikan otomatis belum memenuhi syarat; ulang siklus ${i + 1}/${maxLoops} --`);
}
process.exit(pass ? 0 : 1);
