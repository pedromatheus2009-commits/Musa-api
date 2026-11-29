// Generate a fail-closed, transactional bootstrap from the committed Prisma history.
// This does not connect to a database and never runs the demo seed.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const root = path.resolve(__dirname, '..')
const directory = path.join(root, 'prisma/migrations')
const migrations = fs.readdirSync(directory).filter(name =>
  fs.existsSync(path.join(directory, name, 'migration.sql'))).sort()
const quote = value => "'" + value.replaceAll("'", "''") + "'"
let sql = `-- Fresh Musa database. Refuses an existing schema; no historical data or demo users.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE SCHEMA musa;
REVOKE ALL ON SCHEMA musa FROM PUBLIC;
SET LOCAL search_path = musa, pg_catalog;
CREATE TABLE "_prisma_migrations" (
  id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
  finished_at timestamptz, migration_name varchar(255) NOT NULL,
  logs text, rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0
);
`
const manifest = []
for (const name of migrations) {
  const source = fs.readFileSync(path.join(directory, name, 'migration.sql'), 'utf8').replaceAll('\r\n', '\n')
  if (/\b(?:BEGIN|COMMIT|ROLLBACK|CREATE\s+SCHEMA|SET\s+(?:LOCAL\s+)?search_path)\b/i.test(source.replace(/--[^\n]*/g, ''))) {
    throw new Error(`Migration needs manual transaction review: ${name}`)
  }
  const checksum = createHash('sha256').update(source).digest('hex')
  manifest.push({ name, checksum })
  sql += `\n-- ${name}\n${source}\n`
  sql += `INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,${quote(checksum)},${quote(name)},now(),1);\n`
}
const tables = [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map(match => match[1])
sql += tables.map(table => `ALTER TABLE musa."${table}" ENABLE ROW LEVEL SECURITY;`).join('\n') + '\n'
sql += `
-- All application access will go through the authorized backend role, configured separately.
DO $musa_security$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA musa FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA musa FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA musa FROM %I',r);
    END IF;
  END LOOP;
END $musa_security$;
REVOKE ALL ON ALL TABLES IN SCHEMA musa FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA musa FROM PUBLIC;
COMMIT;
SELECT (SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='musa') AS tables,
       (SELECT count(*) FROM musa._prisma_migrations WHERE finished_at IS NOT NULL) AS migrations,
       (SELECT count(*) FROM musa.users) AS users,
       (SELECT count(*) FROM musa.categories) AS categories;
`
const out = path.join(root, 'deployment/fresh-database.sql')
fs.writeFileSync(out, sql)
fs.writeFileSync(path.join(root, 'deployment/fresh-database-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(JSON.stringify({ file: out, migrations: migrations.length, sha256: createHash('sha256').update(sql).digest('hex'), bytes: Buffer.byteLength(sql) }))
