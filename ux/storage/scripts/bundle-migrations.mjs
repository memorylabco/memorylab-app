// drizzle/migrations.ts holds the SQL as strings, so no bundler needs a loader for .sql files.
import { readFileSync, writeFileSync } from 'node:fs';

const drizzle = new URL('../drizzle/', import.meta.url);
const target = new URL('migrations.ts', drizzle);

const journal = JSON.parse(readFileSync(new URL('meta/_journal.json', drizzle), 'utf8'));
const entries = journal.entries.map(({ idx, when, tag, breakpoints }) => ({ idx, when, tag, breakpoints }));
const migrations = Object.fromEntries(
  entries.map(({ idx, tag }) => [`m${String(idx).padStart(4, '0')}`, readFileSync(new URL(`${tag}.sql`, drizzle), 'utf8')]),
);

const text = `// Written by scripts/bundle-migrations.mjs from meta/_journal.json and the SQL files beside it.
export default ${JSON.stringify({ journal: { entries }, migrations }, null, 2)};
`;

if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== text) {
    console.error('drizzle/migrations.ts does not match the SQL files. Run: npm run db:bundle --workspace=ux/storage');
    process.exit(1);
  }
} else {
  writeFileSync(target, text);
}
