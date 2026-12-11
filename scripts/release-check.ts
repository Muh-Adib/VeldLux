import { resolve } from 'node:path';
import { checkRepositoryRelease } from './release-lib';

const repoRoot = resolve(import.meta.dir, '..');
const result = checkRepositoryRelease(repoRoot);

if (!result.ok) {
  console.error('❌ release:check failed:');
  for (const err of result.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `✅ release:check passed — v${result.version} | ROADMAP Now=${result.roadmapCounts.now}/3 Next=${result.roadmapCounts.next} Later=${result.roadmapCounts.later} Shipped=${result.roadmapCounts.shipped} Dropped=${result.roadmapCounts.dropped}`,
);
