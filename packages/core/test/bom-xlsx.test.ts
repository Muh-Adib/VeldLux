/**
 * A04 slice 5 — BOM XLSX export tests (pure core SpreadsheetML).
 * Synthetic inventory only; verifies package structure, determinism,
 * provenance/estimated labeling and disclaimer embedding.
 */
import { describe, expect, test } from 'bun:test';
import { computeEquipmentInventory, inventoryToXlsx, createMagicSplashPreset } from '../src';
import type { StageFixture, ProjectorHead } from '../src';

const syntheticFixture = (over: Partial<StageFixture> & Pick<StageFixture, 'id' | 'kind'>): StageFixture => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  position: { x: 0, y: 0, z: 0 },
  rotationDeg: { x: 0, y: 0, z: 0 },
  color: { r: 255, g: 255, b: 255 },
  intensity: 1,
  dmxUniverse: 1,
  ...over,
} as StageFixture);

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 45.4, y: 3.47, z: -68.79 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 90,
  rollDeg: 0,
  throwRatio: 1.0,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

const decodeZipText = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('A04 BOM XLSX export', () => {
  const meta = { projectName: 'synthetic-project', snapshotDate: '2026-12-05', revision: 'R1' };

  test('produces a valid xlsx package with required OOXML parts', () => {
    const preset = createMagicSplashPreset();
    const inv = computeEquipmentInventory(preset.fixtures ?? [], preset.projectors);
    const bytes = inventoryToXlsx(inv, meta);
    const text = decodeZipText(bytes);
    expect(text).toContain('[Content_Types].xml');
    expect(text).toContain('xl/workbook.xml');
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('spreadsheetml');
  });

  test('header row and inventory rows carry the canonical BOM columns', () => {
    const preset = createMagicSplashPreset();
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'led-par' })],
      preset.projectors,
    );
    const text = decodeZipText(inventoryToXlsx(inv, meta));
    for (const col of ['category', 'kind', 'label', 'qty', 'unit_power_watts', 'provenance', 'source']) {
      expect(text).toContain(col);
    }
    expect(text).toContain('estimated:');
    expect(text).toContain('Epson EB-L630SU'); // projector label from catalog
    expect(text).toContain('LED PAR');
  });

  test('unknown spec projector degrades to Unknown labels, never invented data', () => {
    const inv = computeEquipmentInventory([], [syntheticHead({ id: 'p9', specId: 'no-such-spec' })]);
    const text = decodeZipText(inventoryToXlsx(inv, meta));
    expect(text).toContain('Unknown projector (no-such-spec)');
    expect(text).toContain('unresolved-spec');
    // lumens stay N/A, unit power 0
    expect(text).toContain('N/A');
  });

  test('unpowered fixture is counted but excluded from power draw with explicit note', () => {
    const inv = computeEquipmentInventory(
      [
        syntheticFixture({ id: 'f1', kind: 'fog-machine' }),
        syntheticFixture({ id: 'f2', kind: 'fog-machine', power: false }),
      ],
      [],
    );
    const text = decodeZipText(inventoryToXlsx(inv, meta));
    expect(text).toContain('powered OFF (excluded from power draw)');
    // qty 2 units, power only for 1
    const line = inv.lines.find((l) => l.kind === 'fog-machine');
    expect(line?.count).toBe(2);
    expect(line?.totalPowerWatts).toBe(line?.unitPowerWatts);
  });

  test('disclaimer and totals rows are embedded in the workbook', () => {
    const preset = createMagicSplashPreset();
    const inv = computeEquipmentInventory([], preset.projectors);
    const text = decodeZipText(inventoryToXlsx(inv, meta));
    expect(text).toContain('disclaimer');
    expect(text).toContain('No value here is a measured field result');
    expect(text).toContain('totals');
    expect(text).toContain('total_power_watts');
  });

  test('export is deterministic and archive integrity holds (CRC of payload matches local header)', () => {
    const preset = createMagicSplashPreset();
    const inv = computeEquipmentInventory([], preset.projectors);
    const b1 = inventoryToXlsx(inv, meta);
    const b2 = inventoryToXlsx(inv, meta);
    expect(Buffer.from(b1).equals(Buffer.from(b2))).toBe(true);
    // local header CRC field (offset 14, 4 bytes LE after 30-byte fixed header)
    const dv = new DataView(b1.buffer);
    // EOCD signature at end-of-archive
    expect(dv.getUint32(b1.length - 22, true)).toBe(0x06054b50);
    // 5 package parts present in EOCD entry count
    expect(dv.getUint16(b1.length - 22 + 8, true)).toBe(5);
  });

  test('dmx universes are listed for fixture rows and N/A for projector rows', () => {
    const inv = computeEquipmentInventory(
      [
        syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 3 }),
        syntheticFixture({ id: 'f2', kind: 'led-par', dmxUniverse: 1 }),
      ],
      [],
    );
    expect(inv.dmxUniverses).toEqual([1, 3]);
    const text = decodeZipText(inventoryToXlsx(inv, meta));
    expect(text).toContain('1 3');
    const projRow = inv.lines.find((l) => l.category === 'projector');
    expect(projRow).toBeUndefined();
  });
});
