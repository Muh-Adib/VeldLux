import { resolveEquipmentMainsDrawW, resolveProjectorSpec } from './catalog';
import { AUDIO_CATALOG } from './catalogs/audio';
import {
  AVOIP_CATALOG,
  CABLE_CATALOG,
  CONTROL_DEVICE_CATALOG,
  DISPLAY_CONTROLLER_CATALOG,
  MEDIA_SERVER_CATALOG,
  POWER_CATALOG,
  SWITCH_CATALOG,
} from './catalogs/infrastructure';
import { SENSOR_CATALOG } from './catalogs/sensors';
import { SIGNAL_PROCESSOR_CATALOG } from './catalogs/signalPath';
import {
  estimateCableRunM,
  formatLabel,
  planVideoCableRun,
  resolveCableReach,
  type VideoCableRunPlan,
} from './cableReach';
import {
  ATMOSPHERE_CATALOG,
  evaluateLedWallGroup,
  LIGHTING_CATALOG,
} from './equipmentP0';
import { planProjectLedWalls } from './ledWall';
import type {
  AvRigLink,
  AvRigNode,
  AvRigState,
  CableSpec,
  EquipmentBase,
  InfrastructureMethod,
  PowerControlMethod,
  ProjectorSpec,
  VeldLuxProject,
  Vec3,
  VideoFormatSpec,
} from './types';

export interface SignalChainAuditFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category:
    | 'cable-length'
    | 'connector'
    | 'output-capacity'
    | 'network-switch'
    | 'power-circuit'
    | 'blend-consistency'
    | 'power-control'
    | 'sensor-link';
  message: string;
  recommendation?: string;
  affectedIds?: string[];
}

export interface ElectricalCircuitAllocation {
  circuitId: string;
  phase?: 'L1' | 'L2' | 'L3';
  loadW: number;
  safeCeilingW: number;
  marginW: number;
  deviceLabels: string[];
}

export interface LinkBandwidthEstimate {
  linkId: string;
  gbps: number | null;
  source: string;
}

export interface SignalChainAuditReport {
  method: InfrastructureMethod;
  powerControl: PowerControlMethod;
  valid: boolean;
  errorCount: number;
  warningCount: number;
  circuits?: ElectricalCircuitAllocation[];
  linkBandwidthsGbps?: LinkBandwidthEstimate[];
  igmpSnoopingRequired?: boolean;
  cableAssumptions?: string;
  findings: SignalChainAuditFinding[];
  summary: {
    projectorCount: number;
    sensorCount: number;
    nodeCount: number;
    videoLinkCount: number;
    controlLinkCount: number;
    syncLinkCount: number;
    totalPowerWatts: number;
    circuits220v16a: number;
    breakerNominalW: number;
    breakerContinuousSafeW: number;
    switchPortsUsed: number;
    switchPortsAvailable: number;
    estimatedBandwidthGbps: number;
  };
}

export const INFRASTRUCTURE_METHOD_LABELS: Record<InfrastructureMethod, string> = {
  'direct-hdmi': 'Direct Workstation HDMI/DP',
  'mediaserver-gpu': 'Media Server + Display Splitter (Fx4)',
  'multi-pc-cluster': 'Multi-PC Sync Cluster (nDisplay / Watchout)',
  'avoip-sdvoe': 'AV-over-IP 10GbE Matrix (SDVoE / ZyPer4K)',
  'distributed-player': 'Distributed Sync Players (BrightSign XT5)',
  'lan-streaming': 'LAN Network Streaming / Control Hybrid',
};

export const POWER_CONTROL_LABELS: Record<PowerControlMethod, string> = {
  pjlink: 'PJLink (TCP 4352 over LAN)',
  rs232: 'RS-232 Serial Matrix',
  'vendor-software': 'Vendor Management Utility (Epson/Panasonic)',
  companion: 'Bitfocus Companion / Stream Deck LAN',
  manual: 'Manual Local Power / Breaker Only',
};

function estimateCableLengthM(a: Vec3, b: Vec3, slackFactor = 1.2): number {
  return estimateCableRunM(a, b, slackFactor);
}

export function defaultRackOrigin(project: VeldLuxProject): Vec3 {
  const { min } = project.venue.bounds;
  return { x: min.x + 1.0, y: min.y + 1.0, z: min.z + 1.0 };
}

/**
 * Resolves the authoritative 3D AV Rack coordinate (user-placed `project.rackPosition`
 * or the fallback corner origin derived from venue bounds).
 */
export function resolveRackPosition(project: VeldLuxProject): Vec3 {
  return project.rackPosition ?? defaultRackOrigin(project);
}

function findSpec(specId?: string): EquipmentBase | undefined {
  if (!specId) return undefined;
  return (
    MEDIA_SERVER_CATALOG[specId] ??
    DISPLAY_CONTROLLER_CATALOG[specId] ??
    AVOIP_CATALOG[specId] ??
    SWITCH_CATALOG[specId] ??
    CONTROL_DEVICE_CATALOG[specId] ??
    CABLE_CATALOG[specId] ??
    POWER_CATALOG[specId] ??
    SIGNAL_PROCESSOR_CATALOG[specId] ??
    SENSOR_CATALOG[specId]
  );
}

function supportsConnector(spec: ProjectorSpec | EquipmentBase | undefined, connectorToken: string, direction?: 'in' | 'out'): boolean {
  if (!spec?.ports?.length) return false;
  const tok = connectorToken.toLowerCase();
  return spec.ports.some((p) => {
    const dirOk = !direction || p.direction === direction || p.direction === 'bidir';
    const c = p.connector.toLowerCase();
    const m = (p.max ?? '').toLowerCase();
    return dirOk && (c.includes(tok) || m.includes(tok));
  });
}

/**
 * Deterministically synthesizes an AV signal chain (`AvRigState`) for any
 * VeldLuxProject under the chosen infrastructure and power-control method.
 */
