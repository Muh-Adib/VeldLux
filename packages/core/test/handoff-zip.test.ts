/**
 * A04 slice 6 — offline ZIP handoff package tests (synthetic data only).
 * Verifies: deterministic bytes, entry order/names, manifest content,
 * ZIP round-trip parse (EOCD + central directory names), disclaimer present.
 */
import { describe, expect, test } from 'bun:test';
import {
  buildHandoffZip,
  handoffManifest,
  crc32,
  computeEquipmentInventory,
  hydrateStageFixture,
  createProjectFromPreset,
  inventoryToCsv,
  inventoryToXlsx,
  exportFlxJson,
  riderToText,
  planToSvg,
} from '../src';
import type { ProjectorHead, StageFixture } from '../src';

const syntheticFixture = (over: Partial<StageFixture> & Pick<StageFixture, 'id' | 'kind'>): StageFixture =>
  hydrateStageFixture({
    position: { x: 0, y: 4, z: 0 },
    target: { x: 0, y: 0, z: 5 },
    name: `synthetic-${over.id}`,
    ...over,
  });

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 0, y: 3, z: 0 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 0,
  rollDeg: 0,
  throwRatio: 1,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

const META = {
  projectName: 'synthetic-demo',
  snapshotDate: '2026-12-05',
  revision: 'r1',
  projectRevision: 3,
  generatedAtIso: '2026-12-05T12:00:00Z',
};

/** Minimal ZIP central-directory reader for round-trip verification. */
function readZipEntries(zip: Uint8Array): { name: string; crc: number; size: number }[] {
  const u16 = (o: number) => zip[o] | (zip[o + 1] << 8);
  const u32 = (o: number) =>
    (zip[o] | (zip[o + 1] << 8) | (zip[o + 2] << 16) | zip[o + 3] * 0x1000000) >>> 0;

  // find EOCD signature 0x06054b50 scanning backwards
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0 && i > zip.length - 65557; i--) {
    if (u32(i) === 0x06054b50) { eocd = i; break; }
  }
  expect(eocd).toBeGreaterThan(-1);
  const count = u16(eocd + 10);
  let off = u32(eocd + 16);
  const entries: { name: string; crc: number; size: number }[] = [];
  for (let i = 0; i < count; i++) {
    expect(u32(off)).toBe(0x02014b50);
    const crc = u32(off + 16);
    const size = u32(off + 24);
    const nameLen = u16(off + 28);
    const name = new TextDecoder().decode(zip.slice(off + 46, off + 46 + nameLen));
    entries.push({ name, crc, size });
    off += 46 + nameLen + u16(off + 30) + u16(off + 32);
  }
  return entries;
}

describe('A04 handoff ZIP package (slice 6)', () => {
  test('manifest contains contents, totals, provenance and disclaimer', () => {
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 1 })],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
    );
    const project = createProjectFromPreset('blank-studio');
    const m = handoffManifest(project, inv, META);
    expect(m).toContain('# VeldLux offline handoff package');
    expect(m).toContain('- project: ' + project.name);
    expect(m).toContain('- revision: 3');
    expect(m).toContain('`BOM.csv`');
    expect(m).toContain('`BOM.xlsx`');
    expect(m).toContain('`project.json`');
    expect(m).toContain('- projectors: 1');
    expect(m).toContain('provenance: ' + inv.provenance);
    expect(m).toContain(inv.disclaimer);
    expect(m).toContain('estimated, not measured field results');
    expect(m).toContain('- generated at: 2026-12-05T12:00:00Z');
  });

  test('buildHandoffZip is deterministic with fixed entry order', () => {
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'fog-machine' })],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
    );
    const project = createProjectFromPreset('blank-studio');
    const a = buildHandoffZip({ project, inventory: inv, meta: META });
    const b = buildHandoffZip({ project, inventory: inv, meta: META });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

    const entries = readZipEntries(a);
    expect(entries.map((e) => e.name)).toEqual([
      'MANIFEST.md',
      'project.json',
      'BOM.csv',
      'BOM.xlsx',
      'RIDER.txt',
      'PLAN-A3.svg',
      'RIDER-A4.pdf',
      'PLAN-A3.pdf',
    ]);
  });

  test('zip entries round-trip: CRC and sizes match content', () => {
    const inv = computeEquipmentInventory(
      [],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
    );
    const project = createProjectFromPreset('blank-studio');
    const zip = buildHandoffZip({ project, inventory: inv, meta: META });
    const entries = readZipEntries(zip);

    // Extract each entry payload via its local header and verify CRC + size
    // against independently recomputed expected content.
    const u16 = (o: number) => zip[o] | (zip[o + 1] << 8);
    const u32 = (o: number) =>
      (zip[o] | (zip[o + 1] << 8) | (zip[o + 2] << 16) | zip[o + 3] * 0x1000000) >>> 0;

    const extract = (name: string, expectedSize: number): Uint8Array => {
      for (let i = 0; i < zip.length - 30; i++) {
        if (u32(i) !== 0x04034b50) continue;
        const nameLen = u16(i + 26);
        const extraLen = u16(i + 28);
        const localName = new TextDecoder().decode(zip.slice(i + 30, i + 30 + nameLen));
        if (localName !== name) continue;
        const start = i + 30 + nameLen + extraLen;
        return zip.slice(start, start + expectedSize);
      }
      throw new Error(`local header for ${name} not found`);
    };

    const manifestText = handoffManifest(project, inv, META);
    const csvText = inventoryToCsv(inv, META);
    const xlsxBytes = inventoryToXlsx(inv, META);
    const projectJsonText = JSON.stringify(
      { ...exportFlxJson(project), savedAt: META.generatedAtIso },
      null,
      2,
    );

    for (const [name, expected] of [
      ['MANIFEST.md', new TextEncoder().encode(manifestText)],
      ['BOM.csv', new TextEncoder().encode(csvText)],
      ['BOM.xlsx', xlsxBytes],
      ['project.json', new TextEncoder().encode(projectJsonText)],
    ] as const) {
      const entry = entries.find((e) => e.name === name)!;
      expect(entry.size).toBe(expected.length);
      expect(entry.crc).toBe(crc32(expected));
      const payload = extract(name, entry.size);
      expect(crc32(payload)).toBe(entry.crc);
      expect(payload.length).toBe(entry.size);
    }

    // manifest names every bundled document and carries the disclaimer
    expect(manifestText).toContain('`BOM.csv`');
    expect(manifestText).toContain('`BOM.xlsx`');
    expect(manifestText).toContain('`project.json`');
    expect(manifestText).toContain('`RIDER.txt`');
    expect(manifestText).toContain('`PLAN-A3.svg`');
    expect(manifestText).toContain(inv.disclaimer);
    // project.json is a FieldLux v1.1 compatible structure
    expect(projectJsonText).toContain('"version": "1.1"');
  });
});

