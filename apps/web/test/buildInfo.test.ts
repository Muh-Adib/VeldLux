import { describe, expect, test } from 'bun:test';
import { getBuildInfo, serializeVersionJson } from '../src/lib/buildInfo';
import { shouldAutoConnectLiveSync } from '../src/lib/liveSync';

describe('Tahap 0 — build revision verification & LiveSync host gating', () => {
  test('getBuildInfo returns structured app/sha/builtAt with fallback', () => {
    const info = getBuildInfo({ sha: 'c4e7727', builtAt: '2026-12-06T06:00:00Z' });
    expect(info).toEqual({
      app: 'veldlux',
      sha: 'c4e7727',
      builtAt: '2026-12-06T06:00:00Z',
    });

    const fallback = getBuildInfo({});
    expect(fallback.app).toBe('veldlux');
    expect(fallback.sha.length).toBeGreaterThan(0);
    expect(() => new Date(fallback.builtAt).toISOString()).not.toThrow();

    const parsed = JSON.parse(serializeVersionJson(info));
    expect(parsed.sha).toBe('c4e7727');
    expect(parsed.app).toBe('veldlux');
  });

  test('shouldAutoConnectLiveSync enables localhost/explicit ?mcp=1 and stays quiet on public staging', () => {
    expect(shouldAutoConnectLiveSync('127.0.0.1', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('localhost', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('[::1]', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('staging-veldlux.udp.co.id', '')).toBe(false);
    expect(shouldAutoConnectLiveSync('staging-veldlux.udp.co.id', '?mcp=1')).toBe(true);
  });
});