export function synthesizeAvRigForProject(
  project: VeldLuxProject,
  method: InfrastructureMethod,
  options: {
    powerControl?: PowerControlMethod;
    standbyCommunicationOn?: boolean;
    rackPosition?: Vec3;
    preferCopperDirect?: boolean;
    sdvoeFeedCount?: number;
    /** Opt-in: route projector video runs over datasheet-verified cables chosen by `planVideoCableRun`. */
    preferVerifiedCables?: boolean;
  } = {},
): AvRigState {
  const powerControl = options.powerControl ?? 'pjlink';
  const standbyCommunicationOn = options.standbyCommunicationOn ?? powerControl === 'pjlink';
  const rack = options.rackPosition ?? resolveRackPosition(project);
  const nodes: AvRigNode[] = [];
  const links: AvRigLink[] = [];

  const heads = project.projectors;
  const sensors = project.sensors ?? [];

  for (const h of heads) {
    const resolved = resolveProjectorSpec(h.specId);
    nodes.push({
      id: `node-proj-${h.id}`,
      label: h.name,
      category: 'projector-endpoint',
      specId: h.specId,
      refEntityId: h.id,
      pjlinkEnabled: Boolean(resolved.resolved && resolved.spec.control?.pjlink),
    });
  }
  for (const s of sensors) {
    nodes.push({
      id: `node-sensor-${s.id}`,
      label: s.name,
      category: 'sensor-endpoint',
      specId: s.specId,
      refEntityId: s.id,
    });
  }

  const switchSpecId = method === 'avoip-sdvoe' ? 'netgear-m4350-24x8f8v' : 'netgear-m4350-24g4xf';
  const switchSpec = SWITCH_CATALOG[switchSpecId]!;
  const rawSwitchPorts =
    method === 'avoip-sdvoe'
      ? switchSpec.portCount10G
      : switchSpec.portCount1G + switchSpec.portCount10G;
  const trunkReserve = 2;
  const usablePortsPerSwitch = Math.max(1, rawSwitchPorts - trunkReserve);

  let switchCounter = 0;
  let switchPortCursor = 0;
  const switchIds: string[] = [];
  const ensureSwitch = (minIndex: number): string => {
    while (switchIds.length <= minIndex) {
      switchCounter += 1;
      const sid = `node-switch-${switchCounter}`;
      switchIds.push(sid);
      nodes.push({
        id: sid,
        label: `Core AV Switch #${switchCounter} (${switchSpec.model.split(' ')[0]})`,
        category: 'switch',
        specId: switchSpecId,
      });
      if (switchIds.length > 1) {
        links.push({
          id: `link-trunk-${switchIds.length}`,
          fromNodeId: switchIds[0]!,
          toNodeId: sid,
          signal: 'sync',
          connectorFrom: 'SFP+',
          connectorTo: 'SFP+',
          cableSpecId: 'cable-fiber-lc-om3-300m',
          lengthM: 2.0,
        });
      }
    }
    return switchIds[minIndex]!;
  };
  const allocSwitchPort = (): string => {
    const idx = Math.floor(switchPortCursor / usablePortsPerSwitch);
    switchPortCursor += 1;
    return ensureSwitch(idx);
  };
  const addVideoRun = (
    idSuffix: string,
    fromNodeId: string,
    toNodeId: string,
    connectorFrom: string,
    connectorTo: string,
    lengthM: number,
  ): void => {
    if (options.preferVerifiedCables && !options.preferCopperDirect) {
      const head = heads.find((h) => `node-proj-${h.id}` === toNodeId);
      const format: VideoFormatSpec | undefined = head
        ? { resX: head.resX, resY: head.resY, refreshHz: 60 }
        : undefined;
      const plan = format ? planVideoCableRun({ lengthM, format }) : undefined;
      if (plan?.status === 'ok' && plan.cableSpecId) {
        links.push({
          id: `link-vid-${idSuffix}`,
          fromNodeId,
          toNodeId,
          signal: 'video',
          connectorFrom,
          connectorTo,
          cableSpecId: plan.cableSpecId,
          lengthM,
          videoFormat: format,
        });
        return;
      }
    }
    if (options.preferCopperDirect || lengthM <= 50) {
      links.push({
        id: `link-vid-${idSuffix}`,
        fromNodeId,
        toNodeId,
        signal: 'video',
        connectorFrom,
        connectorTo,
        cableSpecId:
          options.preferCopperDirect || lengthM <= 10
            ? 'cable-hdmi2-copper-10m'
            : 'cable-hdmi2-aoc-50m',
        lengthM,
      });
      return;
    }

    const txId = `node-opttx-${idSuffix}`;
    const rxId = `node-optrx-${idSuffix}`;
    nodes.push({
      id: txId,
      label: `Optical Video TX #${idSuffix} (Lightware OPTC)`,
      category: 'av-over-ip',
      specId: 'lightware-hdmi20-optc-tx220',
    });
    nodes.push({
      id: rxId,
      label: `Optical Video RX #${idSuffix} (Lightware OPTC)`,
      category: 'av-over-ip',
      specId: 'lightware-hdmi20-optc-rx220',
    });
    links.push({
      id: `link-vid-${idSuffix}-tx`,
      fromNodeId,
      toNodeId: txId,
      signal: 'video',
      connectorFrom,
      connectorTo: 'HDMI',
      cableSpecId: 'cable-hdmi2-copper-10m',
      lengthM: 1.5,
    });
    links.push({
      id: `link-vid-${idSuffix}-fiber`,
      fromNodeId: txId,
      toNodeId: rxId,
      signal: 'video',
      connectorFrom: 'LC-Fiber',
      connectorTo: 'LC-Fiber',
      cableSpecId: 'cable-fiber-lc-om3-300m',
      lengthM,
    });
    links.push({
      id: `link-vid-${idSuffix}-rx`,
      fromNodeId: rxId,
      toNodeId,
      signal: 'video',
      connectorFrom: 'HDMI',
      connectorTo,
      cableSpecId: 'cable-hdmi2-copper-10m',
      lengthM: 1.5,
    });
  };

  if (method === 'direct-hdmi') {
    nodes.push({
      id: 'node-ws-main',
      label: 'Primary Render Workstation (4x DP1.4)',
      category: 'media-server',
      specId: 'workstation-4dp-sync-node',
    });
    heads.forEach((h, idx) => {
      const len = estimateCableLengthM(rack, h.position);
      addVideoRun(
        `${idx + 1}`,
        'node-ws-main',
        `node-proj-${h.id}`,
        'DisplayPort',
        'HDMI',
        len,
      );
    });
  } else if (method === 'mediaserver-gpu') {
    const wsSpec = MEDIA_SERVER_CATALOG['workstation-4dp-sync-node'];
    const ctrlSpec = DISPLAY_CONTROLLER_CATALOG['datapath-fx4-dp'];
    const wsOutputs = Math.max(1, wsSpec?.gpuOutputsMax ?? 4);
    const ctrlOutputs = Math.max(1, ctrlSpec?.outputCount ?? 4);
    const controllerCount = Math.max(1, Math.ceil(Math.max(1, heads.length) / ctrlOutputs));
    const workstationCount = Math.max(1, Math.ceil(controllerCount / wsOutputs));

    for (let w = 0; w < workstationCount; w++) {
      const wsId = `node-ms-${w + 1}`;
      nodes.push({
        id: wsId,
        label: `Media Server #${w + 1} (Resolume / Quadro Sync)`,
        category: 'media-server',
        specId: 'workstation-4dp-sync-node',
      });
      if (w > 0) {
        links.push({
          id: `link-ms-genlock-${w}`,
          fromNodeId: 'node-ms-1',
          toNodeId: wsId,
          signal: 'sync',
          connectorFrom: 'BNC',
          connectorTo: 'BNC',
          cableSpecId: 'cable-bnc-genlock-50m',
          lengthM: 3.0,
        });
      }
      if (workstationCount > 1) {
        links.push({
          id: `link-ms-lan-${w + 1}`,
          fromNodeId: wsId,
          toNodeId: allocSwitchPort(),
          signal: 'control',
          connectorFrom: 'RJ45',
          connectorTo: 'RJ45',
          cableSpecId: 'cable-cat6a-stp-100m',
          lengthM: 2.0,
        });
      }
    }

    for (let c = 0; c < controllerCount; c++) {
      const cid = `node-ctrl-${c + 1}`;
      const wsIdx = Math.floor(c / wsOutputs);
      nodes.push({
        id: cid,
        label: `Display Controller #${c + 1} (Datapath Fx4/DP)`,
        category: 'display-controller',
        specId: 'datapath-fx4-dp',
      });
      links.push({
        id: `link-ms-ctrl-${c + 1}`,
        fromNodeId: `node-ms-${wsIdx + 1}`,
        toNodeId: cid,
        signal: 'video',
        connectorFrom: 'DisplayPort',
        connectorTo: 'DisplayPort',
        cableSpecId: 'cable-dp14-copper-5m',
        lengthM: 2.0,
      });
    }
    heads.forEach((h, idx) => {
      const ctrlIdx = Math.floor(idx / ctrlOutputs);
      const len = estimateCableLengthM(rack, h.position);
      addVideoRun(
        `${idx + 1}`,
        `node-ctrl-${ctrlIdx + 1}`,
        `node-proj-${h.id}`,
        'HDMI',
        'HDMI',
        len,
      );
    });
  } else if (method === 'multi-pc-cluster') {
    const nodeCount = Math.max(1, Math.ceil(Math.max(1, heads.length) / 4));
    for (let n = 0; n < nodeCount; n++) {
      const wsId = `node-cluster-${n + 1}`;
      nodes.push({
        id: wsId,
        label: `Cluster Render Node #${n + 1} (4x DP + Sync)`,
        category: 'media-server',
        specId: 'workstation-4dp-sync-node',
      });
      if (n > 0) {
        links.push({
          id: `link-sync-genlock-${n}`,
          fromNodeId: 'node-cluster-1',
          toNodeId: wsId,
          signal: 'sync',
          connectorFrom: 'BNC',
          connectorTo: 'BNC',
          cableSpecId: 'cable-bnc-genlock-50m',
          lengthM: 3.0,
        });
      }
      links.push({
        id: `link-cluster-lan-${n + 1}`,
        fromNodeId: wsId,
        toNodeId: allocSwitchPort(),
        signal: 'control',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: 2.0,
      });
    }
    heads.forEach((h, idx) => {
      const wsIdx = Math.floor(idx / 4);
      const len = estimateCableLengthM(rack, h.position);
      addVideoRun(
        `${idx + 1}`,
        `node-cluster-${wsIdx + 1}`,
        `node-proj-${h.id}`,
        'DisplayPort',
        'HDMI',
        len,
      );
    });
  } else if (method === 'avoip-sdvoe') {
    const activeGroups = new Set(heads.map((h) => h.groupId || h.id));
    const feedCount = Math.max(1, Math.round(options.sdvoeFeedCount ?? activeGroups.size));
    const wsOutputs = Math.max(1, MEDIA_SERVER_CATALOG['workstation-4dp-sync-node']?.gpuOutputsMax ?? 4);
    const msCount = Math.max(1, Math.ceil(feedCount / wsOutputs));

    for (let w = 0; w < msCount; w++) {
      const msId = `node-ms-sdvoe-${w + 1}`;
      nodes.push({
        id: msId,
        label: `Media Server Host #${w + 1} (SDVoE Feeds)`,
        category: 'media-server',
        specId: 'workstation-4dp-sync-node',
      });
      if (w > 0) {
        links.push({
          id: `link-sdvoe-genlock-${w}`,
          fromNodeId: 'node-ms-sdvoe-1',
          toNodeId: msId,
          signal: 'sync',
          connectorFrom: 'BNC',
          connectorTo: 'BNC',
          cableSpecId: 'cable-bnc-genlock-50m',
          lengthM: 3.0,
        });
      }
    }

    for (let i = 0; i < feedCount; i++) {
      const swId = allocSwitchPort();
      const encId = `node-tx-${i + 1}`;
      const msIdx = Math.floor(i / wsOutputs);
      nodes.push({
        id: encId,
        label: `SDVoE Encoder TX #${i + 1}`,
        category: 'av-over-ip',
        specId: 'zeevee-zyper4k-xs-enc',
      });
      links.push({
        id: `link-src-tx-${i + 1}`,
        fromNodeId: `node-ms-sdvoe-${msIdx + 1}`,
        toNodeId: encId,
        signal: 'video',
        connectorFrom: 'HDMI',
        connectorTo: 'HDMI',
        cableSpecId: 'cable-hdmi2-copper-10m',
        lengthM: 1.5,
      });
      links.push({
        id: `link-tx-sw-${i + 1}`,
        fromNodeId: encId,
        toNodeId: swId,
        signal: 'video',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: 2.0,
      });
    }
    heads.forEach((h, i) => {
      const swId = allocSwitchPort();
      const decId = `node-rx-${h.id}`;
      const len = estimateCableLengthM(rack, h.position);
      const fiberRun = len > 100;
      nodes.push({
        id: decId,
        label: `SDVoE Decoder RX (${h.name})`,
        category: 'av-over-ip',
        specId: 'zeevee-zyper4k-xs-dec',
      });
      links.push({
        id: `link-sw-rx-${i + 1}`,
        fromNodeId: swId,
        toNodeId: decId,
        signal: 'video',
        connectorFrom: fiberRun ? 'SFP+' : 'RJ45',
        connectorTo: fiberRun ? 'SFP+' : 'RJ45',
        cableSpecId: fiberRun ? 'cable-fiber-lc-om3-300m' : 'cable-cat6a-stp-100m',
        lengthM: len,
      });
      links.push({
        id: `link-rx-proj-${i + 1}`,
        fromNodeId: decId,
        toNodeId: `node-proj-${h.id}`,
        signal: 'video',
        connectorFrom: 'HDMI',
        connectorTo: 'HDMI',
        cableSpecId: 'cable-hdmi2-copper-10m',
        lengthM: 1.5,
      });
    });
  } else if (method === 'distributed-player') {
    heads.forEach((h, i) => {
      const pid = `node-player-${h.id}`;
      const len = estimateCableLengthM(rack, h.position);
      nodes.push({
        id: pid,
        label: `Sync Player (${h.name})`,
        category: 'display-controller',
        specId: 'brightsign-xt1145',
      });
      links.push({
        id: `link-player-proj-${i + 1}`,
        fromNodeId: pid,
        toNodeId: `node-proj-${h.id}`,
        signal: 'video',
        connectorFrom: 'HDMI',
        connectorTo: 'HDMI',
        cableSpecId: 'cable-hdmi2-copper-10m',
        lengthM: 1.5,
      });
      links.push({
        id: `link-player-ptp-${i + 1}`,
        fromNodeId: allocSwitchPort(),
        toNodeId: pid,
        signal: 'sync',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: len,
      });
    });
  } else {
    // 'lan-streaming'
    const hostSw = allocSwitchPort();
    nodes.push({
      id: 'node-stream-host',
      label: 'LAN Stream / Control Workstation',
      category: 'media-server',
      specId: 'workstation-4dp-sync-node',
    });
    links.push({
      id: 'link-host-sw',
      fromNodeId: 'node-stream-host',
      toNodeId: hostSw,
      signal: 'video',
      connectorFrom: 'RJ45',
      connectorTo: 'SFP+',
      cableSpecId: 'cable-cat6a-stp-100m',
      lengthM: 2.0,
    });
    heads.forEach((h, i) => {
      const len = estimateCableLengthM(rack, h.position);
      links.push({
        id: `link-lan-proj-${i + 1}`,
        fromNodeId: allocSwitchPort(),
        toNodeId: `node-proj-${h.id}`,
        signal: 'video',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: len,
      });
    });
  }

  // Parallel control & power management plane
  if (powerControl === 'rs232' && heads.length > 0) {
    const gwSpecId = heads.length === 1 ? 'global-cache-ip2sl' : 'moxa-nport-5610-16';
    const gwSpec = CONTROL_DEVICE_CATALOG[gwSpecId]!;
    const portsPerGw = Math.max(1, gwSpec.serialPortCount);
    const gwCount = Math.max(1, Math.ceil(heads.length / portsPerGw));
    for (let g = 0; g < gwCount; g++) {
      const gwId = `node-serial-gw-${g + 1}`;
      nodes.push({
        id: gwId,
        label: `RS-232 Serial Gateway #${g + 1} (${gwSpec.brand} ${gwSpec.model.split(' ')[0]})`,
        category: 'control-device',
        specId: gwSpecId,
      });
      links.push({
        id: `link-serial-gw-uplink-${g + 1}`,
        fromNodeId: gwId,
        toNodeId: allocSwitchPort(),
        signal: 'control',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: 1.5,
      });
    }
    heads.forEach((h, i) => {
      const gwIdx = Math.floor(i / portsPerGw);
      const len = estimateCableLengthM(rack, h.position);
      links.push({
        id: `link-ctrl-${i + 1}`,
        fromNodeId: `node-serial-gw-${gwIdx + 1}`,
        toNodeId: `node-proj-${h.id}`,
        signal: 'control',
        connectorFrom: 'RS-232C',
        connectorTo: 'RS-232C',
        cableSpecId: 'cable-rs232-db9-15m',
        lengthM: len,
      });
    });
  } else if (powerControl !== 'manual' && heads.length > 0) {
    heads.forEach((h, i) => {
      const len = estimateCableLengthM(rack, h.position);
      links.push({
        id: `link-ctrl-${i + 1}`,
        fromNodeId: allocSwitchPort(),
        toNodeId: `node-proj-${h.id}`,
        signal: 'control',
        connectorFrom: 'RJ45',
        connectorTo: 'RJ45',
        cableSpecId: 'cable-cat6a-stp-100m',
        lengthM: len,
      });
    });
  }

  // Sensor data links (USB 3.2 passive/active or PoE+ CAT6A for Femto Mega)
  sensors.forEach((s, i) => {
    const spec = SENSOR_CATALOG[s.specId];
    const len = s.cableLengthM ?? estimateCableLengthM(rack, s.position);
    const isPoe = spec?.interfaceType.toLowerCase().includes('poe');
    const swOrHost = isPoe ? ensureSwitch(0) : nodes.find((n) => n.category === 'media-server')?.id ?? ensureSwitch(0);
    links.push({
      id: `link-sensor-${i + 1}`,
      fromNodeId: `node-sensor-${s.id}`,
      toNodeId: swOrHost,
      signal: 'sync',
      connectorFrom: isPoe ? 'RJ45' : 'USB-C',
      connectorTo: isPoe ? 'RJ45' : 'USB-A',
      cableSpecId: isPoe ? 'cable-cat6a-stp-100m' : len > 2 ? 'cable-usb3-active-15m' : undefined,
      lengthM: len,
    });
  });

  return {
    method,
    powerControl,
    standbyCommunicationOn,
    nodes,
    links,
  };
}

