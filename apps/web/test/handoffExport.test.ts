import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  HANDOFF_BOM_CSV_NAME,
  HANDOFF_BOM_XLSX_NAME,
  HANDOFF_MANIFEST_NAME,
  HANDOFF_PLAN_NAME,
  HANDOFF_PROJECT_NAME,
  HANDOFF_RIDER_NAME,
} from '@veldlux/core';
import { buildProjectHandoffArtifacts } from '../src/lib/handoffExport';

const NOW_ISO = '2026-12-06T12:15:00.000Z';

describe('A04 slice 9 — handoffExport thin UI adapter', () => {
  test('builds deterministic ZIP, XLSX, A4 Rider TXT, and A3 Plan SVG from pure-core contracts', () => {
    const project = createProjectFromPreset('magic-splash-default');
    const a = buildProjectHandoffArtifacts(project, NOW_ISO);
    const b = buildProjectHandoffArtifacts(project, NOW_ISO);

    // ZIP magic bytes PK\x03\x04 + all 6 canonical entries in payload
    expect(a.zipBytes[0]).toBe(0x50);
    expect(a.zipBytes[1]).toBe(0x4b);
    expect(a.zipBytes[2]).toBe(0x03);
    expect(a.zipBytes[3]).toBe(0x04);
    const zipAscii = Buffer.from(a.zipBytes).toString('latin1');
    for (const entry of [
      HANDOFF_MANIFEST_NAME,
      HANDOFF_PROJECT_NAME,
      HANDOFF_BOM_CSV_NAME,
      HANDOFF_BOM_XLSX_NAME,
      HANDOFF_RIDER_NAME,
      HANDOFF_PLAN_NAME,
    ]) {
      expect(zipAscii).toContain(entry);
    }

    // XLSX magic bytes PK\x03\x04
    expect(a.xlsxBytes[0]).toBe(0x50);
    expect(a.xlsxBytes[1]).toBe(0x4b);
    expect(a.xlsxBytes[2]).toBe(0x03);
    expect(a.xlsxBytes[3]).toBe(0x04);

    // A4 Rider TXT contains project name, revision, and estimated-only disclaimer
    expect(a.riderText).toContain(project.name);
    expect(a.riderText).toContain(a.revision);
    expect(a.riderText.toLowerCase()).toContain('estimate');

    // A3 Plan SVG is a valid SVG with A3 landscape dimensions (420mm x 297mm)
    expect(a.planSvg.trimStart().startsWith('<svg')).toBe(true);
    expect(a.planSvg).toContain('420mm');
    expect(a.planSvg).toContain('297mm');

    // Byte-for-byte deterministic for identical (project, nowIso)
    expect(Buffer.from(a.zipBytes).equals(Buffer.from(b.zipBytes))).toBe(true);
    expect(Buffer.from(a.xlsxBytes).equals(Buffer.from(b.xlsxBytes))).toBe(true);
    expect(a.riderText).toBe(b.riderText);
    expect(a.planSvg).toBe(b.planSvg);
  });
});
