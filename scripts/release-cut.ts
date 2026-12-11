import { resolve } from 'node:path';
import { applyReleaseCut } from './release-lib';

function parseArgs(argv: string[]): { target: string; dryRun: boolean; date?: string } {
  let target = '';
  let dryRun = false;
  let date: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--date') {
      date = argv[i + 1];
      i += 1;
    } else if (!arg.startsWith('-') && !target) {
      target = arg;
    } else {
      throw new Error(`Unknown or duplicate argument: ${arg}`);
    }
  }

  if (!target) {
    throw new Error('Usage: bun run release:cut <patch|minor|major|X.Y.Z> [--dry-run] [--date YYYY-MM-DD]');
  }

  return { target, dryRun, date };
}

try {
  const { target, dryRun, date } = parseArgs(process.argv.slice(2));
  const repoRoot = resolve(import.meta.dir, '..');
  const res = applyReleaseCut(repoRoot, target, { dryRun, date });
  console.log(`✅ ${res.summary}`);
} catch (err) {
  console.error(`❌ release:cut error: ${(err as Error).message}`);
  process.exit(1);
}
