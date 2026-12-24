/**
 * Inspector pieces for the ADR-0006 production rig (DMX + power cables).
 * - ConnectionsSection: cables in/out, "Hubungkan ke…", disconnect, Auto-chain DMX, findings.
 * - FixtureRigSection: model/mode summary, patch + Auto-patch, power draw.
 * - ControlDeviceInspector: console / node / splitter / dimmer pack / distro.
 * Every rule comes from @veldlux/core (productionRig.ts, rigWorkflow.ts).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Cable, Cpu, Link2, Power, Trash2, Unplug, Wand2 } from 'lucide-react';
import {
  CONTROL_POWER_CATALOG,
  DEFAULT_MAINS_VOLTAGE_V,
  auditProductionRig,
  buildCable,
  cableLengthM,
  cableSpecOptions,
  cablesForItem,
  describeRigFinding,
  findingsForItem,
  fixtureDmxMode,
  getControlPowerSpec,
  itemCurrentA,
  listCablePortOptions,
  listDevicePorts,
  listProductionItems,
  planAutoChainDmx,
  type ControlPowerDevice,
  type ControlPowerKind,
  type ProductionCable,
  type ProductionRigFinding,
  type StageFixture,
  type VeldLuxProject,
} from '@veldlux/core';

const card = 'space-y-2 rounded-xl border border-white/[0.08] bg-[#0C0D10] p-2.5';
const label = 'text-[10px] text-[#A6ABB8]';
const field =
  'mt-0.5 w-full min-h-[26px] rounded-lg border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-[#F5F6FA] disabled:opacity-50';
const smallBtn =
  'inline-flex min-h-[26px] items-center justify-center gap-1 rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-semibold text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849] disabled:opacity-40';
const heading = 'flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#F5F6FA]';

const PORT_LABEL = (port: string) =>
  port
    .replace(/^dmx-out-/, 'DMX OUT ')
    .replace(/^dmx-in$/, 'DMX IN')
    .replace(/^dmx-thru$/, 'DMX THRU')
    .replace(/^power-in$/, 'POWER IN')
    .replace(/^power-out$/, 'POWER OUT')
    .replace(/^circuit-/, 'Sirkuit ');

export const CP_KIND_LABEL: Record<ControlPowerKind, string> = {
  'lighting-console': 'Konsol lighting',
  'dmx-node': 'DMX node',
  'dmx-splitter': 'DMX splitter',
  'dimmer-pack': 'Dimmer pack',
  'power-distro': 'Power distro',
};

export interface RigCallbacks {
  onConnectCables?: (cables: ProductionCable[]) => void;
  onDisconnectCables?: (ids: string[]) => void;
  onAutoPatchDmx?: (fixtureIds?: string[]) => void;
  onAutoChainDmx?: (sourceId: string, port: string, fixtureIds: string[]) => void;
  onSelectObject?: (id: string | null) => void;
}

/* ---------------------------------------------------------------- findings */

