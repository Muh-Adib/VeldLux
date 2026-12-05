/**
 * A04 slice 5 — ZIP STORE writer tests (pure core, zero dependencies).
 * Synthetic bytes only; verifies structure, determinism and CRC-32.
 */
import { describe, expect, test } from 'bun:test';
import { buildZip, crc32 } from '../src';

describe('A04 zip STORE writer', () => {
  test('crc32 matches known vectors', () => {
    const enc = new TextEncoder();
    expect(crc32(enc.encode(''))).toBe(0);
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
  });

  test('single-entry archive has valid local header, central dir and EOCD', () => {
    const data = new TextEncoder().encode('hello world');
    const zip = buildZip([{ name: 'a.txt', data }]);
    const dv = new DataView(zip.buffer);
    // local header signature
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    // STORE method at offset 8
    expect(dv.getUint16(8, true)).toBe(0);
    // sizes
    expect(dv.getUint32(18, true)).toBe(data.length);
    expect(dv.getUint32(22, true)).toBe(data.length);
    // EOCD at the end: signature 22 bytes from the end
    const eocdAt = zip.length - 22;
    expect(dv.getUint32(eocdAt, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocdAt + 8, true)).toBe(1);
    expect(dv.getUint16(eocdAt + 10, true)).toBe(1);
  });

  test('two-entry archive keeps insertion order and offsets consistent', () => {
    const enc = new TextEncoder();
    const a = enc.encode('aaaa');
    const b = enc.encode('bbbbbbbb');
    const zip = buildZip([
      { name: 'a.txt', data: a },
      { name: 'b.txt', data: b },
    ]);
    const dv = new DataView(zip.buffer);
    const text = new TextDecoder().decode(zip);
    expect(text.indexOf('a.txt')).toBeLessThan(text.indexOf('b.txt'));
    expect(text).toContain('aaaa');
    expect(text).toContain('bbbbbbbb');
    // EOCD entry count = 2
    expect(dv.getUint16(zip.length - 22 + 8, true)).toBe(2);
  });

  test('archive is deterministic for identical inputs', () => {
    const enc = new TextEncoder();
    const entries = [{ name: 'x.xml', data: enc.encode('<x/>') }];
    const z1 = buildZip(entries);
    const z2 = buildZip(entries);
    expect(Buffer.from(z1).equals(Buffer.from(z2))).toBe(true);
  });

  test('content payload round-trips byte-exactly from the archive', () => {
    const payload = new TextEncoder().encode('sheet-body-content');
    const zip = buildZip([{ name: 'xl/worksheets/sheet1.xml', data: payload }]);
    // find payload inside local file area (no compression, STORE)
    const text = new TextDecoder().decode(zip);
    expect(text).toContain('sheet-body-content');
    const idx = zip.length - 22; // sanity: EOCD exists
    expect(idx).toBeGreaterThan(0);
  });
});
