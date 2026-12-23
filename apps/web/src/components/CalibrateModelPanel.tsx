import React, { useMemo, useState } from 'react';
import {
  assessCalibratedVenueSize,
  CALIBRATION_UNIT_METERS,
  CALIBRATION_UNITS,
  calibrationForSourceUnit,
  canCalibrateVenue,
  computeAxisCalibration,
  computeTwoPointCalibration,
  isMeshVenue,
  measureCalibratedBounds,
  resolveVenueCalibration,
  type CalibrationAxis,
  type CalibrationComputation,
  type CalibrationSourceUnit,
  type Vec3,
  type Venue,
  type VenueCalibrationTarget,
} from '@veldlux/core';

interface Props {
  venue: Venue;
  measurePts: { p1: Vec3 | null; p2: Vec3 | null };
  disabled: boolean;
  measuring: boolean;
  onStartPickTwoPoints: () => void;
  onApply: (target: VenueCalibrationTarget, summary: string) => void;
  onClose: () => void;
}

const UNIT_LABEL: Record<CalibrationSourceUnit, string> = {
  mm: 'Millimeters (mm)',
  cm: 'Centimeters (cm)',
  m: 'Meters (m)',
  inch: 'Inches (in)',
  ft: 'Feet (ft)',
};

const ERROR_TEXT: Record<Extract<CalibrationComputation, { ok: false }>['error'], string> = {
  'invalid-real-distance': 'Enter a real distance greater than 0 m.',
  'degenerate-measurement': 'Measured distance is zero — pick two different points.',
  'ratio-out-of-range': 'Resulting scale change is out of range (×0.0001 – ×10000).',
};

const inputCls =
  'min-h-[28px] w-full rounded-xl border border-white/[0.09] bg-[#0C0D10] px-2 py-1 font-mono text-[11px] tabular-nums text-[#F5F6FA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6]';
const btnCls =
  'inline-flex min-h-[28px] min-w-[24px] items-center justify-center rounded-xl border border-white/[0.09] bg-[#1F222A] px-2.5 py-1 text-[11px] font-medium text-[#F5F6FA] hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6] disabled:opacity-40';
const primaryCls =
  'inline-flex min-h-[28px] items-center justify-center rounded-xl bg-[#FF7849] px-3 py-1 text-[11px] font-semibold text-[#0C0D10] hover:bg-[#FF7849]/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6] disabled:opacity-40';

const f2 = (v: number) => v.toFixed(2);

