import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  encodeVenueMeshBinary,
  getVenueMeshBuffers,
  hydrateProjectorHead,
  measureHead,
  parseVenueFrom3DBufferSync,
  ProjectStore,
} from '@veldlux/core';
import { startLiveSyncBridge } from '../src/bridge';
import { createVeldLuxMcpServer, MCP_TOOL_COUNT } from '../src/server';

describe('Backlog cmxezqoky000do301ylh3fvre — Binary MeshBVH Sync to Remote MCP Session', () => {
  test('POST /api/sessions/:id/venue-mesh authenticates Bearer token, registers exact 3D triangles, and switches remote raycasts from outer AABB to real inner walls', async () => {
    // Parse a 3D OBJ on the "browser" side with an inner corridor wall at z = -3.0m inside a 30x30m outer box
    const innerCorridorObj = [
      'o OuterPerimeter',
      'v -15 0 -15',
      'v 15 0 -15',
      'v 15 5 -15',
      'v -15 5 -15',
      'f 1 2 3',
      'f 1 3 4',
      'v -15 0 15',
      'v 15 0 15',
      'v 15 5 15',
      'v -15 5 15',
      'f 5 7 6',
      'f 5 8 7',
      'o InnerTargetWall',
      'v -6 0 -3',
      'v 6 0 -3',
      'v 6 4.5 -3',
      'v -6 4.5 -3',
      'f 9 10 11',
      'f 9 11 12',
      'o Floor',
      'v -15 0 -15',
      'v 15 0 -15',
      'v 15 0 15',
      'v -15 0 15',
      'f 13 15 14',
      'f 13 16 15',
    ].join('\n');

    const parsedBrowserVenue = parseVenueFrom3DBufferSync(
      new TextEncoder().encode(innerCorridorObj),
      'corridor-bvh.obj',
      { venueId: 'venue-browser-local-only' },
    );
    const browserBuffers = getVenueMeshBuffers('venue-browser-local-only')!;
    expect(browserBuffers.length).toBeGreaterThan(0);

    // Simulate remote server having a distinct venueId in the session JSON that has NOT yet received binary triangles
    const remoteVenueId = `venue-remote-session-${Date.now()}`;
    const sessionProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    sessionProject.venue = { ...parsedBrowserVenue, id: remoteVenueId };
    sessionProject.projectors = [
      hydrateProjectorHead({
        id: 'pj-inner-test',
        name: 'PJ-Inner-Wall',
        specId: 'viewsonic-lsd400hd-st',
        groupId: '',
        position: { x: 0, y: 2.2, z: 0 }, // 3.0m away from InnerTargetWall (z=-3), 15.0m from outer AABB (z=-15)
        mountMode: 'wall',
        pitchDeg: 0,
        yawDeg: 0,
        rollDeg: 0,
        throwRatio: 0.5,
        vShiftPct: 0,
        hShiftPct: 0,
      }),
    ];

    const rootStore = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const bridge = startLiveSyncBridge(rootStore, {
      port: 0,
      requireAuth: true,
      createMcpServer: (targetStore) => createVeldLuxMcpServer(targetStore),
      toolCount: MCP_TOOL_COUNT,
    });

    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;

      // 1. Create authenticated isolated session with JSON project snapshot (no binary triangles on server yet)
      const createRes = await fetch(`${base}/api/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project: sessionProject }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { sessionId: string; token: string };

      // Before mesh upload: server only knows outer AABB (z = -15 => axialThrowM = 15m -> out-of-spec > 300" diagonal!)
      const rec = bridge.sessions.getSession(created.sessionId)!;
      const beforeTel = measureHead(rec.store.getState().projectors[0]!, rec.store.getState().venue, 0);
      expect(beforeTel.axialThrowM).toBeCloseTo(15, 1);

      // 2. Unauthenticated upload MUST fail 401
      const binaryPayload = encodeVenueMeshBinary(remoteVenueId, browserBuffers);
      const unauthRes = await fetch(
        `${base}/api/sessions/${encodeURIComponent(created.sessionId)}/venue-mesh`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: binaryPayload,
        },
      );
      expect(unauthRes.status).toBe(401);

      // 3. Authenticated upload registers exact binary MeshBVH triangles on server
      const uploadRes = await fetch(
        `${base}/api/sessions/${encodeURIComponent(created.sessionId)}/venue-mesh`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${created.token}`,
            'content-type': 'application/octet-stream',
          },
          body: binaryPayload,
        },
      );
      expect(uploadRes.status).toBe(200);
      const uploadJson = (await uploadRes.json()) as {
        ok: boolean;
        venueId: string;
        layerCount: number;
        triangleCount: number;
        hasVenueMeshBvh: boolean;
      };
      expect(uploadJson.ok).toBe(true);
      expect(uploadJson.venueId).toBe(remoteVenueId);
      expect(uploadJson.layerCount).toBe(browserBuffers.length);
      expect(uploadJson.triangleCount).toBeGreaterThanOrEqual(6);
      expect(uploadJson.hasVenueMeshBvh).toBe(true);

      // 4. After binary MeshBVH sync: server raycast hits real InnerTargetWall at z = -3.0m (throw = 3.0m, clearance = ok!)
      const afterTel = measureHead(rec.store.getState().projectors[0]!, rec.store.getState().venue, 0);
      expect(afterTel.axialThrowM).toBeCloseTo(3.0, 2);
      expect(afterTel.hitPoint.z).toBeCloseTo(-3.0, 2);
      expect(afterTel.clearance).toBe('ok');
    } finally {
      bridge.server.stop(true);
    }
  });
});
