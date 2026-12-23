import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const MANIFEST_PATHS = [
  'package.json',
  'packages/core/package.json',
  'packages/mcp-server/package.json',
  'apps/web/package.json',
] as const;

export const REQUIRED_ROADMAP_SECTIONS = [
  'Now',
  'Next',
  'Later',
  'Shipped',
  'Dropped',
] as const;

export const MAX_NOW_WIP = 3;

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
}

export interface RoadmapItemCounts {
  now: number;
  next: number;
  later: number;
  shipped: number;
  dropped: number;
}

export interface ReleaseCheckResult {
  ok: boolean;
  version: string | null;
  errors: string[];
  warnings: string[];
  roadmapCounts: RoadmapItemCounts;
}

export interface ReleaseCutResult {
  fromVersion: string;
  toVersion: string;
  date: string;
  dryRun: boolean;
  updatedFiles: string[];
  summary: string;
}

export function isValidSemver(value: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(value.trim());
}

export function parseSemver(version: string): SemverParts | null {
  const match = version.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid SemVer comparison: "${a}" vs "${b}"`);
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

export function bumpSemver(current: string, target: string): string {
  const parsed = parseSemver(current);
  if (!parsed) {
    throw new Error(`Current version "${current}" is not valid MAJOR.MINOR.PATCH SemVer`);
  }
  const normalized = target.trim();
  if (normalized === 'patch') {
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  }
  if (normalized === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }
  if (normalized === 'major') {
    return `${parsed.major + 1}.0.0`;
  }
  if (!isValidSemver(normalized)) {
    throw new Error(`Invalid release target "${target}". Use patch, minor, major, or X.Y.Z`);
  }
  if (compareSemver(normalized, current) <= 0) {
    throw new Error(`Target version ${normalized} must be greater than current version ${current}`);
  }
  return normalized;
}

export function checkChangelog(changelogMd: string, expectedVersion: string): string[] {
  const errors: string[] = [];
  if (!/^## \[Unreleased\]\s*$/m.test(changelogMd)) {
    errors.push('CHANGELOG.md is missing the `## [Unreleased]` heading.');
  }

  const escapedVersion = expectedVersion.replace(/\./g, '\\.');
  const releaseHeaderRe = new RegExp(
    `^## \\[${escapedVersion}\\] - (\\d{4}-\\d{2}-\\d{2})\\s*$`,
    'm',
  );
  const match = changelogMd.match(releaseHeaderRe);
  if (!match) {
    errors.push(`CHANGELOG.md is missing release heading \`## [${expectedVersion}] - YYYY-MM-DD\`.`);
    return errors;
  }

  const afterHeader = changelogMd.slice((match.index ?? 0) + match[0].length);
  const nextHeadingIdx = afterHeader.search(/^## \[/m);
  const sectionBody = (nextHeadingIdx >= 0 ? afterHeader.slice(0, nextHeadingIdx) : afterHeader).trim();
  if (!sectionBody || !/^[-*]/m.test(sectionBody)) {
    errors.push(`CHANGELOG.md section for \`[${expectedVersion}]\` must include at least one bullet item.`);
  }

  return errors;
}

export function parseRoadmap(roadmapMd: string): {
  missingSections: string[];
  counts: RoadmapItemCounts;
  shippedVersions: string[];
} {
  const lines = roadmapMd.split(/\r?\n/);
  const sections = new Map<string, string[]>();
  let currentSection: string | null = null;

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      currentSection = h2[1];
      if (!sections.has(currentSection)) {
        sections.set(currentSection, []);
      }
      continue;
    }
    if (currentSection) {
      sections.get(currentSection)!.push(line);
    }
  }

  const missingSections = REQUIRED_ROADMAP_SECTIONS.filter((name) => !sections.has(name));

  const countItems = (sectionName: string): number => {
    const body = sections.get(sectionName);
    if (!body) return 0;
    let count = 0;
    for (const line of body) {
      if (/^-\s+\*None\b/i.test(line.trim())) continue;
      if (/^- /.test(line) || /^###\s+/.test(line)) {
        count += 1;
      }
    }
    return count;
  };

  const shippedVersions: string[] = [];
  for (const line of sections.get('Shipped') ?? []) {
    const matches = line.matchAll(/\bv?(\d+\.\d+\.\d+)\b/g);
    for (const m of matches) {
      if (m[1] && !shippedVersions.includes(m[1])) {
        shippedVersions.push(m[1]);
      }
    }
  }

  return {
    missingSections,
    counts: {
      now: countItems('Now'),
      next: countItems('Next'),
      later: countItems('Later'),
      shipped: countItems('Shipped'),
      dropped: countItems('Dropped'),
    },
    shippedVersions,
  };
}

