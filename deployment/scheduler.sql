-- Preparation only, on Laís's confirmed project AFTER migration.
-- Prerequisites: pg_cron, pg_net, Vault, schema musa. Verify extensions in production.
-- Vault secrets: musa_api_origin, musa_jobs_secret (at least 32 characters).
-- All schedules remain DISABLED until endpoint/provider validation.
BEGIN;
CREATE OR REPLACE FUNCTION musa.invoke_job(job_name text) RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE origin text; token text; request_id bigint;
BEGIN
  IF job_name NOT IN ('whatsapp','push','templates','holds','reminders','cleanup') THEN
    RAISE EXCEPTION 'Invalid job';
  END IF;
  IF EXISTS (SELECT 1 FROM musa.job_leases WHERE name='musa:' || job_name AND expires_at > CURRENT_TIMESTAMP) THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO origin FROM vault.decrypted_secrets WHERE name='musa_api_origin';
  SELECT decrypted_secret INTO token FROM vault.decrypted_secrets WHERE name='musa_jobs_secret';
  IF origin IS DISTINCT FROM 'https://api.musacasa.com.br' OR token IS NULL OR length(token)<32 THEN
    RAISE EXCEPTION 'Scheduler not configured';
  END IF;
  SELECT net.http_post(
    url := origin || '/api/internal/jobs/' || job_name,
    headers := jsonb_build_object('Authorization','Bearer ' || token,'Content-Type','application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 290000
  ) INTO request_id;
  RETURN request_id;
END $$;
REVOKE ALL ON FUNCTION musa.invoke_job(text) FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('musa-whatsapp', '10 seconds', $job$
  SELECT musa.invoke_job('whatsapp') WHERE EXISTS (
    SELECT 1 FROM musa.conversation_messages WHERE status IN ('pending','queued','processing','sending'))
$job$);
SELECT cron.schedule('musa-push', '15 seconds', $job$
  SELECT musa.invoke_job('push') WHERE EXISTS (
    SELECT 1 FROM musa.platform_notifications WHERE "pushedAt" IS NULL AND attempts<3)
$job$);
SELECT cron.schedule('musa-templates', '30 seconds', $job$
  SELECT musa.invoke_job('templates') WHERE EXISTS (
    SELECT 1 FROM musa.template_dispatches WHERE status IN ('pending','sending'))
$job$);
SELECT cron.schedule('musa-holds', '*/5 * * * *', $job$SELECT musa.invoke_job('holds')$job$);
SELECT cron.schedule('musa-reminders', '*/5 * * * *', $job$
  SELECT musa.invoke_job('reminders') WHERE (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '09:00'
$job$);
SELECT cron.schedule('musa-cleanup', '0 * * * *', $job$SELECT musa.invoke_job('cleanup')$job$);
SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname IN (
  'musa-whatsapp','musa-push','musa-templates','musa-holds','musa-reminders','musa-cleanup');
COMMIT;
