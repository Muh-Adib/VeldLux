/**
 * A04 slice 5 — minimal ZIP (STORE method) writer, pure core, zero dependencies.
 *
 * Produces a spec-conformant ZIP archive using the STORE (no compression)
 * method only, which is all a deterministic SpreadsheetML (.xlsx) writer
 * needs. CRC-32 is computed locally; no external dependency is added
 * (A07: no unreviewed dependencies). Entries are written in insertion order
 * so the archive bytes are deterministic for a given input.
 */

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const DOS_TIME_OFFSET = 0; // fixed epoch for determinism (no wall-clock in archive)
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 5; // 2026-12-05, deterministic

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Assembles stored (uncompressed) ZIP entries into a complete archive. */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  const u16 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v: number): Uint8Array =>
    new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);

  for (const e of entries) {
    const nameBytes = encoder.encode(e.name);
    const crc = crc32(e.data);
    const size = e.data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    local.set(u32(0x04034b50), 0); // local file header signature
    local.set(u16(20), 4); // version needed (2.0)
    local.set(u16(0), 6); // flags
    local.set(u16(0), 8); // method STORE
    local.set(u16(DOS_TIME_OFFSET), 10);
    local.set(u16(DOS_DATE), 12);
    local.set(u32(crc), 14);
    local.set(u32(size), 18); // compressed
    local.set(u32(size), 22); // uncompressed
    local.set(u16(nameBytes.length), 26);
    local.set(u16(0), 28);
    local.set(nameBytes, 30);

    parts.push(local, e.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    cd.set(u32(0x02014b50), 0);
    cd.set(u16(20), 4);
    cd.set(u16(20), 6);
    cd.set(u16(0), 8);
    cd.set(u16(0), 10);
    cd.set(u16(DOS_TIME_OFFSET), 12);
    cd.set(u16(DOS_DATE), 14);
    cd.set(u32(crc), 16);
    cd.set(u32(size), 20);
    cd.set(u32(size), 24);
    cd.set(u16(nameBytes.length), 28);
    cd.set(u16(0), 30); // extra
    cd.set(u16(0), 32); // comment
    cd.set(u16(0), 34); // disk
    cd.set(u16(0), 36); // internal attrs
    cd.set(u32(0), 38); // external attrs
    cd.set(u32(offset), 42);
    cd.set(nameBytes, 46);
    central.push(cd);

    offset += local.length + size;
  }

  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  eocd.set(u32(0x06054b50), 0);
  eocd.set(u16(0), 4);
  eocd.set(u16(0), 6);
  eocd.set(u16(entries.length), 8);
  eocd.set(u16(entries.length), 10);
  eocd.set(u32(centralSize), 12);
  eocd.set(u32(offset), 16);
  eocd.set(u16(0), 20);

  const total =
    offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of central) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}
