import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import {
  canDrawFloorOnVenue,
  createDrawnFloorRoom,
  listDrawnFloors,
  snapFloorPoint,
  updateDrawnFloorRoomPoints,
  validateFloorPolygon,
  type FloorPlanRoomPolygon,
  type FloorPointXZ,
  type FloorPolygonIssue,
  type Venue,
} from '@veldlux/core';
import {
  dispatchDrawFloor,
  getDrawFloorState,
  resetDrawFloor,
  setDrawFloorCursor,
  useDrawFloorState,
} from '../lib/drawFloorSession';

const ISSUE_TEXT: Record<FloorPolygonIssue, string> = {
  'too-few-points': 'Need at least 3 points',
  'non-finite': 'Invalid coordinate',
  'duplicate-vertex': 'Two points are identical',
  'zero-area': 'Area must be greater than 0 m²',
  'self-intersection': 'Edges cross each other (self-intersection)',
};

export function describeFloorIssues(issues: readonly FloorPolygonIssue[]): string {
  return issues.map((i) => ISSUE_TEXT[i]).join(' · ');
}

interface CanvasLayerProps {
  datumY: number;
  originXZ: FloorPointXZ;
  gridM: number;
  venue: Venue;
}

/** In-canvas Draw Floor layer: ray → datum plane (y = datum), snapping and preview. */
export function DrawFloorCanvasLayer({ datumY, originXZ, gridM, venue }: CanvasLayerProps) {
  const { camera, gl } = useThree();
  const { session, cursor } = useDrawFloorState();

  useEffect(() => {
    const el = gl.domElement;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -datumY);
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = new THREE.Vector3();
    let down: { x: number; y: number } | null = null;

    const snapAt = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(plane, hit)) return null;
      return snapFloorPoint(
        { x: hit.x, z: hit.z },
        {
          points: getDrawFloorState().session.points,
          gridM,
          originXZ,
          snapRadiusM: Math.max(0.15, gridM * 0.6),
          ortho: ev.shiftKey,
        },
      );
    };
    const onMove = (ev: PointerEvent) => setDrawFloorCursor(snapAt(ev));
    const onDown = (ev: PointerEvent) => {
      down = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
    };
    const onUp = (ev: PointerEvent) => {
      if (!down || ev.button !== 0) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      down = null;
      if (moved > 4) return; // orbit drag
      const s = snapAt(ev);
      if (s) dispatchDrawFloor({ type: 'add-point', point: s.point });
    };
    const onLeave = () => setDrawFloorCursor(null);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [gl, camera, datumY, gridM, originXZ.x, originXZ.z]);

  const y = datumY + 0.03;
  const pts = session.points;
  const linePts = useMemo(() => {
    const arr: [number, number, number][] = pts.map((p) => [p.x, y, p.z]);
    if (session.status === 'closed' && pts.length > 0) arr.push([pts[0]!.x, y, pts[0]!.z]);
    else if (cursor && pts.length > 0) arr.push([cursor.point.x, y, cursor.point.z]);
    return arr;
  }, [pts, cursor, session.status, y]);

  const existing = useMemo(() => listDrawnFloors(venue), [venue]);

  return (
    <group>
      {existing.map((f) => (
        <Line
          key={f.id}
          points={[...f.points.map((p) => [p.x, f.elevationM + 0.025, p.z] as [number, number, number]), [f.points[0]!.x, f.elevationM + 0.025, f.points[0]!.z]]}
          color="#C084FC"
          lineWidth={1.5}
          dashed
          dashSize={0.3}
          gapSize={0.15}
        />
      ))}
      {linePts.length >= 2 && <Line points={linePts} color="#2EE6A6" lineWidth={2.5} />}
      {pts.map((p, i) => (
        <mesh key={`${i}-${p.x}-${p.z}`} position={[p.x, y, p.z]}>
          <sphereGeometry args={[i === 0 ? 0.16 : 0.11, 12, 12]} />
          <meshBasicMaterial color={i === 0 ? '#FF7849' : '#2EE6A6'} />
        </mesh>
      ))}
      {cursor && session.status !== 'closed' && (
        <mesh position={[cursor.point.x, y, cursor.point.z]}>
          <ringGeometry args={[0.12, 0.2, 24]} />
          <meshBasicMaterial
            color={cursor.snap === 'vertex' ? '#FF7849' : cursor.snap === 'edge' ? '#C084FC' : '#F5F6FA'}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
}

interface PanelProps {
  venue: Venue;
  datumY: number;
  disabled: boolean;
  onSetDrawnFloors: (rooms: FloorPlanRoomPolygon[]) => void;
  onExit: () => void;
}

const fmt = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const inputCls =
  'min-h-[28px] w-full rounded-xl border border-white/[0.09] bg-[#0C0D10] px-2 py-1 font-mono text-[11px] tabular-nums text-[#F5F6FA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6]';
const btnCls =
  'inline-flex min-h-[28px] min-w-[24px] items-center justify-center rounded-xl border border-white/[0.09] bg-[#1F222A] px-2.5 py-1 text-[11px] font-medium text-[#F5F6FA] hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6] disabled:opacity-40';

/** Floating Draw Floor HUD (keyboard/ARIA operable) + list/edit/delete of drawn floors. */
export function DrawFloorPanel({ venue, datumY, disabled, onSetDrawnFloors, onExit }: PanelProps) {
  const { session, cursor } = useDrawFloorState();
  const [lengthText, setLengthText] = useState('');
  const [direction, setDirection] = useState<'cursor' | '+x' | '-x' | '+z' | '-z'>('cursor');
  const [name, setName] = useState('');
  const [manualX, setManualX] = useState('');
  const [manualZ, setManualZ] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPts, setEditPts] = useState<FloorPointXZ[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const lengthRef = useRef<HTMLInputElement>(null);
  const floors = useMemo(() => listDrawnFloors(venue), [venue]);
  const allowed = canDrawFloorOnVenue(venue);
  const ruler = venue.floorPlan?.ruler;
  const drawnRooms = useMemo(() => floors.map((f) => f.room), [floors]);

  const pts = session.points;
  const last = pts[pts.length - 1];
  const preview = useMemo(() => (pts.length >= 3 ? validateFloorPolygon(pts) : null), [pts]);
  const cursorLen = last && cursor ? Math.hypot(cursor.point.x - last.x, cursor.point.z - last.z) : null;

  const addLength = () => {
    const v = Number(lengthText.replace(',', '.'));
    if (!last || !Number.isFinite(v) || v <= 0) return;
    const axisDir: Record<'+x' | '-x' | '+z' | '-z', FloorPointXZ> = {
      '+x': { x: last.x + 1, z: last.z },
      '-x': { x: last.x - 1, z: last.z },
      '+z': { x: last.x, z: last.z + 1 },
      '-z': { x: last.x, z: last.z - 1 },
    };
    const toward =
      direction !== 'cursor'
        ? axisDir[direction]
        : cursor?.point ??
          (pts.length >= 2
            ? { x: 2 * last.x - pts[pts.length - 2]!.x, z: 2 * last.z - pts[pts.length - 2]!.z }
            : axisDir['+x']);
    dispatchDrawFloor({ type: 'add-length', lengthM: v, toward });
    setLengthText('');
  };

  const commit = () => {
    if (session.status !== 'closed' || disabled || !allowed) return;
    const room = createDrawnFloorRoom(session.points, {
      id: `drawn-floor-${Date.now().toString(36)}`,
      name: name.trim() || `Drawn Floor ${floors.length + 1}`,
      elevationM: datumY,
      ruler,
    });
    onSetDrawnFloors([...drawnRooms, room]);
    resetDrawFloor();
    setName('');
  };

  const commitRef = useRef(commit);
  commitRef.current = commit;

  // Keyboard: Esc cancel, Backspace remove point, Enter close/commit, digits → side length.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      const s = getDrawFloorState().session;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (s.points.length > 0) resetDrawFloor();
        else onExit();
        return;
      }
      if (typing) return;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopImmediatePropagation();
        dispatchDrawFloor({ type: 'remove-last' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (s.status === 'closed') commitRef.current();
        else dispatchDrawFloor({ type: 'close' });
      } else if (/^[0-9.]$/.test(e.key) && s.points.length > 0 && s.status !== 'closed' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLengthText((prev) => prev + e.key);
        lengthRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onExit]);
  useEffect(() => () => resetDrawFloor(), []);

  const startEdit = (id: string) => {
    const f = floors.find((x) => x.id === id);
    if (!f) return;
    setEditingId(id);
    setEditPts(f.points.map((p) => ({ x: Math.round(p.x * 1000) / 1000, z: Math.round(p.z * 1000) / 1000 })));
    setEditError(null);
  };
  const saveEdit = () => {
    const f = floors.find((x) => x.id === editingId);
    if (!f || !ruler) return;
    const v = validateFloorPolygon(editPts);
    if (!v.valid) {
      setEditError(describeFloorIssues(v.issues));
      return;
    }
    onSetDrawnFloors(drawnRooms.map((r) => (r.id === f.id ? updateDrawnFloorRoomPoints(r, v.normalized, ruler) : r)));
    setEditingId(null);
  };

  const statusText =
    session.status === 'closed'
      ? `Polygon closed · ${fmt(session.validation?.areaM2 ?? 0)} m² — name it and press Enter or Save`
      : pts.length === 0
        ? 'Click the first corner on the datum plane'
        : `${pts.length} point${pts.length > 1 ? 's' : ''}${cursorLen !== null ? ` · side ${fmt(cursorLen)} m` : ''}${cursor ? ` · snap ${cursor.snap}${cursor.ortho ? ' (ortho)' : ''}` : ''}`;
  const issueText = session.validation && !session.validation.valid ? describeFloorIssues(session.validation.issues) : null;

  return (
    <section
      role="region"
      aria-label="Draw Floor"
      data-testid="draw-floor-panel"
      className="pointer-events-auto w-[300px] max-w-[92vw] rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-2.5 text-[11px] text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[12px] font-semibold">Draw Floor</h2>
        <button type="button" className={btnCls} onClick={onExit} aria-label="Exit Draw Floor tool" data-testid="draw-floor-exit">
          Done
        </button>
      </div>
      {!allowed ? (
        <p role="note" className="rounded-xl border border-[#FACC15]/40 bg-[#FACC15]/10 p-2 text-[#FACC15]" data-testid="draw-floor-unavailable">
          This venue uses an imported 3D model. Draw Floor is only available for venues without a 3D model file (blank studio / floor plan).
        </p>
      ) : disabled ? (
        <p role="note" className="rounded-xl border border-[#FACC15]/40 bg-[#FACC15]/10 p-2 text-[#FACC15]">
          Simulate mode — switch to Design to draw floors.
        </p>
      ) : (
        <>
          <p className="mb-1.5 text-[10px] leading-4 text-[#A6ABB8]">
            Click corners on the datum plane (y = {fmt(datumY)} m). Snaps to grid, points and edges · Shift = ortho · type a side length + Enter · Enter / click first point = close · Backspace = remove point · Esc = cancel.
          </p>
          <p aria-live="polite" data-testid="draw-floor-status" data-points={pts.length} data-status={session.status} className="mb-1.5 rounded-xl bg-[#0C0D10] px-2 py-1 font-mono tabular-nums text-[#2EE6A6]">
            {statusText}
            {preview && session.status !== 'closed' && preview.valid ? ` · area ${fmt(preview.areaM2)} m²` : ''}
          </p>
          {issueText && (
            <p role="alert" data-testid="draw-floor-error" className="mb-1.5 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-2 py-1 text-[#FB7185]">
              {issueText}
            </p>
          )}
          {session.status !== 'closed' ? (
            <>
              <div className="mb-1.5 flex items-end gap-1.5">
                <label className="flex-1">
                  <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Side length (m)</span>
                  <input
                    ref={lengthRef}
                    data-testid="draw-floor-length"
                    inputMode="decimal"
                    className={inputCls}
                    value={lengthText}
                    disabled={!last}
                    onChange={(e) => setLengthText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addLength();
                      }
                    }}
                  />
                </label>
                <label>
                  <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Direction</span>
                  <select
                    data-testid="draw-floor-direction"
                    className={inputCls}
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as typeof direction)}
                  >
                    <option value="cursor">Cursor</option>
                    <option value="+x">+X</option>
                    <option value="-x">−X</option>
                    <option value="+z">+Z</option>
                    <option value="-z">−Z</option>
                  </select>
                </label>
                <button type="button" className={btnCls} disabled={!last} onClick={addLength}>
                  Add side
                </button>
              </div>
              <fieldset className="mb-1.5 flex items-end gap-1.5">
                <legend className="mb-0.5 text-[10px] text-[#A6ABB8]">Add point by coordinates (m)</legend>
                <label className="flex-1">
                  <span className="sr-only">X (m)</span>
                  <input data-testid="draw-floor-x" aria-label="Point X (m)" placeholder="X" inputMode="decimal" className={inputCls} value={manualX} onChange={(e) => setManualX(e.target.value)} />
                </label>
                <label className="flex-1">
                  <span className="sr-only">Z (m)</span>
                  <input data-testid="draw-floor-z" aria-label="Point Z (m)" placeholder="Z" inputMode="decimal" className={inputCls} value={manualZ} onChange={(e) => setManualZ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const x = Number(manualX.replace(',', '.'));
                        const z = Number(manualZ.replace(',', '.'));
                        if (manualX !== '' && manualZ !== '' && Number.isFinite(x) && Number.isFinite(z)) {
                          dispatchDrawFloor({ type: 'add-point', point: { x, z } });
                          setManualX('');
                          setManualZ('');
                        }
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className={btnCls}
                  data-testid="draw-floor-add-point"
                  onClick={() => {
                    const x = Number(manualX.replace(',', '.'));
                    const z = Number(manualZ.replace(',', '.'));
                    if (manualX === '' || manualZ === '' || !Number.isFinite(x) || !Number.isFinite(z)) return;
                    dispatchDrawFloor({ type: 'add-point', point: { x, z } });
                    setManualX('');
                    setManualZ('');
                  }}
                >
                  Add
                </button>
              </fieldset>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={btnCls} data-testid="draw-floor-close" disabled={pts.length < 3} onClick={() => dispatchDrawFloor({ type: 'close' })}>
                  Close polygon
                </button>
                <button type="button" className={btnCls} data-testid="draw-floor-undo-point" disabled={pts.length === 0} onClick={() => dispatchDrawFloor({ type: 'remove-last' })}>
                  Remove point
                </button>
                <button type="button" className={btnCls} data-testid="draw-floor-cancel" disabled={pts.length === 0} onClick={() => resetDrawFloor()}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-end gap-1.5">
              <label className="flex-1">
                <span className="mb-0.5 block text-[10px] text-[#A6ABB8]">Floor name</span>
                <input
                  data-testid="draw-floor-name"
                  className={inputCls}
                  value={name}
                  placeholder={`Drawn Floor ${floors.length + 1}`}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commit();
                    }
                  }}
                />
              </label>
              <button
                type="button"
                data-testid="draw-floor-save"
                className="inline-flex min-h-[28px] items-center rounded-xl bg-[#FF7849] px-3 py-1 text-[11px] font-semibold text-[#0C0D10] hover:bg-[#FF7849]/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6]"
                onClick={commit}
              >
                Save floor
              </button>
              <button type="button" className={btnCls} onClick={() => dispatchDrawFloor({ type: 'remove-last' })}>
                Reopen
              </button>
            </div>
          )}
        </>
      )}

      {floors.length > 0 && (
        <div className="mt-2 border-t border-white/[0.08] pt-2">
          <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#A6ABB8]">Drawn floors ({floors.length})</h3>
          <ul className="flex flex-col gap-1" data-testid="drawn-floor-list">
            {floors.map((f) => (
              <li key={f.id} data-testid="drawn-floor-item" data-floor-id={f.id} className="rounded-xl bg-[#1F222A] p-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="flex-1 truncate font-medium">{f.name}</span>
                  <span className="font-mono tabular-nums text-[#A6ABB8]" data-testid="drawn-floor-area">{fmt(f.areaM2)} m²</span>
                  <button type="button" className={btnCls} aria-label={`Edit points of ${f.name}`} disabled={disabled} onClick={() => (editingId === f.id ? setEditingId(null) : startEdit(f.id))}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-[28px] min-w-[24px] items-center rounded-xl border border-[#FB7185]/50 bg-[#FB7185]/15 px-2 py-1 text-[11px] font-medium text-[#FB7185] hover:bg-[#FB7185]/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EE6A6] disabled:opacity-40"
                    aria-label={`Delete ${f.name}`}
                    data-testid="drawn-floor-delete"
                    disabled={disabled}
                    onClick={() => onSetDrawnFloors(drawnRooms.filter((r) => r.id !== f.id))}
                  >
                    Delete
                  </button>
                </div>
                {editingId === f.id && (
                  <div className="mt-1.5" data-testid="drawn-floor-editor">
                    <table className="w-full font-mono tabular-nums">
                      <thead>
                        <tr className="text-[10px] text-[#A6ABB8]">
                          <th scope="col" className="text-left">#</th>
                          <th scope="col">X (m)</th>
                          <th scope="col">Z (m)</th>
                          <th scope="col"><span className="sr-only">Remove</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {editPts.map((p, i) => (
                          <tr key={i}>
                            <td>{i + 1}</td>
                            {(['x', 'z'] as const).map((k) => (
                              <td key={k} className="px-0.5">
                                <input
                                  aria-label={`Point ${i + 1} ${k.toUpperCase()} (m)`}
                                  data-testid={`drawn-floor-vertex-${i}-${k}`}
                                  inputMode="decimal"
                                  className={inputCls}
                                  value={String(p[k])}
                                  onChange={(e) => {
                                    const n = Number(e.target.value.replace(',', '.'));
                                    setEditPts((prev) => prev.map((q, j) => (j === i ? { ...q, [k]: Number.isFinite(n) ? n : q[k] } : q)));
                                  }}
                                />
                              </td>
                            ))}
                            <td>
                              <button type="button" className={btnCls} aria-label={`Remove point ${i + 1}`} disabled={editPts.length <= 3} onClick={() => setEditPts((prev) => prev.filter((_, j) => j !== i))}>
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {editError && (
                      <p role="alert" className="mt-1 text-[#FB7185]">{editError}</p>
                    )}
                    <div className="mt-1.5 flex gap-1.5">
                      <button type="button" className={btnCls} data-testid="drawn-floor-save-edit" onClick={saveEdit}>
                        Apply points
                      </button>
                      <button type="button" className={btnCls} onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
