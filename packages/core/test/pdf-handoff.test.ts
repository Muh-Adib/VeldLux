import { describe, expect, test } from 'bun:test';
import {
  buildHandoffZip,
  computeEquipmentInventory,
  createProjectFromPreset,
  exportFlxJson,
  HANDOFF_PLAN_PDF_NAME,
  HANDOFF_RIDER_PDF_NAME,
  importFlxJson,
  planToPdf,
  ProjectStore,
  riderToPdf,
  type ShowCue,
} from '../src/index';

const META = {
  projectName: 'Magic Splash Vector Pack',
  snapshotDate: '2026-12-06',
  revision: 'r10',
  projectRevision: 10,
  generatedAtIso: '2026-12-06T12:00:00Z',
};

describe('Phase 5 F-10 Multi-Cue & F-11 Real Vector A4/A3 PDF', () => {
  test('ShowCue capture, trigger (allowed in Simulate mode), delete, and FLX round-trip', () => {
    const base = createProjectFromPreset('blank-studio');
    const store = new ProjectStore(base);

    const cueBlackout: ShowCue = {
      id: 'cue-1',
      name: 'Cue 1 Blackout',
      fadeSec: 2.0,
      ambientLux: 0,
      fogDensity: 0.25,
      layoutBrightness: 0.3,
      walkthroughProgress: 0.15,
    };
    const cueShow: ShowCue = {
      id: 'cue-2',
      name: 'Cue 2 Main Show',
      fadeSec: 1.5,
      ambientLux: 15,
      fogDensity: 0.05,
      layoutBrightness: 1.0,
      walkthroughProgress: 0.5,
    };

    store.dispatch({ type: 'UPSERT_CUE', cue: cueBlackout });
    store.dispatch({ type: 'UPSERT_CUE', cue: cueShow });
    expect(store.getState().cues).toHaveLength(2);
    expect(store.getState().activeCueId).toBe('cue-2');

    // Switch to Simulate mode: UPSERT/DELETE blocked, TRIGGER_CUE allowed!
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const simBefore = store.getState();
    store.dispatch({ type: 'DELETE_CUE', id: 'cue-2' });
    expect(store.getState()).toBe(simBefore);

    store.dispatch({ type: 'TRIGGER_CUE', id: 'cue-1' });
    expect(store.getState().activeCueId).toBe('cue-1');
    expect(store.getState().ambientLux).toBe(0);
    expect(store.getState().fogDensity).toBe(0.25);

    const flx = exportFlxJson(store.getState());
    const restored = importFlxJson(flx, base.venue);
    expect(restored.cues).toHaveLength(2);
    expect(restored.cues?.[0]?.name).toBe('Cue 1 Blackout');
    expect(restored.activeCueId).toBe('cue-1');
  });

  test('riderToPdf emits valid deterministic PDF 1.4 with A4 MediaBox & disclaimer', () => {
    const project = createProjectFromPreset('blank-studio');
    project.stageDatum = {
      originM: { x: 1, y: 0, z: -2 },
      label: 'FOH Stage Left',
      displayUnit: 'm',
    };
    const inv = computeEquipmentInventory(project.fixtures, project.projectors);

    const a = riderToPdf(project, inv, null, META);
    const b = riderToPdf(project, inv, null, META);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

    const text = new TextDecoder().decode(a);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(text).toContain('xref\n');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('FOH Stage Left');
    expect(text).toContain('Estimated planning output only');
  });

  test('planToPdf emits valid deterministic PDF 1.4 with A3 MediaBox, datum, and vector scale bar', () => {
    const project = createProjectFromPreset('blank-studio');
    project.stageDatum = {
      originM: { x: 0.5, y: 0, z: 0.5 },
      label: 'Center Truss Zero',
      displayUnit: 'mm',
    };

    const a = planToPdf(project, META, { printScale: 50 });
    const b = planToPdf(project, META, { printScale: 50 });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

    const text = new TextDecoder().decode(a);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 1190.55 841.89]');
    expect(text).toContain('FLOOR PLAN');
    expect(text).toContain('FRONT ELEVATION');
    expect(text).toContain('SIDE SECTION');
    expect(text).toContain('target 1:50');
    expect(text).toContain('Center Truss Zero');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  test('buildHandoffZip bundles valid RIDER-A4.pdf and PLAN-A3.pdf inside deterministic ZIP', () => {
    const project = createProjectFromPreset('blank-studio');
    const inv = computeEquipmentInventory(project.fixtures, project.projectors);
    const zip = buildHandoffZip({ project, inventory: inv, meta: META, printScale: 100 });
    const raw = new TextDecoder('latin1').decode(zip);

    expect(raw).toContain(HANDOFF_RIDER_PDF_NAME);
    expect(raw).toContain(HANDOFF_PLAN_PDF_NAME);
    expect(raw).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(raw).toContain('/MediaBox [0 0 1190.55 841.89]');
  });
});
