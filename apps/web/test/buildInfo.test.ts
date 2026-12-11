import { describe, expect, test } from 'bun:test';
import { getBuildInfo, serializeVersionJson } from '../src/lib/buildInfo';
import {
  resolveLiveSyncWsUrl,
  resolveMcpApiBaseUrl,
  shouldAutoConnectLiveSync,
} from '../src/lib/liveSync';

describe('Tahap 0 — build revision verification & LiveSync host gating', () => {
  test('getBuildInfo returns structured app/version/sha/builtAt with fallback', () => {
    const info = getBuildInfo({ version: '2.0.0', sha: 'c4e7727', builtAt: '2026-12-06T06:00:00Z' });
    expect(info).toEqual({
      app: 'veldlux',
      version: '2.0.0',
      sha: 'c4e7727',
      builtAt: '2026-12-06T06:00:00Z',
    });

    const fallback = getBuildInfo({});
    expect(fallback.app).toBe('veldlux');
    expect(fallback.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(fallback.sha.length).toBeGreaterThan(0);
    expect(() => new Date(fallback.builtAt).toISOString()).not.toThrow();

    const parsed = JSON.parse(serializeVersionJson(info));
    expect(parsed.version).toBe('2.0.0');
    expect(parsed.sha).toBe('c4e7727');
    expect(parsed.app).toBe('veldlux');

    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: { __VELDLUX_BUILD__?: unknown } }).window = {
        __VELDLUX_BUILD__: {
          app: 'veldlux',
          version: '2.0.1',
          sha: '97f1fda',
          builtAt: '2026-12-11T04:00:00.000Z',
        },
      };
      const runtimeResolved = getBuildInfo();
      expect(runtimeResolved.sha).toBe('97f1fda');
      expect(runtimeResolved.version).toBe('2.0.1');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  test('shouldAutoConnectLiveSync enables localhost/explicit ?mcp=1 and stays quiet on public staging', () => {
    expect(shouldAutoConnectLiveSync('127.0.0.1', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('localhost', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('[::1]', '')).toBe(true);
    expect(shouldAutoConnectLiveSync('staging-veldlux.udp.co.id', '')).toBe(false);
    expect(shouldAutoConnectLiveSync('staging-veldlux.udp.co.id', '?mcp=1')).toBe(true);
  });

  test('resolveLiveSyncWsUrl & resolveMcpApiBaseUrl route Vite dev vs unified staging', () => {
    expect(
      resolveLiveSyncWsUrl({
        protocol: 'http:',
        hostname: '127.0.0.1',
        host: '127.0.0.1:5175',
        port: '5175',
      }),
    ).toBe('ws://127.0.0.1:4310/ws');
    expect(
      resolveMcpApiBaseUrl({
        protocol: 'http:',
        hostname: '127.0.0.1',
        host: '127.0.0.1:5175',
        port: '5175',
      }),
    ).toBe('http://127.0.0.1:4310');

    expect(
      resolveLiveSyncWsUrl({
        protocol: 'https:',
        hostname: 'staging-veldlux.udp.co.id',
        host: 'staging-veldlux.udp.co.id',
        port: '',
      }),
    ).toBe('wss://staging-veldlux.udp.co.id/ws');
    expect(
      resolveMcpApiBaseUrl({
        protocol: 'https:',
        hostname: 'staging-veldlux.udp.co.id',
        host: 'staging-veldlux.udp.co.id',
        port: '',
      }),
    ).toBe('');
  });
});
