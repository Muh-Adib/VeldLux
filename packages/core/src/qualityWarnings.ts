import { computeKeystonePixelRetention, resolveProjectorSpec } from './catalog';
import { buildProjectInventory, type EquipmentInventory } from './equipment';
import { auditSignalChain, type SignalChainAuditReport } from './signalChain';
import { auditProductionRig, type ProductionRigReport } from './productionRig';
import { planProjectLedWalls } from './ledWall';
import type { VeldLuxProject } from './types';

export type ProjectQualityWarningCategory =
  | 'unresolved-spec'
  | 'pixel-retention'
  | 'blend-tech-mix'
  | 'single-source'
  | 'stale-quote'
  | 'cable-over-spec'
  | 'dmx'
  | 'power'
  | 'led-wall';

export interface ProjectQualityWarning {
  id: string;
  category: ProjectQualityWarningCategory;
  group: 'optics' | 'sourcing' | 'signal' | 'dmx' | 'power';
  severity: 'error' | 'warning' | 'info';
  badge: string;
  message: string;
  entityId?: string;
}

/**
 * D12: Collects optical, catalog-resolution, blend-architecture, and sourcing quality warnings
 * so both the UI (`EquipmentInventoryPanel`) and Technical Rider share one deterministic list.
 */
export function collectProjectQualityWarnings(
  project: VeldLuxProject,
  inventory: EquipmentInventory = buildProjectInventory(project),
  signalAudit: SignalChainAuditReport = auditSignalChain(project),
  rigAudit: ProductionRigReport = auditProductionRig(project),
): ProjectQualityWarning[] {
  const warnings: ProjectQualityWarning[] = [];

  // ADR-0006: DMX chains & power chains (info-level findings stay out of the list).
  for (const f of rigAudit.findings) {
    if (f.severity === 'info') continue;
    warnings.push({
      id: `qw-${f.id}`,
      category: f.domain,
      group: f.domain,
      severity: f.severity,
      badge: f.domain === 'dmx' ? `DMX · ${f.code.replace(/^dmx-/, '')}` : `Power · ${f.code.replace(/^power-/, '')}`,
      message: f.message,
      entityId: f.affectedIds[0],
    });
  }

  for (const h of project.projectors) {
    const resolved = resolveProjectorSpec(h.specId);
    if (!resolved.resolved) {
      warnings.push({
        id: `qw-unresolved-${h.id}`,
        category: 'unresolved-spec',
        group: 'optics',
        severity: 'warning',
        badge: 'specResolved=false',
        message: `Projector "${h.name}" references unknown spec "${h.specId}" (fallback defaults active).`,
        entityId: h.id,
      });
    }
    const retention = computeKeystonePixelRetention(h);
    if (retention.retentionPct < 85) {
      warnings.push({
        id: `qw-retention-${h.id}`,
        category: 'pixel-retention',
        group: 'optics',
        severity: 'warning',
        badge: `${retention.retentionPct}% pixels`,
        message: `Projector "${h.name}" retains only ${retention.retentionPct}% raster pixels (${retention.effectiveResX}×${retention.effectiveResY}).`,
        entityId: h.id,
      });
    }
  }

  for (const f of signalAudit.findings) {
    if (f.category === 'blend-consistency' && f.id.startsWith('blend-tech-mix-')) {
      warnings.push({
        id: `qw-${f.id}`,
        category: 'blend-tech-mix',
        group: 'optics',
        severity: f.severity,
        badge: '3LCD/DLP Mix',
        message: f.message,
        entityId: f.affectedIds?.[0],
      });
    }
  }

  for (const f of signalAudit.findings) {
    if (f.category === 'cable-length' && f.severity === 'error') {
      warnings.push({
        id: `qw-${f.id}`,
        category: 'cable-over-spec',
        group: 'signal',
        severity: 'error',
        badge: f.id.startsWith('device-reach-') ? 'Jarak > spek perangkat' : 'Kabel > spek',
        message: f.recommendation ? `${f.message} ${f.recommendation}` : f.message,
        entityId: f.affectedIds?.[0],
      });
    }
  }

  // LED wall system: port overload, power chain rating, cable length, input raster, rigging.
  // The source → processor cable over-length is already reported via the signal audit above.
  for (const plan of planProjectLedWalls(project)) {
    plan.issues.forEach((issue, i) => {
      if (issue.code === 'input-cable-over-length' || issue.severity === 'info') return;
      warnings.push({
        id: `qw-led-${plan.wallId}-${issue.code}-${i}`,
        category: 'led-wall',
        group: 'signal',
        severity: issue.severity,
        badge: LED_ISSUE_BADGES[issue.code] ?? 'LED wall',
        message: `LED wall "${plan.wallName}": ${issue.message}`,
        entityId: plan.wallId,
      });
    });
  }

  for (const line of inventory.lines) {
    if (line.singleSource) {
      warnings.push({
        id: `qw-single-src-${line.key}`,
        category: 'single-source',
        group: 'sourcing',
        severity: 'info',
        badge: '1 sumber',
        message: `BOM "${line.label}" backed by single vendor IDR quote (add second store quote).`,
        entityId: line.key,
      });
    }
    if (line.hasStaleQuotes) {
      warnings.push({
        id: `qw-stale-${line.key}`,
        category: 'stale-quote',
        group: 'sourcing',
        severity: 'warning',
        badge: 'Harga basi >30h',
        message: `BOM "${line.label}" contains price quote >30 days old (run catalog:price-queue).`,
        entityId: line.key,
      });
    }
  }

  return warnings;
}

const LED_ISSUE_BADGES: Partial<Record<string, string>> = {
  'data-port-overload': 'Port LED overload',
  'input-resolution-exceeded': 'Resolusi > input processor',
  'data-cable-over-length': 'Kabel data > batas',
  'trunk-cable-over-length': 'Trunk 10G > batas',
  'power-chain-over-rating': 'Rantai power > rating',
  'rigging-over-hang-limit': 'Gantung > max rigging',
  'unknown-cabinet': 'Spek kabinet tidak dikenal',
  'unknown-processor': 'Processor tidak dikenal',
};
