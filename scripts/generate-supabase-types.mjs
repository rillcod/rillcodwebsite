// Writes src/types/supabase.ts from the live database. Reads only the shape of the tables, never the rows.
// Run: npm run db:types:linked   (needs SUPABASE_ACCESS_TOKEN and NEXT_PUBLIC_SUPABASE_URL in .env.local)
// Add --check to see whether the file is out of date without changing it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'src/types/supabase.ts';
const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const setting = (name) => process.env[name] || new RegExp(`^${name}=["']?([^"'\\r\\n]+)`, 'm').exec(env)?.[1];
const token = setting('SUPABASE_ACCESS_TOKEN');
const project = /^https:\/\/([a-z]+)\.supabase\.co/.exec(setting('NEXT_PUBLIC_SUPABASE_URL') ?? '')?.[1];
if (!token || !project) { console.error('SUPABASE_ACCESS_TOKEN or NEXT_PUBLIC_SUPABASE_URL is missing.'); process.exit(1); }

const answer = await fetch(`https://api.supabase.com/v1/projects/${project}/types/typescript?included_schemas=graphql_public,public`, { headers: { Authorization: `Bearer ${token}` } });
if (!answer.ok) { console.error(`Supabase answered ${answer.status}. Nothing was changed.`); process.exit(1); }
const { types } = await answer.json();
// A cut-off answer must never replace a good file.
if (!types?.includes('portal_users: {') || !types.includes('export const Constants')) { console.error('The answer was not complete. Nothing was changed.'); process.exit(1); }
// Supabase writes NonNullable<Json>, which does not accept our own Json values and breaks the type check.
const fresh = types.replace(/NonNullable<Json>/g, 'Json');
const same = existsSync(FILE) && readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n').trim() === fresh.trim();
if (same) console.log('The types already match the database.');
else if (process.argv.includes('--check')) { console.error('The types are out of date. Run: npm run db:types:linked'); process.exit(1); }
else { writeFileSync(FILE, fresh); console.log(`Written: ${FILE}`); }