export const RigFindingsList: React.FC<{ findings: ProductionRigFinding[] }> = ({ findings }) => {
  if (findings.length === 0) {
    return (
      <p data-testid="rig-findings-ok" className="rounded-lg border border-[#2EE6A6]/30 bg-[#2EE6A6]/10 px-2 py-1 text-[10px] text-[#2EE6A6]">
        Rig OK untuk item ini — tidak ada temuan DMX/daya.
      </p>
    );
  }
  return (
    <ul data-testid="rig-findings" className="space-y-1.5" aria-label="Temuan rig untuk item ini">
      {findings.map((f) => {
        const a = describeRigFinding(f.code);
        const tone =
          f.severity === 'error'
            ? 'border-[#FB7185]/50 bg-[#FB7185]/10'
            : f.severity === 'warning'
              ? 'border-[#FACC15]/50 bg-[#FACC15]/10'
              : 'border-white/[0.1] bg-[#1F222A]';
        const badge = f.severity === 'error' ? 'text-[#FB7185]' : f.severity === 'warning' ? 'text-[#FACC15]' : 'text-[#A6ABB8]';
        return (
          <li key={f.id} data-testid={`rig-finding-${f.code}`} className={`rounded-lg border p-2 text-[10px] leading-snug ${tone}`}>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[#F5F6FA]">{a.title}</span>
              <span className={`shrink-0 font-mono uppercase ${badge}`}>{f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'peringatan' : 'info'}</span>
            </div>
            <p className="mt-0.5 text-[#A6ABB8]">{f.message}</p>
            <p className="mt-0.5 text-[#F5F6FA]/90">
              <span className="font-semibold">Kenapa:</span> {a.why}
            </p>
            <p className="mt-0.5 text-[#2EE6A6]">
              <span className="font-semibold">Perbaiki:</span> {a.fix}
            </p>
          </li>
        );
      })}
    </ul>
  );
};

/* ------------------------------------------------------------- connections */

export const ConnectionsSection: React.FC<
  RigCallbacks & { project: VeldLuxProject; itemId: string; isSimulate: boolean }
> = ({ project, itemId, isSimulate, onConnectCables, onDisconnectCables, onAutoChainDmx, onSelectObject }) => {
  const items = useMemo(() => listProductionItems(project), [project]);
  const self = items.get(itemId);
  const { incoming, outgoing } = cablesForItem(project, itemId);
  const options = useMemo(() => listCablePortOptions(project, itemId).filter((o) => o.targets.length > 0), [project, itemId]);
  const report = useMemo(() => auditProductionRig(project), [project]);
  const findings = findingsForItem(report, itemId);

  const [myPort, setMyPort] = useState('');
  const [target, setTarget] = useState('');
  const [specId, setSpecId] = useState('');
  const [lengthM, setLengthM] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [chainMsg, setChainMsg] = useState<string | null>(null);

  const opt = options.find((o) => o.port === myPort) ?? options[0];
  useEffect(() => {
    setMyPort(options[0]?.port ?? '');
    setTarget('');
    setError(null);
    setChainMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  const targetItems = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of opt?.targets ?? []) m.set(t.itemId, t.itemName);
    return [...m.entries()];
  }, [opt]);
  const [targetItemId, targetPort] = target ? target.split('::') : ['', ''];
  const cableKind = opt?.signal ?? 'dmx';
  const specOptions = cableSpecOptions(cableKind);

  const doConnect = () => {
    if (!opt || !targetItemId || !targetPort) {
      setError('Pilih port sendiri, perangkat tujuan, dan port tujuan.');
      return;
    }
    const len = Number(lengthM);
    const res = buildCable(
      project,
      { itemId, port: opt.port },
      { itemId: targetItemId, port: targetPort },
      { lengthM: lengthM.trim() && Number.isFinite(len) && len > 0 ? len : undefined, specId: specId || undefined },
    );
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onConnectCables?.([res.cable]);
    setError(null);
    setTarget('');
    setLengthM('');
  };

  const hasDmx = self?.ports.some((p) => p.signal === 'dmx') ?? false;
  const doAutoChain = () => {
    const plan = planAutoChainDmx(project, itemId);
    if (!plan.ok) {
      setChainMsg(plan.error);
      return;
    }
    onAutoChainDmx?.(plan.sourceId, plan.port, plan.fixtureIds);
    setChainMsg(`${plan.fixtureIds.length} perangkat dirantai dari ${items.get(plan.sourceId)?.name ?? plan.sourceId} ${PORT_LABEL(plan.port)}; terminator di ujung.`);
  };

  const cableRow = (c: ProductionCable, dir: 'in' | 'out') => {
    const otherId = dir === 'in' ? c.from.itemId : c.to.itemId;
    const otherPort = dir === 'in' ? c.from.port : c.to.port;
    const myP = dir === 'in' ? c.to.port : c.from.port;
    const len = cableLengthM(c, items);
    return (
      <li
        key={c.id}
        data-testid={`cable-row-${c.id}`}
        className="flex items-center gap-1.5 rounded-lg bg-[#1F222A] px-2 py-1 text-[10px]"
      >
        <span className={`shrink-0 rounded px-1 font-mono font-semibold ${c.kind === 'dmx' ? 'bg-[#C084FC]/20 text-[#E9D5FF]' : 'bg-[#FACC15]/20 text-[#FACC15]'}`}>
          {c.kind === 'dmx' ? 'DMX' : 'PWR'}
        </span>
        <span className="min-w-0 flex-1 break-words leading-snug">
          {PORT_LABEL(myP)} {dir === 'in' ? '←' : '→'}{' '}
          <button
            type="button"
            className="underline decoration-dotted hover:text-[#FF7849]"
            onClick={() => onSelectObject?.(otherId)}
          >
            {items.get(otherId)?.name ?? otherId}
          </button>{' '}
          {PORT_LABEL(otherPort)}
          <span className="ml-1 font-mono text-[#A6ABB8]">{len.toFixed(1)} m</span>
        </span>
        <button
          type="button"
          disabled={isSimulate}
          aria-label={`Putus kabel ${PORT_LABEL(myP)} ke ${items.get(otherId)?.name ?? otherId}`}
          data-testid={`disconnect-${c.id}`}
          onClick={() => onDisconnectCables?.([c.id])}
          className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-lg text-[#A6ABB8] hover:bg-[#FB7185]/15 hover:text-[#FB7185] disabled:opacity-40"
        >
          <Unplug className="h-3 w-3" />
        </button>
      </li>
    );
  };

  if (!self) return null;

  return (
    <section data-testid="inspector-connections" aria-label="Koneksi & Kabel" className={card}>
      <div className={heading}>
        <Cable aria-hidden className="h-3.5 w-3.5 text-[#C084FC]" /> Koneksi & Kabel
      </div>
      <div className="flex flex-wrap gap-1 text-[10px] text-[#A6ABB8]">
        Port:{' '}
        {self.ports.map((p) => (
          <span key={p.id} className="rounded bg-[#1F222A] px-1 font-mono">
            {PORT_LABEL(p.id)}
          </span>
        ))}
      </div>

      <div>
        <div className={label}>Masuk ({incoming.length})</div>
        {incoming.length === 0 ? (
          <p className="text-[10px] text-[#A6ABB8]/80">Belum ada kabel masuk.</p>
        ) : (
          <ul className="mt-0.5 space-y-1">{incoming.map((c) => cableRow(c, 'in'))}</ul>
        )}
      </div>
      <div>
        <div className={label}>Keluar ({outgoing.length})</div>
        {outgoing.length === 0 ? (
          <p className="text-[10px] text-[#A6ABB8]/80">Belum ada kabel keluar.</p>
        ) : (
          <ul className="mt-0.5 space-y-1">{outgoing.map((c) => cableRow(c, 'out'))}</ul>
        )}
      </div>

      <fieldset className="space-y-1.5 rounded-lg border border-white/[0.06] p-2" disabled={isSimulate}>
        <legend className="px-1 text-[10px] font-semibold text-[#F5F6FA]">
          <Link2 aria-hidden className="mr-1 inline h-3 w-3" />
          Hubungkan ke…
        </legend>
        {options.length === 0 ? (
          <p className="text-[10px] text-[#A6ABB8]">Tidak ada port kosong yang cocok di perangkat lain.</p>
        ) : (
          <>
            <label className="block">
              <span className={label}>Port item ini</span>
              <select
                data-testid="connect-my-port"
                value={opt?.port ?? ''}
                onChange={(e) => {
                  setMyPort(e.target.value);
                  setTarget('');
                  setSpecId('');
                }}
                className={field}
              >
                {options.map((o) => (
                  <option key={o.port} value={o.port}>
                    {PORT_LABEL(o.port)} ({o.signal === 'dmx' ? 'DMX' : 'daya'}, {o.direction === 'in' ? 'masuk' : 'keluar'})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={label}>Perangkat & port tujuan (hanya yang valid)</span>
              <select
                data-testid="connect-target"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className={field}
              >
                <option value="">— pilih —</option>
                {targetItems.map(([tid, tname]) => (
                  <optgroup key={tid} label={tname}>
                    {opt!.targets
                      .filter((t) => t.itemId === tid)
                      .map((t) => (
                        <option key={`${t.itemId}::${t.port}`} value={`${t.itemId}::${t.port}`}>
                          {tname} · {PORT_LABEL(t.port)}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-[1fr_4.5rem] gap-1.5">
              <label className="block min-w-0">
                <span className={label}>Jenis kabel</span>
                <select data-testid="connect-cable-spec" value={specId} onChange={(e) => setSpecId(e.target.value)} className={field}>
                  <option value="">{cableKind === 'dmx' ? 'DMX512 5-pin XLR (belum di katalog)' : 'Tanpa spec (rating tak dicek)'}</option>
                  {specOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.brand} {c.connectorA}
                      {c.ratedCurrentA?.value != null ? ` · ${c.ratedCurrentA.value} A` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={label}>Panjang (m)</span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  data-testid="connect-length"
                  placeholder="auto"
                  value={lengthM}
                  onChange={(e) => setLengthM(e.target.value)}
                  className={`${field} font-mono`}
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="text-[10px] text-[#FB7185]">
                {error}
              </p>
            )}
            <button type="button" data-testid="connect-cable-btn" onClick={doConnect} className={smallBtn}>
              <Link2 aria-hidden className="h-3 w-3" /> Sambungkan
            </button>
          </>
        )}
      </fieldset>

      {hasDmx && (
        <div className="space-y-1">
          <button
            type="button"
            disabled={isSimulate}
            data-testid="auto-chain-dmx-btn"
            onClick={doAutoChain}
            className={smallBtn}
            title="Rantai DMX otomatis (tetangga terdekat) dari port DMX OUT kosong; terminator di lampu terakhir"
          >
            <Wand2 aria-hidden className="h-3 w-3" /> Auto-chain DMX
          </button>
          {chainMsg && (
            <p role="status" data-testid="auto-chain-msg" className="text-[10px] text-[#A6ABB8]">
              {chainMsg}
            </p>
          )}
        </div>
      )}

      <div>
        <div className={`${label} mb-1`}>Temuan rig ({findings.length})</div>
        <RigFindingsList findings={findings} />
      </div>
    </section>
  );
};

/* ----------------------------------------------------------- fixture rig */

export const FixtureRigSection: React.FC<
  RigCallbacks & {
    project: VeldLuxProject;
    fixture: StageFixture;
    isSimulate: boolean;
    onUpdateFixture: (fx: StageFixture) => void;
  }
> = ({ project, fixture, isSimulate, onUpdateFixture, onAutoPatchDmx, ...rest }) => {
  const items = useMemo(() => listProductionItems(project), [project]);
  const voltage = project.electricalConfig?.voltageV ?? DEFAULT_MAINS_VOLTAGE_V;
  const item = items.get(fixture.id);
  const current = item ? itemCurrentA(item, voltage) : null;
  const mode = fixtureDmxMode(fixture);
  const isAudio = fixture.kind === 'speaker';
  const isAtmo = fixture.kind === 'fog' || fixture.kind === 'hazer';
  const catLabel = isAudio ? 'Audio' : isAtmo ? 'Atmosphere' : 'Lighting';
  const catColor = isAudio ? '#FF7849' : isAtmo ? '#2EE6A6' : '#FACC15';
  const hasThru = item?.ports.some((p) => p.id === 'dmx-thru') ?? false;

  return (
    <>
      <section data-testid="inspector-fixture-rig" aria-label={`${catLabel} rig`} className={card}>
        <div className={heading}>
          <span className="rounded px-1 font-mono text-[9px]" style={{ color: catColor, backgroundColor: `${catColor}1f` }}>
            {catLabel}
          </span>
          Patch & Daya
        </div>
        {!isAudio && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-mono text-[#F5F6FA]" data-testid="fixture-rig-patch">
              {fixture.dmxUniverse != null && fixture.dmxAddress != null
                ? `U${fixture.dmxUniverse}.${fixture.dmxAddress}${mode ? `–${fixture.dmxAddress + mode.channelCount - 1}` : ''}`
                : 'Belum dipatch'}
            </span>
            <span className="text-[#A6ABB8]">{mode ? `${mode.name} · ${mode.channelCount} ch` : 'mode DMX tidak diketahui (pilih model katalog)'}</span>
            <button
              type="button"
              disabled={isSimulate || !mode}
              data-testid="auto-patch-dmx-btn"
              onClick={() => onAutoPatchDmx?.([fixture.id])}
              className={smallBtn}
              title="Alamat berurutan tanpa tumpang tindih; patch manual lain dipertahankan"
            >
              <Wand2 aria-hidden className="h-3 w-3" /> Auto-patch
            </button>
          </div>
        )}
        {!isAudio && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <label className="flex min-h-[24px] items-center gap-1.5 text-[10px] text-[#F5F6FA]">
              <input
                type="checkbox"
                disabled={isSimulate}
                data-testid="fixture-patch-manual"
                checked={Boolean(fixture.dmxPatchManual)}
                onChange={(e) => onUpdateFixture({ ...fixture, dmxPatchManual: e.target.checked || undefined })}
                className="h-3.5 w-3.5 accent-[#2EE6A6]"
              />
              Kunci patch manual
            </label>
            {hasThru && (
              <label className="flex min-h-[24px] items-center gap-1.5 text-[10px] text-[#F5F6FA]">
                <input
                  type="checkbox"
                  disabled={isSimulate}
                  data-testid="fixture-terminator"
                  checked={Boolean(fixture.dmxTerminated)}
                  onChange={(e) => onUpdateFixture({ ...fixture, dmxTerminated: e.target.checked || undefined })}
                  className="h-3.5 w-3.5 accent-[#2EE6A6]"
                />
                Terminator 120 Ω di THRU
              </label>
            )}
          </div>
        )}
        <div data-testid="fixture-rig-power" className="flex items-center gap-1.5 text-[10px] text-[#A6ABB8]">
          <Power aria-hidden className="h-3 w-3" />
          <span className="font-mono text-[#F5F6FA]">{fixture.powerWatts} W</span>
          {current && (
            <span className="font-mono">
              ≈ {current.amps.toFixed(2)} A @ {voltage} V ({current.provenance === 'datasheet' ? 'datasheet' : current.provenance === 'derived' ? 'W/V' : 'tidak diketahui'})
            </span>
          )}
        </div>
      </section>
      <ConnectionsSection project={project} itemId={fixture.id} isSimulate={isSimulate} {...rest} />
    </>
  );
};

/* ---------------------------------------------------- control & power device */

export const ControlDeviceInspector: React.FC<
  RigCallbacks & {
    project: VeldLuxProject;
    device: ControlPowerDevice;
    isSimulate: boolean;
    asideStyle?: React.CSSProperties;
    onUpsert?: (devices: ControlPowerDevice[]) => void;
    onDelete?: (ids: string[]) => void;
  }
> = ({ project, device, isSimulate, asideStyle, onUpsert, onDelete, onAutoPatchDmx, ...rest }) => {
  const spec = getControlPowerSpec(device);
  const ports = listDevicePorts(device);
  const report = useMemo(() => auditProductionRig(project), [project]);
  const items = useMemo(() => listProductionItems(project), [project]);
  const voltage = project.electricalConfig?.voltageV ?? DEFAULT_MAINS_VOLTAGE_V;
  const current = items.get(device.id) ? itemCurrentA(items.get(device.id)!, voltage) : null;
  const circuits = report.circuits.filter((c) => c.distroId === device.id);
  const segments = report.segments.filter((s) => s.sourceId === device.id);
  const update = (patch: Partial<ControlPowerDevice>) => onUpsert?.([{ ...device, ...patch }]);
  const models = Object.values(CONTROL_POWER_CATALOG).filter((s) => s.kind === device.kind);
  const dmxOutPorts = ports.filter((p) => p.id.startsWith('dmx-out-'));
  const hasThru = ports.some((p) => p.id === 'dmx-thru');

  return (
    <aside
      id="inspector-panel"
      tabIndex={-1}
      aria-label="Control and power device inspector"
      data-testid="control-device-inspector"
      style={asideStyle}
      className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      {isSimulate && (
        <p data-testid="inspector-simulate-notice" className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] text-[#E9D5FF]">
          <span className="font-semibold">Simulate mode</span> — edit dikunci. Kembali ke Design untuk mengubah.
        </p>
      )}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {rest.onSelectObject && (
              <button
                type="button"
                data-testid="inspector-deselect-btn"
                onClick={() => rest.onSelectObject?.(null)}
                aria-label="Back to Venue and Environment settings"
                className="inline-flex min-h-[26px] shrink-0 items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-medium hover:border-[#FF7849]/60 hover:text-[#FF7849]"
              >
                ← Venue
              </button>
            )}
            <div className="truncate text-sm font-semibold">{device.name}</div>
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px] uppercase text-[#F5F6FA]/80">
            <Cpu aria-hidden className="h-3 w-3" /> Control & Power · {CP_KIND_LABEL[device.kind]}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isSimulate}
            aria-label="Toggle device power"
            aria-pressed={device.power !== false}
            onClick={() => update({ power: device.power === false })}
            className={`inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg disabled:opacity-40 ${
              device.power !== false ? 'bg-[#2EE6A6]/20 text-[#2EE6A6]' : 'bg-[#1F222A] text-[#A6ABB8]'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isSimulate}
            aria-label="Delete device"
            data-testid="delete-control-device-btn"
            onClick={() => onDelete?.([device.id])}
            className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg text-[#A6ABB8] hover:bg-[#FB7185]/15 hover:text-[#FB7185] disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <section className={card} aria-label="Model">
        <label className="block">
          <span className={label}>Model (katalog)</span>
          <select
            data-testid="control-device-model"
            disabled={isSimulate}
            value={device.specId ?? ''}
            onChange={(e) => update({ specId: e.target.value || undefined })}
            className={field}
          >
            {!spec && <option value="">Tidak terhubung ke katalog</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.brand} {m.model}
                {m.provenance === 'estimated' ? ' (estimasi)' : ''}
              </option>
            ))}
          </select>
        </label>
        {spec && (
          <p className="text-[10px] text-[#A6ABB8]">
            {spec.dmxOutputPorts > 0 ? `${spec.dmxOutputPorts}× DMX OUT · ` : ''}
            {spec.universesMax.value != null ? `maks ${spec.universesMax.value} universe · ` : ''}
            RDM {spec.rdm == null ? '?' : spec.rdm ? 'ya' : 'tidak'} · opto {spec.optoIsolated == null ? '?' : spec.optoIsolated ? 'ya' : 'tidak'}
          </p>
        )}
        {current && (
          <p data-testid="control-device-load" className="font-mono text-[10px] text-[#A6ABB8]">
            {device.kind === 'dimmer-pack' ? 'Beban maks' : 'Arus'} ≈ {current.amps.toFixed(2)} A @ {voltage} V ({current.sourceRef})
          </p>
        )}
      </section>

      {dmxOutPorts.length > 0 && (
        <section className={card} aria-label="Port DMX" data-testid="control-device-ports">
          <div className={heading}>Port DMX & universe</div>
          {dmxOutPorts.map((p) => {
            const seg = segments.find((s) => s.sourcePort === p.id);
            return (
              <div key={p.id} className="flex items-center gap-2">
                <span className="w-20 shrink-0 font-mono text-[10px]">{PORT_LABEL(p.id)}</span>
                <label className="flex items-center gap-1 text-[10px] text-[#A6ABB8]">
                  U
                  <input
                    type="number"
                    min={1}
                    disabled={isSimulate}
                    aria-label={`Universe ${PORT_LABEL(p.id)}`}
                    data-testid={`port-universe-${p.id}`}
                    value={device.portUniverses?.[p.id] ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const next = { ...(device.portUniverses ?? {}) };
                      if (raw === '') delete next[p.id];
                      else next[p.id] = Math.max(1, Math.round(Number(raw) || 1));
                      update({ portUniverses: next });
                    }}
                    className="min-h-[24px] w-14 rounded-lg border border-white/[0.1] bg-[#1F222A] px-1.5 font-mono text-xs text-[#F5F6FA]"
                  />
                </label>
                <span className="truncate text-[10px] text-[#A6ABB8]">
                  {seg ? `${seg.receiverIds.length} unit · ${seg.lengthM.toFixed(0)} m${seg.terminated ? ' · term.' : ''}` : 'kosong'}
                </span>
              </div>
            );
          })}
          <button
            type="button"
            disabled={isSimulate}
            data-testid="auto-patch-dmx-btn"
            onClick={() => onAutoPatchDmx?.()}
            className={smallBtn}
            title="Patch ulang semua lampu non-manual mengikuti universe jalur kabel"
          >
            <Wand2 aria-hidden className="h-3 w-3" /> Auto-patch semua lampu
          </button>
        </section>
      )}

      {device.kind === 'dimmer-pack' && (
        <section className={card} aria-label="Patch dimmer pack">
          <div className={heading}>Patch DMX</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={label}>Universe</span>
              <input
                type="number"
                min={1}
                disabled={isSimulate}
                value={device.dmxUniverse ?? ''}
                onChange={(e) => update({ dmxUniverse: e.target.value === '' ? undefined : Math.max(1, Math.round(Number(e.target.value) || 1)), dmxPatchManual: true })}
                className={`${field} font-mono`}
              />
            </label>
            <label className="block">
              <span className={label}>Alamat</span>
              <input
                type="number"
                min={1}
                max={512}
                disabled={isSimulate}
                value={device.dmxAddress ?? ''}
                onChange={(e) =>
                  update({ dmxAddress: e.target.value === '' ? undefined : Math.max(1, Math.min(512, Math.round(Number(e.target.value) || 1))), dmxPatchManual: true })
                }
                className={`${field} font-mono`}
              />
            </label>
          </div>
          {spec?.dmxModes && spec.dmxModes.length > 0 && (
            <label className="block">
              <span className={label}>Mode DMX</span>
              <select disabled={isSimulate} value={device.dmxModeName ?? ''} onChange={(e) => update({ dmxModeName: e.target.value || undefined })} className={field}>
                <option value="">Default ({spec.dmxModes[spec.dmxModes.length - 1]!.name})</option>
                {spec.dmxModes.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} ({m.channelCount} ch)
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
      )}

      {hasThru && (
        <label className="flex min-h-[24px] items-center gap-1.5 px-1 text-[10px]">
          <input
            type="checkbox"
            disabled={isSimulate}
            data-testid="device-terminator"
            checked={Boolean(device.dmxTerminated)}
            onChange={(e) => update({ dmxTerminated: e.target.checked || undefined })}
            className="h-3.5 w-3.5 accent-[#2EE6A6]"
          />
          Terminator 120 Ω di DMX THRU
        </label>
      )}

      {device.kind === 'power-distro' && (
        <section className={card} aria-label="Sirkuit distro" data-testid="distro-circuits">
          <div className={heading}>Sirkuit & beban</div>
          {ports.map((p, i) => {
            const c = circuits.find((x) => x.port === p.id);
            const breaker = c?.breakerA ?? spec?.circuits?.[i]?.breakerA ?? project.electricalConfig?.breakerAmps ?? 16;
            const load = c?.loadA ?? 0;
            const pct = breaker > 0 ? Math.min(100, (load / breaker) * 100) : 0;
            return (
              <div key={p.id} className="space-y-0.5">
                <div className="flex justify-between font-mono text-[10px]">
                  <span>
                    {PORT_LABEL(p.id)} · {spec?.circuits?.[i]?.phase ?? 'L1'} · MCB {breaker} A
                  </span>
                  <span className={pct > 100 ? 'text-[#FB7185]' : pct > 80 ? 'text-[#FACC15]' : 'text-[#2EE6A6]'}>{load.toFixed(2)} A</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#1F222A]" aria-hidden>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: pct > 100 ? '#FB7185' : pct > 80 ? '#FACC15' : '#2EE6A6' }}
                  />
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className={card} aria-label="Posisi">
        <div className={heading}>Posisi (m)</div>
        <div className="grid grid-cols-3 gap-2">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="text-[10px] font-bold uppercase text-[#A6ABB8]">{axis}</span>
              <input
                type="number"
                step={0.1}
                disabled={isSimulate || device.locked}
                data-testid={`control-device-pos-${axis}`}
                value={device.position[axis]}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) update({ position: { ...device.position, [axis]: n } });
                }}
                className={`${field} font-mono`}
              />
            </label>
          ))}
        </div>
      </section>

      <ConnectionsSection project={project} itemId={device.id} isSimulate={isSimulate} {...rest} />
    </aside>
  );
};