/** Floating, non-modal Calibrate tool for imported FBX/OBJ/GLB/DXF/DWG venues. */
export default function CalibrateModelPanel({
  venue,
  measurePts,
  disabled,
  measuring,
  onStartPickTwoPoints,
  onApply,
  onClose,
}: Props) {
  const current = useMemo(() => resolveVenueCalibration(venue), [venue]);
  const dims = useMemo(() => measureCalibratedBounds(venue.bounds), [venue.bounds]);
  const warnings = useMemo(() => assessCalibratedVenueSize(dims), [dims]);
  const mesh = isMeshVenue(venue);
  const allowed = canCalibrateVenue(venue);

  const [unit, setUnit] = useState<CalibrationSourceUnit>(current.sourceUnit);
  const [upAxis, setUpAxis] = useState<'Y' | 'Z'>(current.upAxis);
  const [realTwoPoint, setRealTwoPoint] = useState('');
  const [axis, setAxis] = useState<CalibrationAxis>('width');
  const [realAxis, setRealAxis] = useState('');
  const [error, setError] = useState<string | null>(null);

  const measured =
    measurePts.p1 && measurePts.p2
      ? Math.hypot(measurePts.p2.x - measurePts.p1.x, measurePts.p2.y - measurePts.p1.y, measurePts.p2.z - measurePts.p1.z)
      : null;

  const parse = (s: string) => Number(s.replace(',', '.'));
  const applyComputation = (c: CalibrationComputation, label: string) => {
    if (!c.ok) {
      setError(ERROR_TEXT[c.error]);
      return;
    }
    setError(null);
    onApply(c.target, `${label}: ×${c.ratio.toFixed(4)} (${f2(c.measuredM)} m → ${f2(c.measuredM * c.ratio)} m)`);
  };

  const isCalibrated =
    Math.abs(current.scaleFactor - current.original.scaleFactor) > current.original.scaleFactor * 1e-9 ||
    (mesh && current.upAxis !== current.original.upAxis);

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="calibrate-model-title"
      data-testid="calibrate-model-panel"
      className="pointer-events-auto fixed left-16 top-16 z-40 w-[320px] max-w-[92vw] rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-2.5 text-[11px] text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <h2 id="calibrate-model-title" className="text-[12px] font-semibold">
          Calibrate model
        </h2>
        <button type="button" className={btnCls} aria-label="Close Calibrate tool" data-testid="calibrate-close" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="mb-2 rounded-xl bg-[#0C0D10] p-2">
        <div className="text-[10px] text-[#A6ABB8]">Measured bounding box (W × D × H)</div>
        <div data-testid="calibrate-bbox" className="font-mono text-[13px] tabular-nums text-[#2EE6A6]">
          {f2(dims.widthM)} × {f2(dims.depthM)} × {f2(dims.heightM)} m
        </div>
        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#A6ABB8]" data-testid="calibrate-current">
          Scale {current.scaleFactor.toPrecision(6)} m/unit · {current.sourceUnit}
          {mesh ? ` · ${current.upAxis}-up` : ''} · {current.method}
        </div>
        {warnings.map((w) => (
          <p key={w.code} role="alert" data-testid={`calibrate-warning-${w.code}`} className="mt-1 rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-1.5 py-1 text-[#FACC15]">
            {w.message}
          </p>
        ))}
      </div>

      {!allowed ? (
        <p role="note" className="text-[#A6ABB8]">This venue has no imported model or CAD plan to calibrate.</p>
      ) : disabled ? (
        <p role="note" className="text-[#FACC15]">Simulate mode — switch to Design to calibrate.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <fieldset className="rounded-xl border border-white/[0.08] p-2">
            <legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-[#A6ABB8]">(a) Two points + real distance</legend>
            <p className="mb-1 text-[10px] text-[#A6ABB8]">
              {measured !== null ? (
                <span data-testid="calibrate-measured">
                  Measured <span className="font-mono tabular-nums text-[#F5F6FA]">{measured.toFixed(3)} m</span>
                </span>
              ) : measuring ? (
                'Click two points on the model…'
              ) : (
                'Pick two points on the model, then enter their real distance.'
              )}
            </p>
            <div className="flex items-end gap-1.5">
              <button type="button" className={btnCls} data-testid="calibrate-pick-points" onClick={onStartPickTwoPoints} aria-pressed={measuring}>
                Pick 2 points
              </button>
              <label className="flex-1">
                <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Real distance (m)</span>
                <input data-testid="calibrate-real-distance" inputMode="decimal" className={inputCls} value={realTwoPoint} onChange={(e) => setRealTwoPoint(e.target.value)} />
              </label>
              <button
                type="button"
                className={primaryCls}
                data-testid="calibrate-apply-two-point"
                disabled={measured === null || realTwoPoint === ''}
                onClick={() =>
                  measurePts.p1 &&
                  measurePts.p2 &&
                  applyComputation(computeTwoPointCalibration(current, measurePts.p1, measurePts.p2, parse(realTwoPoint)), '2-point')
                }
              >
                Apply
              </button>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-white/[0.08] p-2">
            <legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-[#A6ABB8]">(b) Real size of one axis</legend>
            <div className="flex items-end gap-1.5">
              <label>
                <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Axis</span>
                <select data-testid="calibrate-axis" className={inputCls} value={axis} onChange={(e) => setAxis(e.target.value as CalibrationAxis)}>
                  <option value="width">Width (X) {f2(dims.widthM)} m</option>
                  <option value="depth">Depth (Z) {f2(dims.depthM)} m</option>
                  <option value="height">Height (Y) {f2(dims.heightM)} m</option>
                </select>
              </label>
              <label className="flex-1">
                <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Real (m)</span>
                <input data-testid="calibrate-real-axis" inputMode="decimal" className={inputCls} value={realAxis} onChange={(e) => setRealAxis(e.target.value)} />
              </label>
              <button
                type="button"
                className={primaryCls}
                data-testid="calibrate-apply-axis"
                disabled={realAxis === ''}
                onClick={() => applyComputation(computeAxisCalibration(current, venue.bounds, axis, parse(realAxis)), `${axis}`)}
              >
                Apply
              </button>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-white/[0.08] p-2">
            <legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-[#A6ABB8]">(c) Source unit{mesh ? ' & up-axis' : ''}</legend>
            <div className="flex items-end gap-1.5">
              <label className="flex-1">
                <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Unit</span>
                <select data-testid="calibrate-unit" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value as CalibrationSourceUnit)}>
                  {CALIBRATION_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {UNIT_LABEL[u]} — {CALIBRATION_UNIT_METERS[u]} m
                    </option>
                  ))}
                </select>
              </label>
              {mesh && (
                <div role="radiogroup" aria-label="Source up-axis" className="flex gap-0.5">
                  {(['Y', 'Z'] as const).map((ax) => (
                    <button
                      key={ax}
                      type="button"
                      role="radio"
                      aria-checked={upAxis === ax}
                      data-testid={`calibrate-up-${ax}`}
                      onClick={() => setUpAxis(ax)}
                      className={`inline-flex min-h-[28px] min-w-[36px] items-center justify-center rounded-xl px-2 text-[11px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6] ${
                        upAxis === ax ? 'bg-[#C084FC]/22 text-[#C084FC] ring-1 ring-[#C084FC]/55' : 'bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
                      }`}
                    >
                      {ax}-up
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className={primaryCls}
                data-testid="calibrate-apply-unit"
                onClick={() => {
                  setError(null);
                  const t = { ...calibrationForSourceUnit(current, unit), upAxis: mesh ? upAxis : 'Y' as const };
                  onApply(t, `Unit ${unit}${mesh ? `, ${upAxis}-up` : ''}`);
                }}
              >
                Apply
              </button>
            </div>
          </fieldset>

          {error && (
            <p role="alert" data-testid="calibrate-error" className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-2 py-1 text-[#FB7185]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[#A6ABB8]">Undo with Ctrl+Z</span>
            <button
              type="button"
              className={btnCls}
              data-testid="calibrate-reset"
              disabled={!isCalibrated}
              onClick={() => {
                setUnit(current.original.sourceUnit);
                setUpAxis(current.original.upAxis);
                onApply({ ...current.original, method: 'reset', reference: 'Reset to import' }, 'Reset to imported scale');
              }}
            >
              Reset to import
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