export function checkRoadmap(
  roadmapMd: string,
  expectedVersion: string,
  maxNow: number = MAX_NOW_WIP,
): { errors: string[]; counts: RoadmapItemCounts } {
  const parsed = parseRoadmap(roadmapMd);
  const errors: string[] = [];

  if (parsed.missingSections.length > 0) {
    errors.push(`ROADMAP.md is missing required sections: ${parsed.missingSections.join(', ')}.`);
  }
  if (parsed.counts.now > maxNow) {
    errors.push(`ROADMAP.md \`## Now\` has ${parsed.counts.now} items, exceeding WIP limit of ${maxNow}.`);
  }
  if (!parsed.shippedVersions.includes(expectedVersion)) {
    errors.push(`ROADMAP.md \`## Shipped\` must record current baseline/release version v${expectedVersion}.`);
  }

  return { errors, counts: parsed.counts };
}

export function checkMcpDocsConsistency(repoDir: string): string[] {
  const errors: string[] = [];
  const serverPath = resolve(repoDir, 'packages/mcp-server/src/server.ts');
  if (!existsSync(serverPath)) return errors;

  const serverSrc = readFileSync(serverPath, 'utf8');
  const countMatch = serverSrc.match(/\bMCP_TOOL_COUNT\s*=\s*(\d+)/);
  if (!countMatch) {
    errors.push('packages/mcp-server/src/server.ts is missing `MCP_TOOL_COUNT = <N>`.');
    return errors;
  }
  const declaredCount = Number(countMatch[1]);
  const registeredTools = (serverSrc.match(/\bserver\.tool\s*\(/g) ?? []).length;
  if (registeredTools !== declaredCount) {
    errors.push(
      `MCP_TOOL_COUNT (${declaredCount}) in packages/mcp-server/src/server.ts does not match actual server.tool() registrations (${registeredTools}).`,
    );
  }

  const docTargets: Array<{ rel: string; patterns: RegExp[] }> = [
    { rel: 'AGENTS.md', patterns: [/(?<![:\d])(\d+)\s+alat\s+`?veldlux-mcp`?/gi] },
    { rel: 'ARCHITECTURE.md', patterns: [/(?<![:\d])(\d+)\s+MCP\s+Tools?\b/gi] },
    {
      rel: 'README.md',
      patterns: [/(?<![:\d])(\d+)\s+MCP\s+tools?\b/gi, /\(`?(\d+)`?\s+Tools?\)/gi],
    },
  ];

  for (const target of docTargets) {
    const docPath = resolve(repoDir, target.rel);
    if (!existsSync(docPath)) continue;
    const text = readFileSync(docPath, 'utf8');
    const foundCounts: number[] = [];
    for (const pat of target.patterns) {
      pat.lastIndex = 0;
      for (const m of text.matchAll(pat)) {
        if (m[1]) foundCounts.push(Number(m[1]));
      }
    }
    if (foundCounts.length === 0) {
      errors.push(`${target.rel} does not mention the MCP tool count (${declaredCount}).`);
    } else {
      for (const n of foundCounts) {
        if (n !== declaredCount) {
          errors.push(
            `${target.rel} lists ${n} MCP tools, out of sync with MCP_TOOL_COUNT=${declaredCount}.`,
          );
        }
      }
    }
  }

  return errors;
}

export function checkRepositoryRelease(repoDir: string): ReleaseCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const versions = new Map<string, string>();

  for (const relPath of MANIFEST_PATHS) {
    const fullPath = resolve(repoDir, relPath);
    if (!existsSync(fullPath)) {
      errors.push(`Missing manifest: ${relPath}`);
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(fullPath, 'utf8')) as { version?: unknown };
      if (typeof parsed.version !== 'string' || !isValidSemver(parsed.version)) {
        errors.push(`Invalid or missing SemVer \`version\` in ${relPath}: ${String(parsed.version)}`);
        continue;
      }
      versions.set(relPath, parsed.version.trim());
    } catch (err) {
      errors.push(`Failed to parse ${relPath}: ${(err as Error).message}`);
    }
  }

  const uniqueVersions = [...new Set(versions.values())];
  let resolvedVersion: string | null = null;
  if (uniqueVersions.length === 1 && versions.size === MANIFEST_PATHS.length) {
    resolvedVersion = uniqueVersions[0];
  } else if (uniqueVersions.length > 1) {
    const detail = [...versions.entries()].map(([p, v]) => `${p}=${v}`).join(', ');
    errors.push(`Workspace manifest versions are out of sync: ${detail}`);
  }

  let roadmapCounts: RoadmapItemCounts = {
    now: 0,
    next: 0,
    later: 0,
    shipped: 0,
    dropped: 0,
  };

  const changelogPath = resolve(repoDir, 'CHANGELOG.md');
  if (!existsSync(changelogPath)) {
    errors.push('Missing CHANGELOG.md at repository root.');
  } else if (resolvedVersion) {
    const changelogMd = readFileSync(changelogPath, 'utf8');
    errors.push(...checkChangelog(changelogMd, resolvedVersion));
  }

  const roadmapPath = resolve(repoDir, 'ROADMAP.md');
  if (!existsSync(roadmapPath)) {
    errors.push('Missing ROADMAP.md at repository root.');
  } else {
    const roadmapMd = readFileSync(roadmapPath, 'utf8');
    if (resolvedVersion) {
      const roadmapRes = checkRoadmap(roadmapMd, resolvedVersion);
      roadmapCounts = roadmapRes.counts;
      errors.push(...roadmapRes.errors);
    } else {
      roadmapCounts = parseRoadmap(roadmapMd).counts;
    }
  }

  errors.push(...checkMcpDocsConsistency(repoDir));

  return {
    ok: errors.length === 0,
    version: resolvedVersion,
    errors,
    warnings,
    roadmapCounts,
  };
}