/**
 * Audits an AV signal chain (either `project.avRig`, `overrideRig`, or synthesized default)
 * for passive cable limits, connector adapters, output port bottlenecks, 10GbE bandwidth,
 * 220V/16A MCB electrical circuit loads, blend-group homogeneity, and PJLink/LAN gaps.
 */
export function auditSignalChain(
  project: VeldLuxProject,
  overrideRig?: AvRigState,
): SignalChainAuditReport {
  const rig = overrideRig ?? project.avRig ?? synthesizeAvRigForProject(project, 'mediaserver-gpu');
  const findings: SignalChainAuditFinding[] = [];
  const defaultMcb = POWER_CATALOG['power-id-220v-16a-mcb']!;
  const voltageV = Math.max(100, project.electricalConfig?.voltageV ?? defaultMcb.voltageV ?? 220);
  const breakerAmps = Math.max(1, project.electricalConfig?.breakerAmps ?? defaultMcb.breakerAmps ?? 16);
  const continuousFactor = Math.max(0.5, Math.min(1.0, project.electricalConfig?.continuousFactor ?? 0.8));
  const supplyPhase = project.electricalConfig?.phase ?? '1P';
  const breakerNominalW = Math.round(voltageV * breakerAmps);
  const breakerSafeW = Math.round(breakerNominalW * continuousFactor);

  // Per-device AC mains loads for First-Fit Decreasing (FFD) circuit bin-packing
  const acDevices: Array<{ id: string; label: string; watts: number; inrushFactor?: number }> = [];
  for (const h of project.projectors) {
    const spec = resolveProjectorSpec(h.specId).spec;
    const stack = Math.max(1, h.stackCount ?? 1);
    const unitW = spec.powerWattsMax ?? spec.powerWatts;
    if (unitW > 0) {
      acDevices.push({
        id: h.id,
        label: stack > 1 ? `${h.name} (x${stack})` : h.name,
        watts: Math.round(unitW * stack),
        inrushFactor: spec.inrushFactor,
      });
    }
  }
  for (const fx of project.fixtures) {
    const lightSpec = fx.specId ? LIGHTING_CATALOG[fx.specId] : undefined;
    const atmoSpec = fx.specId ? ATMOSPHERE_CATALOG[fx.specId] : undefined;
    const audioSpec = fx.specId ? AUDIO_CATALOG[fx.specId] : undefined;
    const w = lightSpec
      ? lightSpec.powerWattsMax.value
      : atmoSpec
        ? atmoSpec.powerWattsMax.value
        : audioSpec
          ? resolveEquipmentMainsDrawW(audioSpec)
          : fx.powerWatts > 0
            ? fx.powerWatts
            : null;
    if (typeof w === 'number' && w > 0) {
      acDevices.push({ id: fx.id, label: fx.name, watts: Math.round(w) });
    }
  }
  // LED walls: each planned power chain is one load (a chain is sized to fit one MCB circuit).
  const ledPlans = planProjectLedWalls(project);
  for (const plan of ledPlans) {
    const wall = (project.ledWalls ?? []).find((w) => w.id === plan.wallId);
    if (plan.powerPlan) {
      for (const chain of plan.powerPlan.chains) {
        if (chain.loadWMax > 0) {
          acDevices.push({ id: `${plan.wallId}-p${chain.index + 1}`, label: `${plan.wallName} power chain ${chain.index + 1}`, watts: Math.round(chain.loadWMax) });
        }
      }
    } else if (wall) {
      const wallW = evaluateLedWallGroup(wall).powerWattsMax.value;
      if (typeof wallW === 'number' && wallW > 0) acDevices.push({ id: wall.id, label: wall.name, watts: Math.round(wallW) });
    }
    if (plan.inputCable.status === 'extender-required') {
      findings.push({
        id: `led-input-cable-${plan.wallId}`,
        severity: 'error',
        category: 'cable-length',
        message: `LED wall "${plan.wallName}" source → processor ${plan.inputCable.connector} run ≈ ${plan.inputCable.lengthM} m: ${plan.inputCable.message}`,
        affectedIds: [plan.wallId],
      });
    }
  }
  for (const n of rig.nodes) {
    if (n.category === 'projector-endpoint' || n.category === 'sensor-endpoint' || n.category === 'audio-endpoint') {
      continue;
    }
    const w = resolveEquipmentMainsDrawW(findSpec(n.specId));
    if (typeof w === 'number' && w > 0) {
      acDevices.push({ id: n.id, label: n.label, watts: Math.round(w) });
    }
  }

  acDevices.sort((a, b) => b.watts - a.watts || a.label.localeCompare(b.label));
  const packedBins: Array<{ loadW: number; deviceLabels: string[] }> = [];
  for (const dev of acDevices) {
    if (dev.watts > breakerSafeW) {
      findings.push({
        id: `circuit-single-device-overload-${dev.id}`,
        severity: 'error',
        category: 'power-circuit',
        message: `Device "${dev.label}" draws ${dev.watts} W, exceeding single ${voltageV}V/${breakerAmps}A breaker safe ceiling (${breakerSafeW} W).`,
        recommendation: 'Move this high-draw unit to a dedicated higher-ampere (e.g. 32 A) or 3-phase power feed.',
        affectedIds: [dev.id],
      });
      packedBins.push({ loadW: dev.watts, deviceLabels: [dev.label] });
      continue;
    }
    const targetBin = packedBins.find((bin) => bin.loadW + dev.watts <= breakerSafeW);
    if (targetBin) {
      targetBin.loadW += dev.watts;
      targetBin.deviceLabels.push(dev.label);
    } else {
      packedBins.push({ loadW: dev.watts, deviceLabels: [dev.label] });
    }
  }

  const phases: Array<'L1' | 'L2' | 'L3'> = ['L1', 'L2', 'L3'];
  const circuits: ElectricalCircuitAllocation[] = packedBins.map((bin, idx) => ({
    circuitId: `circuit-${idx + 1}`,
    ...(supplyPhase === '3P' ? { phase: phases[idx % 3] } : {}),
    loadW: bin.loadW,
    safeCeilingW: breakerSafeW,
    marginW: breakerSafeW - bin.loadW,
    deviceLabels: bin.deviceLabels,
  }));

  const totalPowerWatts = acDevices.reduce((sum, d) => sum + d.watts, 0);
  const circuits220v16a = Math.max(1, circuits.length);

  if (acDevices.some((d) => (d.inrushFactor ?? 1) > 1.5)) {
    findings.push({
      id: 'power-inrush-sequencer',
      severity: 'info',
      category: 'power-circuit',
      message: 'High turn-on inrush equipment present — stagger power-up via sequential power distro.',
    });
  }

  if (totalPowerWatts > breakerSafeW) {
    findings.push({
      id: 'power-mcb-circuits',
      severity: 'info',
      category: 'power-circuit',
      message: `Estimated load ${totalPowerWatts} W packed across ${circuits220v16a} dedicated ${voltageV}V/${breakerAmps}A (${supplyPhase}) MCB circuits (safe continuous ceiling ${breakerSafeW} W/circuit).`,
      recommendation: 'Distribute projector and rack loads across sequential power sequencers and independent MCB breakers.',
    });
  }

  // Format inference: explicit link.videoFormat, else first downstream projector endpoint @60 Hz
  const nodeById = new Map(rig.nodes.map((n) => [n.id, n]));
  const headById = new Map(project.projectors.map((h) => [h.id, h]));
  const videoOut = new Map<string, AvRigLink[]>();
  for (const l of rig.links) {
    if (l.signal !== 'video') continue;
    const arr = videoOut.get(l.fromNodeId) ?? [];
    arr.push(l);
    videoOut.set(l.fromNodeId, arr);
  }
  const linkById = new Map(rig.links.map((l) => [l.id, l]));
  const inferLinkVideoFormat = (linkId: string): { format: VideoFormatSpec; source: string } | undefined => {
    const start = linkById.get(linkId);
    if (!start) return undefined;
    if (start.videoFormat) return { format: start.videoFormat, source: 'explicit link format' };
    const seen = new Set<string>();
    const queue: AvRigLink[] = [start];
    while (queue.length > 0) {
      const l = queue.shift()!;
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      if (l.videoFormat) return { format: l.videoFormat, source: `format of downstream link ${l.id}` };
      const dest = nodeById.get(l.toNodeId);
      if (dest?.category === 'projector-endpoint') {
        const head = dest.refEntityId ? headById.get(dest.refEntityId) : undefined;
        if (head) {
          return {
            format: { resX: head.resX, resY: head.resY, refreshHz: 60 },
            source: `derived from projector "${head.name}" native ${head.resX}×${head.resY}, 60 Hz assumed`,
          };
        }
      }
      for (const next of videoOut.get(l.toNodeId) ?? []) queue.push(next);
    }
    return undefined;
  };

  // Cable length limit & connector adapter checks
  for (const link of rig.links) {
    if (link.cableSpecId) {
      const cable = CABLE_CATALOG[link.cableSpecId] as CableSpec | undefined;
      const limit = cable?.maxLengthM.value ?? null;
      if (limit !== null && link.lengthM > limit) {
        findings.push({
          id: `cable-len-${link.id}`,
          severity: 'error',
          category: 'cable-length',
          message: `Link ${link.id} (${cable?.model ?? link.cableSpecId}) runs ${link.lengthM.toFixed(1)} m > max rated ${limit} m.`,
          recommendation: cable?.signal === 'video'
            ? 'Replace passive copper with HDMI 2.0/2.1 AOC fiber, HDBaseT, or OM3 fiber SDVoE.'
            : 'Shorten run or switch to active optical / fiber extension.',
          affectedIds: [link.id],
        });
      }
      const usesBareFiber =
        Boolean(cable?.connectorA.toLowerCase().includes('sfp')) ||
        Boolean(cable?.connectorA.toLowerCase().includes('lc')) ||
        link.cableSpecId.includes('fiber');
      const isCopperVideoConnector = (conn: string) =>
        /hdmi|displayport|\bdp\b|sdi|dvi|vga/i.test(conn);
      if (
        link.signal === 'video' &&
        usesBareFiber &&
        (isCopperVideoConnector(link.connectorFrom) || isCopperVideoConnector(link.connectorTo))
      ) {
        findings.push({
          id: `bare-fiber-video-mismatch-${link.id}`,
          severity: 'error',
          category: 'connector',
          message: `Link ${link.id} attempts to connect ${link.connectorFrom} -> ${link.connectorTo} directly over bare optical fiber (${cable?.model ?? link.cableSpecId}).`,
          recommendation: 'Insert a matched optical video TX/RX extender pair (e.g., Lightware HDMI20-OPTC-TX220 / RX220).',
          affectedIds: [link.id],
        });
      }
      if (link.signal === 'video' && cable?.reachRules?.length) {
        const fmt = inferLinkVideoFormat(link.id);
        if (fmt) {
          const reach = resolveCableReach(cable, fmt.format);
          const fmtText = `${formatLabel(fmt.format)}${reach.assumedChroma ? ` (assumed ${reach.assumedChroma.split('').join(':')})` : ''}`;
          if (!reach.covered) {
            findings.push({
              id: `cable-format-${link.id}`,
              severity: 'error',
              category: 'cable-length',
              message: `Link ${link.id} (${cable.brand} ${cable.model}) is not rated for ${fmtText} at any length (${fmt.source}).`,
              recommendation: 'Use a higher-bandwidth cable class, reduce format (chroma/refresh), or insert an HDBaseT/fiber extender.',
              affectedIds: [link.id],
            });
          } else if (reach.maxLengthM !== null && link.lengthM > reach.maxLengthM) {
            const alt = planVideoCableRun({ lengthM: link.lengthM, format: fmt.format, cableClass: cable.cableClass });
            findings.push({
              id: `cable-format-${link.id}`,
              severity: 'error',
              category: 'cable-length',
              message: `Link ${link.id} (${cable.brand} ${cable.model}) runs ${link.lengthM.toFixed(1)} m but is rated ${reach.maxLengthM} m for ${fmtText} [${reach.ruleLabel ?? 'tier'}, ${reach.provenance}] (${fmt.source}).`,
              recommendation: alt.message,
              affectedIds: [link.id],
            });
          }
        }
      }
    }
    if (link.signal === 'video') {
      const endpoints: Array<{ nodeId: string; connector: string }> = [
        { nodeId: link.fromNodeId, connector: link.connectorFrom },
        { nodeId: link.toNodeId, connector: link.connectorTo },
      ];
      for (const ep of endpoints) {
        const node = nodeById.get(ep.nodeId);
        const sp = node?.specId ? SIGNAL_PROCESSOR_CATALOG[node.specId] : undefined;
        if (!sp?.reachRules?.length) continue;
        const fmt = inferLinkVideoFormat(link.id);
        if (!fmt) continue;
        const reach = resolveCableReach(sp, fmt.format, { connector: ep.connector });
        if (reach.provenance === 'none') continue;
        if (!reach.covered || (reach.maxLengthM !== null && link.lengthM > reach.maxLengthM)) {
          findings.push({
            id: `device-reach-${link.id}-${ep.nodeId}`,
            severity: 'error',
            category: 'cable-length',
            message: reach.covered
              ? `Link ${link.id} ${ep.connector} run ${link.lengthM.toFixed(1)} m exceeds ${sp.brand} ${sp.model} rated ${reach.maxLengthM} m for ${formatLabel(fmt.format)} [${reach.ruleLabel}].`
              : `${sp.brand} ${sp.model} ${ep.connector} port is not rated for ${formatLabel(fmt.format)} (link ${link.id}).`,
            recommendation: 'Move the extender closer to the source/sink, shorten the run, or use fiber.',
            affectedIds: [link.id, ep.nodeId],
          });
        }
      }
    }
    if (
      link.connectorFrom !== link.connectorTo &&
      link.connectorFrom !== 'USB-C' &&
      link.connectorTo !== 'USB-A'
    ) {
      findings.push({
        id: `conn-${link.id}`,
        severity: 'info',
        category: 'connector',
        message: `Link ${link.id} bridges ${link.connectorFrom} -> ${link.connectorTo}; include active adapter/dongle in BOM.`,
        affectedIds: [link.id],
      });
    }
  }

  // Per-node video port capacity graph check across ALL distribution topologies
  const outVideoCountByNode = new Map<string, number>();
  const inVideoCountByNode = new Map<string, number>();
  for (const link of rig.links) {
    if (link.signal !== 'video') continue;
    outVideoCountByNode.set(link.fromNodeId, (outVideoCountByNode.get(link.fromNodeId) ?? 0) + 1);
    inVideoCountByNode.set(link.toNodeId, (inVideoCountByNode.get(link.toNodeId) ?? 0) + 1);
  }

  for (const node of rig.nodes) {
    if (
      node.category !== 'media-server' &&
      node.category !== 'display-controller' &&
      node.category !== 'av-over-ip' &&
      node.category !== 'signal-processor'
    ) {
      continue;
    }
    const ms = node.specId ? MEDIA_SERVER_CATALOG[node.specId] : undefined;
    const dc = node.specId ? DISPLAY_CONTROLLER_CATALOG[node.specId] : undefined;
    const avoip = node.specId ? AVOIP_CATALOG[node.specId] : undefined;
    const sp = node.specId ? SIGNAL_PROCESSOR_CATALOG[node.specId] : undefined;
    const maxOut = sp
      ? sp.outputCount
      : dc
        ? dc.outputCount
        : ms?.gpuOutputsMax != null
          ? ms.gpuOutputsMax
          : avoip
            ? 1
            : null;
    const maxIn = sp ? sp.inputCount : dc ? 1 : avoip ? 1 : null;
    const usedOut = outVideoCountByNode.get(node.id) ?? 0;
    const usedIn = inVideoCountByNode.get(node.id) ?? 0;

    if (maxOut !== null && usedOut > maxOut) {
      findings.push({
        id: `out-cap-${node.id}`,
        severity: 'error',
        category: 'output-capacity',
        message: `Node "${node.label}" drives ${usedOut} outgoing video link(s), exceeding its ${maxOut} output port(s) (out-cap-exceeded).`,
        recommendation: 'Add additional render workstations or display splitters so each node stays within its output limit.',
        affectedIds: [node.id],
      });
    }
    if (maxIn !== null && usedIn > maxIn) {
      findings.push({
        id: `in-cap-${node.id}`,
        severity: 'error',
        category: 'output-capacity',
        message: `Node "${node.label}" receives ${usedIn} incoming video feed(s), exceeding its ${maxIn} input port(s) (out-cap-exceeded).`,
        affectedIds: [node.id],
      });
    }
  }

  // Switch port, IGMP snooping & catalog-derived per-link bandwidth check
  const switches = rig.nodes.filter((n) => n.category === 'switch');
  let switchPortsAvailable = 0;
  let total10gPorts = 0;
  let totalFabricGbps = 0;
  for (const sw of switches) {
    const sp = sw.specId ? SWITCH_CATALOG[sw.specId] : undefined;
    if (sp) {
      switchPortsAvailable += sp.portCount1G + sp.portCount10G;
      total10gPorts += sp.portCount10G;
      totalFabricGbps += sp.totalSwitchingGbps.value ?? 0;
    }
  }
  const switchIds = new Set(switches.map((s) => s.id));
  const switchLinks = rig.links.filter((l) => switchIds.has(l.fromNodeId) || switchIds.has(l.toNodeId));
  const sdvoeNodes = rig.nodes.filter(
    (n) => n.category === 'av-over-ip' && n.specId && AVOIP_CATALOG[n.specId]?.protocol === 'SDVoE',
  ).length;
  const igmpSnoopingRequired = rig.method === 'avoip-sdvoe';

  const linkBandwidthsGbps: LinkBandwidthEstimate[] = [];
  for (const link of rig.links) {
    if (link.signal !== 'video') continue;
    const touchesSwitch = switchIds.has(link.fromNodeId) || switchIds.has(link.toNodeId);
    if (!touchesSwitch) {
      linkBandwidthsGbps.push({
        linkId: link.id,
        gbps: 0,
        source: 'point-to-point video run (no Ethernet switch traffic)',
      });
      continue;
    }
    const peer = switchIds.has(link.fromNodeId)
      ? nodeById.get(link.toNodeId)
      : nodeById.get(link.fromNodeId);
    const avSpec = peer?.specId ? AVOIP_CATALOG[peer.specId] : undefined;
    if (avSpec?.bandwidthGbps?.value != null) {
      linkBandwidthsGbps.push({
        linkId: link.id,
        gbps: avSpec.bandwidthGbps.value,
        source: avSpec.bandwidthGbps.sourceRef ?? avSpec.id,
      });
    } else if (rig.method === 'lan-streaming') {
      linkBandwidthsGbps.push({
        linkId: link.id,
        gbps: 0.5,
        source: 'NDI/compressed LAN stream planning estimate (~500 Mbps)',
      });
    } else {
      linkBandwidthsGbps.push({
        linkId: link.id,
        gbps: null,
        source: 'unknown switch video stream rate',
      });
    }
  }
  const estimatedBandwidthGbps =
    Math.round(linkBandwidthsGbps.reduce((s, item) => s + (item.gbps ?? 0), 0) * 10) / 10;

  if (igmpSnoopingRequired && switches.length > 0) {
    for (const sw of switches) {
      const sp = sw.specId ? SWITCH_CATALOG[sw.specId] : undefined;
      if (!sp || !sp.igmpSnooping) {
        findings.push({
          id: `igmp-snooping-required-${sw.id}`,
          severity: 'error',
          category: 'network-switch',
          message: `SDVoE multicast requires managed switch with IGMPv2/v3 snooping & fast-leave; "${sw.label}" (${sw.specId ?? 'unknown'}) lacks verified igmpSnooping.`,
          recommendation: 'Provision NETGEAR M4350/M4300 AV Line switches with pre-configured SDVoE IGMP Plus profiles.',
          affectedIds: [sw.id],
        });
      }
    }
    if (totalFabricGbps > 0 && estimatedBandwidthGbps > totalFabricGbps) {
      findings.push({
        id: 'switch-fabric-overload',
        severity: 'error',
        category: 'network-switch',
        message: `Aggregate video switch throughput (${estimatedBandwidthGbps} Gbps) exceeds switch fabric capacity (${totalFabricGbps} Gbps).`,
        recommendation: 'Add 10G leaf/core switches with multi-10G/25G uplink trunks.',
      });
    }
  }

  if (switches.length > 0 && switchLinks.length > switchPortsAvailable) {
    findings.push({
      id: 'switch-ports-exhausted',
      severity: 'error',
      category: 'network-switch',
      message: `${switchLinks.length} switch patch links exceed ${switchPortsAvailable} total ports across ${switches.length} switch(es).`,
      recommendation: 'Add another Netgear M4350-24G4XF switch and fiber 10G trunk.',
    });
  }
  if (rig.method === 'avoip-sdvoe' && project.projectors.length > 0 && sdvoeNodes > total10gPorts) {
    findings.push({
      id: 'sdvoe-10g-bottleneck',
      severity: 'error',
      category: 'network-switch',
      message: `SDVoE rig uses ${sdvoeNodes} 10GbE TX/RX endpoints while provisioned switch(es) expose only ${total10gPorts} native 10G ports.`,
      recommendation: 'Provision all-10G SDVoE switches (e.g., NETGEAR M4350-24X8F8V or M4300-24X24F) with IGMP snooping.',
    });
  }

  // LAN / PJLink control validation per projector
  for (const h of project.projectors) {
    const spec = resolveProjectorSpec(h.specId).spec;
    const hasLan = spec.control?.lan ?? supportsConnector(spec, 'rj45');
    const hasRs232 = spec.control?.rs232 ?? supportsConnector(spec, 'rs-232');
    if ((rig.powerControl === 'pjlink' || rig.powerControl === 'companion') && !hasLan) {
      findings.push({
        id: `ctrl-no-lan-${h.id}`,
        severity: 'warning',
        category: 'power-control',
        message: `Projector "${h.name}" (${spec.brand} ${spec.model}) lacks RJ45 LAN/PJLink; switch control to RS-232 or manual relay.`,
        affectedIds: [h.id],
      });
    } else if (rig.powerControl === 'rs232' && !hasRs232) {
      findings.push({
        id: `ctrl-no-rs232-${h.id}`,
        severity: 'warning',
        category: 'power-control',
        message: `Projector "${h.name}" lacks RS-232 serial port.`,
        affectedIds: [h.id],
      });
    }
  }
  if (rig.powerControl === 'pjlink' && !rig.standbyCommunicationOn && project.projectors.length > 0) {
    findings.push({
      id: 'pjlink-standby-off',
      severity: 'warning',
      category: 'power-control',
      message: 'PJLink enabled but standbyCommunicationOn is false — remote wake-on-LAN / Power On commands will fail while in standby.',
      recommendation: 'Enable Standby Mode -> Communication On in projector OSD network settings.',
    });
  }

  // RS-232 serial controller & port capacity validation
  const serialOutByNode = new Map<string, number>();
  for (const link of rig.links) {
    if (link.signal !== 'control') continue;
    const isSerial =
      link.connectorFrom.toLowerCase().includes('rs-232') ||
      link.connectorTo.toLowerCase().includes('rs-232') ||
      link.cableSpecId === 'cable-rs232-db9-15m';
    if (!isSerial) continue;
    const src = nodeById.get(link.fromNodeId);
    if (!src || src.category !== 'control-device') {
      findings.push({
        id: `rs232-no-controller-${link.id}`,
        severity: 'error',
        category: 'power-control',
        message: `RS-232 control link ${link.id} originates from "${src?.label ?? link.fromNodeId}" (${src?.category ?? 'unknown'}) instead of a dedicated serial controller/gateway.`,
        recommendation: 'Route RS-232 serial lines through an Ethernet-to-RS-232 gateway (e.g., Moxa NPort 5610-16 or Global Cache iTach IP2SL).',
        affectedIds: [link.id],
      });
    } else {
      serialOutByNode.set(src.id, (serialOutByNode.get(src.id) ?? 0) + 1);
    }
  }
  for (const [gwId, usedSerial] of serialOutByNode) {
    const gw = nodeById.get(gwId);
    const gwSpec = gw?.specId ? CONTROL_DEVICE_CATALOG[gw.specId] : undefined;
    if (gwSpec && usedSerial > gwSpec.serialPortCount) {
      findings.push({
        id: `rs232-port-cap-${gwId}`,
        severity: 'error',
        category: 'power-control',
        message: `Serial gateway "${gw?.label ?? gwId}" drives ${usedSerial} RS-232 ports, exceeding its ${gwSpec.serialPortCount}-port limit.`,
        affectedIds: [gwId],
      });
    }
  }

  // Blend group homogeneity (displayTech enum + resolveProjectorSpec + large lumens delta)
  for (const g of project.groups) {
    const members = project.projectors.filter((p) => p.groupId === g.id);
    if (members.length < 2) continue;
    const techs = new Set<string>();
    const lumensList: number[] = [];
    for (const m of members) {
      const resolved = resolveProjectorSpec(m.specId);
      if (!resolved.resolved) {
        findings.push({
          id: `blend-unresolved-spec-${m.id}`,
          severity: 'warning',
          category: 'blend-consistency',
          message: `Blend member "${m.name}" references unresolved spec "${m.specId}"; verify panel technology, latency & lumens before blending.`,
          affectedIds: [m.id],
        });
      } else {
        const sp = resolved.spec;
        if (sp.displayTech) {
          techs.add(sp.displayTech);
        } else if (sp.technology) {
          techs.add(sp.technology.toLowerCase().includes('3lcd') ? '3LCD' : 'other');
        }
      }
      lumensList.push(m.lumens);
    }
    if (techs.size > 1) {
      findings.push({
        id: `blend-tech-mix-${g.id}`,
        severity: 'warning',
        category: 'blend-consistency',
        message: `Blend group "${g.name}" mixes display architectures (${[...techs].join(' vs ')}) — black floor, color gamut, and latency will mismatch across overlap.`,
        affectedIds: members.map((m) => m.id),
      });
    }
    const minL = Math.min(...lumensList);
    const maxL = Math.max(...lumensList);
    if (minL > 0 && (maxL - minL) / maxL > 0.2) {
      findings.push({
        id: `blend-lumens-delta-${g.id}`,
        severity: 'warning',
        category: 'blend-consistency',
        message: `Blend group "${g.name}" has >20% lumens variance (${minL}–${maxL} lm) — brightness calibration required.`,
        affectedIds: members.map((m) => m.id),
      });
    }
  }

  // Sensor cable length check
  for (const s of project.sensors ?? []) {
    const spec = SENSOR_CATALOG[s.specId];
    const limit = spec?.cableLimitM.value ?? null;
    if (spec && limit !== null && typeof s.cableLengthM === 'number' && s.cableLengthM > limit) {
      findings.push({
        id: `sensor-cable-${s.id}`,
        severity: 'warning',
        category: 'sensor-link',
        message: `Sensor "${s.name}" (${spec.brand} ${spec.model}) cable run ${s.cableLengthM.toFixed(1)} m exceeds passive limit ${limit} m — use active optical USB or PoE+ model.`,
        affectedIds: [s.id],
      });
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  const rackPosUsed = resolveRackPosition(project);
  const cableAssumptions =
    `Estimated cable lengths assume orthogonal truss/wall Manhattan path (|dx|+|dy|+|dz|) from rack origin ` +
    `(${rackPosUsed.x.toFixed(1)}, ${rackPosUsed.y.toFixed(1)}, ${rackPosUsed.z.toFixed(1)}) m, ` +
    `multiplied by 1.2 routing slack factor plus 1.5 m rack/rigging service loop.`;

  return {
    method: rig.method,
    powerControl: rig.powerControl,
    valid: errorCount === 0,
    errorCount,
    warningCount,
    circuits,
    linkBandwidthsGbps,
    igmpSnoopingRequired,
    cableAssumptions,
    findings,
    summary: {
      projectorCount: project.projectors.length,
      sensorCount: project.sensors?.length ?? 0,
      nodeCount: rig.nodes.length,
      videoLinkCount: rig.links.filter((l) => l.signal === 'video').length,
      controlLinkCount: rig.links.filter((l) => l.signal === 'control').length,
      syncLinkCount: rig.links.filter((l) => l.signal === 'sync').length,
      totalPowerWatts,
      circuits220v16a,
      breakerNominalW,
      breakerContinuousSafeW: breakerSafeW,
      switchPortsUsed: switchLinks.length,
      switchPortsAvailable,
      estimatedBandwidthGbps,
    } as SignalChainAuditReport['summary'],
  };
}

export interface ProjectorCableRunPlan extends VideoCableRunPlan {
  projectorId: string;
  projectorName: string;
  estimatedLengthM: number;
  format: VideoFormatSpec;
}

/**
 * Placement rule: estimates each rack→projector video run (Manhattan routing + slack, same
 * as the synthesizer) and selects a datasheet-verified cable for the projector's native
 * raster at 60 Hz, or flags that an extender is required.
 */
export function planProjectorCableRuns(project: VeldLuxProject, refreshHz = 60): ProjectorCableRunPlan[] {
  const rack = resolveRackPosition(project);
  return project.projectors.map((h) => {
    const estimatedLengthM = estimateCableLengthM(rack, h.position);
    const format: VideoFormatSpec = { resX: h.resX, resY: h.resY, refreshHz };
    return {
      projectorId: h.id,
      projectorName: h.name,
      estimatedLengthM,
      format,
      ...planVideoCableRun({ lengthM: estimatedLengthM, format }),
    };
  });
}

export interface AvRigDiffResult {
  addedNodes: string[];
  removedNodes: string[];
  changedNodes: string[];
  addedLinks: string[];
  removedLinks: string[];
  changedLinks: string[];
  hasChanges: boolean;
}

/**
 * Computes structural differences between a current (potentially user-edited) `AvRigState`
 * and a freshly synthesized baseline rig.
 */
export function diffAvRig(currentRig: AvRigState, synthesizedRig: AvRigState): AvRigDiffResult {
  const curNodes = new Map(currentRig.nodes.map((n) => [n.id, n]));
  const synNodes = new Map(synthesizedRig.nodes.map((n) => [n.id, n]));
  const addedNodes: string[] = [];
  const removedNodes: string[] = [];
  const changedNodes: string[] = [];

  for (const [id, n] of curNodes) {
    const s = synNodes.get(id);
    if (!s) {
      addedNodes.push(id);
    } else if (
      n.specId !== s.specId ||
      n.label !== s.label ||
      n.category !== s.category ||
      n.ipAddress !== s.ipAddress ||
      n.pjlinkEnabled !== s.pjlinkEnabled
    ) {
      changedNodes.push(id);
    }
  }
  for (const id of synNodes.keys()) {
    if (!curNodes.has(id)) removedNodes.push(id);
  }

  const curLinks = new Map(currentRig.links.map((l) => [l.id, l]));
  const synLinks = new Map(synthesizedRig.links.map((l) => [l.id, l]));
  const addedLinks: string[] = [];
  const removedLinks: string[] = [];
  const changedLinks: string[] = [];

  for (const [id, l] of curLinks) {
    const s = synLinks.get(id);
    if (!s) {
      addedLinks.push(id);
    } else if (
      l.fromNodeId !== s.fromNodeId ||
      l.toNodeId !== s.toNodeId ||
      l.signal !== s.signal ||
      l.cableSpecId !== s.cableSpecId ||
      l.connectorFrom !== s.connectorFrom ||
      l.connectorTo !== s.connectorTo ||
      Math.abs(l.lengthM - s.lengthM) > 1e-3
    ) {
      changedLinks.push(id);
    }
  }
  for (const id of synLinks.keys()) {
    if (!curLinks.has(id)) removedLinks.push(id);
  }

  const hasChanges =
    addedNodes.length > 0 ||
    removedNodes.length > 0 ||
    changedNodes.length > 0 ||
    addedLinks.length > 0 ||
    removedLinks.length > 0 ||
    changedLinks.length > 0 ||
    currentRig.method !== synthesizedRig.method ||
    currentRig.powerControl !== synthesizedRig.powerControl;

  return {
    addedNodes,
    removedNodes,
    changedNodes,
    addedLinks,
    removedLinks,
    changedLinks,
    hasChanges,
  };
}
