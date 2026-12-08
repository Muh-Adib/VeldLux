import { describe, expect, test } from 'bun:test';
import { createProjectFromPreset, ProjectStore } from '@veldlux/core';
import { startLiveSyncBridge } from '../src/bridge';

describe('MCP LiveSync Bridge — Health, Partition Targets & Feasibility Endpoints', () => {
  test('serves /api/health, /api/partitions, and /api/feasibility with valid projector counts and provenance', async () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const bridge = startLiveSyncBridge(store, 0);
    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;

      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { ok: boolean; toolCount: number; wsUrl: string };
      expect(health.ok).toBe(true);
      expect(health.toolCount).toBe(27);
      expect(health.wsUrl).toContain(`:${bridge.server.port}/ws`);

      const partRes = await fetch(`${base}/api/partitions`);
      expect(partRes.status).toBe(200);
      const partJson = (await partRes.json()) as { partitions: Array<{ id: string; areaM2: number }> };
      expect(partJson.partitions.length).toBeGreaterThanOrEqual(4);
      expect(partJson.partitions.every((p) => p.areaM2 > 0)).toBe(true);

      const feasRes = await fetch(`${base}/api/feasibility?specId=epson-eb-l630su&stackCount=1`);
      expect(feasRes.status).toBe(200);
      const feasJson = (await feasRes.json()) as {
        totalProjectors: number;
        provenance: string;
        modelComparisons: unknown[];
      };
      expect(feasJson.totalProjectors).toBeGreaterThan(0);
      expect(feasJson.provenance).toBe('estimated:simulation');
      expect(feasJson.modelComparisons.length).toBeGreaterThanOrEqual(4);
    } finally {
      bridge.server.stop(true);
    }
  });
});
