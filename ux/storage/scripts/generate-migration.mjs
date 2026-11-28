// drizzle-kit is hoisted to the root, but drizzle-orm can't be, because its
// optional peers conflict with the web apps' React there.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const storage = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const link = path.join(storage, '../../node_modules/drizzle-orm');
const created = !existsSync(link);
if (created) symlinkSync(path.join(storage, 'node_modules/drizzle-orm'), link);
try {
  execFileSync('npx', ['drizzle-kit', 'generate', ...process.argv.slice(2)], { cwd: storage, stdio: 'inherit' });
} finally {
  if (created) rmSync(link);
}
execFileSync('node', ['scripts/bundle-migrations.mjs'], { cwd: storage, stdio: 'inherit' });