export function promoteChangelogUnreleased(
  changelogMd: string,
  nextVersion: string,
  dateStr: string,
): string {
  const headerRe = /^## \[Unreleased\]\s*$/m;
  const headerMatch = changelogMd.match(headerRe);
  if (!headerMatch || headerMatch.index === undefined) {
    throw new Error('CHANGELOG.md is missing `## [Unreleased]`');
  }

  const insertStart = headerMatch.index + headerMatch[0].length;
  const rest = changelogMd.slice(insertStart);
  const nextReleaseIdx = rest.search(/^## \[/m);
  const unreleasedRaw = nextReleaseIdx >= 0 ? rest.slice(0, nextReleaseIdx) : rest;
  const remainingReleases = nextReleaseIdx >= 0 ? rest.slice(nextReleaseIdx) : '';

  const cleanedLines = unreleasedRaw
    .split(/\r?\n/)
    .filter((line) => !/^-\s+_No unreleased changes yet\._\s*$/.test(line.trim()));
  const cleanedBody = cleanedLines.join('\n').trim();
  const promotedBody = cleanedBody || `### Changed\n- Release ${nextVersion}.`;

  const prefix = changelogMd.slice(0, headerMatch.index);
  return (
    `${prefix}## [Unreleased]\n\n` +
    `- _No unreleased changes yet._\n\n` +
    `## [${nextVersion}] - ${dateStr}\n\n` +
    `${promotedBody}\n\n` +
    `${remainingReleases.replace(/^\n+/, '')}`
  );
}

export function updateRoadmapForRelease(
  roadmapMd: string,
  nextVersion: string,
  dateStr: string,
): string {
  let updated = roadmapMd.replace(
    /(- \*\*Current Baseline\*\*:\s*`)v?\d+\.\d+\.\d+(`)/,
    `$1v${nextVersion}$2`,
  );

  const shippedHeader = /^## Shipped\s*$/m;
  const match = updated.match(shippedHeader);
  if (!match || match.index === undefined) {
    throw new Error('ROADMAP.md is missing `## Shipped`');
  }

  const afterShipped = updated.slice(match.index + match[0].length);
  const nextSectionRel = afterShipped.search(/^##\s+/m);
  const shippedBody = nextSectionRel >= 0 ? afterShipped.slice(0, nextSectionRel) : afterShipped;
  const alreadyHasVersion = new RegExp(`\\bv?${nextVersion.replace(/\./g, '\\.')}\\b`).test(shippedBody);
  if (!alreadyHasVersion) {
    const insertAt = match.index + match[0].length;
    updated =
      updated.slice(0, insertAt) +
      `\n\n- **\`v${nextVersion}\` (${dateStr}) — Release Cut**` +
      updated.slice(insertAt);
  }

  return updated;
}

export function applyReleaseCut(
  repoDir: string,
  target: string,
  options?: { dryRun?: boolean; date?: string },
): ReleaseCutResult {
  const dryRun = options?.dryRun ?? false;
  const dateStr = options?.date ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid release date "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const check = checkRepositoryRelease(repoDir);
  if (!check.ok || !check.version) {
    throw new Error(`Cannot cut release because release:check failed:\n- ${check.errors.join('\n- ')}`);
  }

  const fromVersion = check.version;
  const toVersion = bumpSemver(fromVersion, target);
  const updatedFiles: string[] = [];

  const manifestUpdates: Array<{ path: string; content: string }> = [];
  for (const relPath of MANIFEST_PATHS) {
    const fullPath = resolve(repoDir, relPath);
    const json = JSON.parse(readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
    json.version = toVersion;
    manifestUpdates.push({
      path: fullPath,
      content: `${JSON.stringify(json, null, 2)}\n`,
    });
    updatedFiles.push(relPath);
  }

  const changelogPath = resolve(repoDir, 'CHANGELOG.md');
  const nextChangelog = promoteChangelogUnreleased(
    readFileSync(changelogPath, 'utf8'),
    toVersion,
    dateStr,
  );
  updatedFiles.push('CHANGELOG.md');

  const roadmapPath = resolve(repoDir, 'ROADMAP.md');
  const nextRoadmap = updateRoadmapForRelease(
    readFileSync(roadmapPath, 'utf8'),
    toVersion,
    dateStr,
  );
  updatedFiles.push('ROADMAP.md');

  if (!dryRun) {
    for (const item of manifestUpdates) {
      writeFileSync(item.path, item.content, 'utf8');
    }
    writeFileSync(changelogPath, nextChangelog, 'utf8');
    writeFileSync(roadmapPath, nextRoadmap, 'utf8');

    const postCheck = checkRepositoryRelease(repoDir);
    if (!postCheck.ok) {
      throw new Error(`Post-cut release:check failed:\n- ${postCheck.errors.join('\n- ')}`);
    }
  }

  return {
    fromVersion,
    toVersion,
    date: dateStr,
    dryRun,
    updatedFiles,
    summary: `${dryRun ? '[dry-run] ' : ''}Release ${fromVersion} -> ${toVersion} (${dateStr}) affects ${updatedFiles.join(', ')}`,
  };
}
