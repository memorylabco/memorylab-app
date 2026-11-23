// drizzle-kit is hoisted to the root, but drizzle-orm sits in this app beside
// expo-sqlite, so drizzle-kit can't find it without this link.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const link = path.join(app, '../../node_modules/drizzle-orm');
const created = !existsSync(link);
if (created) symlinkSync(path.join(app, 'node_modules/drizzle-orm'), link);
try {
  execFileSync('npx', ['drizzle-kit', 'generate', ...process.argv.slice(2)], { cwd: app, stdio: 'inherit' });
} finally {
  if (created) rmSync(link);
}
