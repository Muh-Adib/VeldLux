import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  applyReleaseCut,
  bumpSemver,
  checkChangelog,
  checkRepositoryRelease,
  checkRoadmap,
  MANIFEST_PATHS,
} from '../../../scripts/release-lib';

function createTempRepo(version = '2.0.0', nowCount = 2): string {
  const dir = mkdtempSync(join(tmpdir(), 'veldlux-release-test-'));
  for (const rel of MANIFEST_PATHS) {
    const full = resolve(dir, rel);
    mkdirSync(resolve(full, '..'), { recursive: true });
    writeFileSync(full, `${JSON.stringify({ name: rel, version }, null, 2)}\n`, 'utf8');
  }
  writeFileSync(
    resolve(dir, 'CHANGELOG.md'),
    `# Changelog\n\n## [Unreleased]\n\n- Pending item.\n\n## [${version}] - 2026-12-11\n\n### Added\n- Initial baseline.\n`,
    'utf8',
  );
  const nowLines = Array.from({ length: nowCount }, (_, i) => `- **Workstream ${i + 1}**`).join('\n');
  writeFileSync(
    resolve(dir, 'ROADMAP.md'),
    `# Roadmap\n\n- **Current Baseline**: \`v${version}\`\n\n## Now\n\n${nowLines}\n\n## Next\n\n- Next item\n\n## Later\n\n- Later item\n\n## Shipped\n\n- **\`v${version}\` (2026-12-11) — Baseline**\n\n## Dropped\n\n- *None recorded yet.*\n`,
    'utf8',
  );
  return dir;
}

describe('release-lib governance checks', () => {
  test('bumpSemver computes patch, minor, major, and explicit versions safely', () => {
    expect(bumpSemver('2.0.0', 'patch')).toBe('2.0.1');
    expect(bumpSemver('2.0.0', 'minor')).toBe('2.1.0');
    expect(bumpSemver('2.0.0', 'major')).toBe('3.0.0');
    expect(bumpSemver('2.0.0', '2.3.4')).toBe('2.3.4');
    expect(() => bumpSemver('2.0.0', '1.9.9')).toThrow();
    expect(() => bumpSemver('2.0.0', 'bad')).toThrow();
  });

  test('checkRepositoryRelease passes on valid repository fixture and detects version drift', () => {
    const dir = createTempRepo('2.0.0', 2);
    try {
      const okRes = checkRepositoryRelease(dir);
      expect(okRes.ok).toBe(true);
      expect(okRes.version).toBe('2.0.0');
      expect(okRes.roadmapCounts.now).toBe(2);

      writeFileSync(
        resolve(dir, 'apps/web/package.json'),
        JSON.stringify({ name: '@veldlux/web', version: '2.0.1' }, null, 2),
        'utf8',
      );
      const driftRes = checkRepositoryRelease(dir);
      expect(driftRes.ok).toBe(false);
      expect(driftRes.errors.some((e) => e.includes('out of sync'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('checkRoadmap rejects Now > 3 WIP violation and missing shipped baseline', () => {
    const dir = createTempRepo('2.0.0', 4);
    try {
      const res = checkRepositoryRelease(dir);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.includes('exceeding WIP limit of 3'))).toBe(true);

      const missingShipped = checkRoadmap(
        `## Now\n- One\n## Next\n- Two\n## Later\n- Three\n## Shipped\n- v1.0.0\n## Dropped\n- *None recorded yet.*\n`,
        '2.0.0',
      );
      expect(missingShipped.errors.some((e) => e.includes('v2.0.0'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('checkChangelog requires Unreleased and current version entry', () => {
    expect(checkChangelog('## [Unreleased]\n\n## [2.0.0] - 2026-12-11\n- Shipped\n', '2.0.0')).toEqual([]);
    const missing = checkChangelog('## [Unreleased]\n', '2.0.0');
    expect(missing.length).toBeGreaterThan(0);
  });

  test('applyReleaseCut supports dry-run and actual version promotion', () => {
    const dir = createTempRepo('2.0.0', 2);
    try {
      const dry = applyReleaseCut(dir, 'minor', { dryRun: true, date: '2026-12-15' });
      expect(dry.toVersion).toBe('2.1.0');
      expect(JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')).version).toBe('2.0.0');

      const real = applyReleaseCut(dir, 'minor', { dryRun: false, date: '2026-12-15' });
      expect(real.toVersion).toBe('2.1.0');
      for (const rel of MANIFEST_PATHS) {
        expect(JSON.parse(readFileSync(resolve(dir, rel), 'utf8')).version).toBe('2.1.0');
      }
      const changelog = readFileSync(resolve(dir, 'CHANGELOG.md'), 'utf8');
      expect(changelog).toContain('## [2.1.0] - 2026-12-15');
      expect(changelog).toContain('- Pending item.');
      const roadmap = readFileSync(resolve(dir, 'ROADMAP.md'), 'utf8');
      expect(roadmap).toContain('`v2.1.0`');
      expect(checkRepositoryRelease(dir).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('live workspace passes checkRepositoryRelease', () => {
    const repoRoot = resolve(import.meta.dir, '../../..');
    const rootPkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as {
      version: string;
    };
    const live = checkRepositoryRelease(repoRoot);
    expect(live.errors).toEqual([]);
    expect(live.ok).toBe(true);
    expect(live.version).toBe(rootPkg.version);
  });

  test('D9: checkRepositoryRelease detects MCP_TOOL_COUNT drift against docs (AGENTS, ARCHITECTURE, README)', () => {
    const dir = createTempRepo('2.1.0', 2);
    try {
      mkdirSync(resolve(dir, 'packages/mcp-server/src'), { recursive: true });
      writeFileSync(
        resolve(dir, 'packages/mcp-server/src/server.ts'),
        `export const MCP_TOOL_COUNT = 2;\nserver.tool('a', 'desc', {}, async () => ({}));\nserver.tool('b', 'desc', {}, async () => ({}));\n`,
        'utf8',
      );
      writeFileSync(resolve(dir, 'AGENTS.md'), 'Panduan 2 alat `veldlux-mcp`.\n', 'utf8');
      writeFileSync(resolve(dir, 'ARCHITECTURE.md'), '| **McpAgentBridge** | 2 MCP Tools |\n', 'utf8');
      writeFileSync(resolve(dir, 'README.md'), '(`2` Tools)\n', 'utf8');

      expect(checkRepositoryRelease(dir).ok).toBe(true);

      // Drift in README.md must fail release:check
      writeFileSync(resolve(dir, 'README.md'), '(`1` Tools)\n', 'utf8');
      const drifted = checkRepositoryRelease(dir);
      expect(drifted.ok).toBe(false);
      expect(drifted.errors.some((e) => e.includes('README.md'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
