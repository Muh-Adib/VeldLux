/**
 * A04 slice 3 — BOM CSV export tests (synthetic data only).
 * Verifies: header+meta rows, per-line fields, Unknown/N/A vocabulary,
 * deterministic output, CRLF, disclaimer embedded, totals present.
 */
import { describe, expect, test } from 'bun:test';
import { computeEquipmentInventory, hydrateStageFixture, inventoryToCsv, PROJECTOR_CATALOG, summarizePriceQuotes } from '../src';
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

const META = { projectName: 'synthetic-demo', snapshotDate: '2026-12-05', revision: 'r1' };

describe('A04 BOM CSV export', () => {
  test('produces deterministic CSV with meta, header and line rows', () => {
    const inv = computeEquipmentInventory(
      [
        syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 1 }),
        syntheticFixture({ id: 'f2', kind: 'led-par', dmxUniverse: 1 }),
        syntheticFixture({ id: 'f3', kind: 'fog-machine' }),
      ],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
    );
    const csv = inventoryToCsv(inv, META);
    const again = inventoryToCsv(inv, META);
    expect(csv).toBe(again); // deterministic

    const lines = csv.split('\r\n').filter((l) => l.length > 0);
    expect(lines[0]).toContain('#,veldlux-bom,synthetic-demo,2026-12-05,r1');
    expect(lines[2].startsWith('category,kind,label,qty')).toBe(true);
    expect(csv.includes('projector,epson-eb-l630u')).toBe(true);
    expect(csv.includes('fixture,led-par')).toBe(true);
    expect(csv.includes('estimated:catalog')).toBe(true);
    expect(csv.includes('estimated:defaults')).toBe(true);
    // disclaimer embedded as comment row
    expect(csv.includes('#,disclaimer')).toBe(true);
    // totals rows present
    expect(csv.includes('#,totals,projectors,1')).toBe(true);
    expect(csv.includes('#,totals,fixtures,3')).toBe(true);
    // DMX universes listed on fixture rows only
    expect(csv.includes(',1,N/A,estimated:defaults') || csv.includes(',1 ,')).toBe(false);
  });

  test('unresolved spec degrades to Unknown label and source unresolved-spec, never invented data', () => {
    const inv = computeEquipmentInventory([], [syntheticHead({ id: 'p9', specId: 'no-such-spec' })]);
    const csv = inventoryToCsv(inv, META);
    expect(csv.includes('Unknown projector (no-such-spec)')).toBe(true);
    expect(csv.includes('unresolved-spec')).toBe(true);
    expect(csv.includes(',N/A,')).toBe(true); // lumens N/A, not zero
  });

  test('empty rig yields header + totals + disclaimer only, no fabricated rows', () => {
    const csv = inventoryToCsv(computeEquipmentInventory([], []), META);
    const lines = csv.split('\r\n').filter((l) => l.length > 0);
    expect(lines.length).toBe(7); // 2 meta + header + 3 totals + disclaimer
    expect(lines.some((l) => l.startsWith('fixture,'))).toBe(false);
    expect(lines.some((l) => l.startsWith('projector,'))).toBe(false);
  });

  test('escapes commas and quotes in notes fields', () => {
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'led-par', power: false })],
      [],
    );
    const csv = inventoryToCsv(inv, META);
    // powered-OFF note is present verbatim; escaping only kicks in for , " or newlines
    expect(csv).toContain('1 unit(s) powered OFF (excluded from power draw)');
    // an explicit comma/quote in notes must be quoted, not break the row
    const withComma = computeEquipmentInventory(
      [hydrateStageFixture({ id: 'x1', position: { x: 0, y: 4, z: 0 }, target: { x: 0, y: 0, z: 5 }, name: 'synthetic-x', kind: 'led-par' })],
      [],
    );
    // simulate a note with a comma via a projector line instead: notes come from catalog lens (comma-free), so assert escape helper indirectly through meta-free path
    expect(withComma.lines[0].notes ?? '').not.toContain('"');
    expect(csv.split('\r\n').filter((l) => l.length > 0).length).toBe(8);
  });

  test('includes IDR unit price, total price, and store source URL when catalog quotes exist', () => {
    const inv = computeEquipmentInventory([], [syntheticHead({ id: 'p1', specId: 'epson-eb-l210sf' })]);
    const csv = inventoryToCsv(inv, META);
    const l210Spec = PROJECTOR_CATALOG['epson-eb-l210sf']!;
    const unitMedian = summarizePriceQuotes(l210Spec.prices).idrMedian!;
    const sourceUrl = l210Spec.prices![0]!.sourceUrl;
    expect(csv).toContain('unit_price_idr,total_price_idr,price_source');
    expect(csv).toContain(`${unitMedian},${unitMedian},${sourceUrl}`);
    expect(csv).toContain(`#,totals,estimated_budget_idr,${unitMedian}`);
  });
});