describe('A04 handoff ZIP slice 8 — rider + scaled plan bundled', () => {
  const inv = computeEquipmentInventory(
    [syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 1 })],
    [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
  );
  const project = createProjectFromPreset('blank-studio');

  test('zip contains RIDER.txt and PLAN-A3.svg and vector PDFs in fixed order', () => {
    const zip = buildHandoffZip({ project, inventory: inv, meta: META });
    const entries = readZipEntries(zip);
    expect(entries.map((e) => e.name)).toEqual([
      'MANIFEST.md',
      'project.json',
      'BOM.csv',
      'BOM.xlsx',
      'RIDER.txt',
      'PLAN-A3.svg',
      'RIDER-A4.pdf',
      'PLAN-A3.pdf',
    ]);
    expect(entries.find((e) => e.name === 'RIDER.txt')!.size).toBeGreaterThan(0);
    expect(entries.find((e) => e.name === 'PLAN-A3.svg')!.size).toBeGreaterThan(0);
    expect(entries.find((e) => e.name === 'RIDER-A4.pdf')!.size).toBeGreaterThan(200);
    expect(entries.find((e) => e.name === 'PLAN-A3.pdf')!.size).toBeGreaterThan(200);
  });

  test('RIDER.txt matches riderToText output byte-for-byte (qc null)', () => {
    const zip = buildHandoffZip({ project, inventory: inv, meta: META, qc: null });
    const entries = readZipEntries(zip);
    const expected = riderToText(project, inv, null, META);
    const entry = entries.find((e) => e.name === 'RIDER.txt')!;
    expect(entry.crc).toBe(crc32(new TextEncoder().encode(expected)));
  });

  test('PLAN-A3.svg matches planToSvg output byte-for-byte', () => {
    const zip = buildHandoffZip({ project, inventory: inv, meta: META });
    const entries = readZipEntries(zip);
    const expected = planToSvg(project, META);
    const entry = entries.find((e) => e.name === 'PLAN-A3.svg')!;
    expect(entry.crc).toBe(crc32(new TextEncoder().encode(expected)));
  });

  test('manifest lists the new documents; determinism holds; revision changes bytes', () => {
    const m = handoffManifest(project, inv, META);
    expect(m).toContain('`RIDER.txt`');
    expect(m).toContain('`PLAN-A3.svg`');

    const a = buildHandoffZip({ project, inventory: inv, meta: META });
    const b = buildHandoffZip({ project, inventory: inv, meta: META, qc: null });
    // qc null vs undefined both mean "no QC" — same bytes.
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

    const other = buildHandoffZip({
      project,
      inventory: inv,
      meta: { ...META, revision: 'r2' },
    });
    expect(Buffer.from(a).equals(Buffer.from(other))).toBe(false);
  });
});
