-- Review before applying: backend access for the Vercel API, only in schema musa.
-- Does not create a password. Enable LOGIN and set a random password through a
-- secure credential workflow after approval. Do not paste passwords into Git/chat.
BEGIN;
CREATE ROLE musa_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT CONNECT ON DATABASE postgres TO musa_runtime;
GRANT USAGE ON SCHEMA musa TO musa_runtime;
DO $runtime$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_catalog.pg_tables
    WHERE schemaname='musa' AND tablename <> '_prisma_migrations'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON musa.%I TO musa_runtime',t.tablename);
    EXECUTE format('CREATE POLICY musa_backend ON musa.%I FOR ALL TO musa_runtime USING (true) WITH CHECK (true)',t.tablename);
  END LOOP;
END $runtime$;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA musa TO musa_runtime;
REVOKE CREATE ON SCHEMA musa FROM musa_runtime;
COMMIT;
-- New migrations must explicitly grant access and add RLS policies for any new
-- application tables. This role cannot alter schemas, roles, auth or storage.
