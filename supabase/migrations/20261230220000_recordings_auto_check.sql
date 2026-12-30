-- Class recordings: check Drive every 10 minutes, and show recordings to the right students.
--
-- Deploy the drive-to-youtube function before running this.
-- Undo: supabase/rollbacks/20261230220000_recordings_auto_check.sql

-- Progress of each video, so uploads can carry on and never run twice.
-- Row level security with no policies: only the server can read it.
CREATE TABLE public.recording_uploads (
    drive_file_id    text PRIMARY KEY,
    file_name        text NOT NULL,
    upload_url       text,
    youtube_video_id text,
    failures         integer NOT NULL DEFAULT 0,
    last_error       text,
    locked_until     timestamptz NOT NULL DEFAULT '2000-01-01',
    created_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.recording_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recording_uploads FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.recording_uploads TO service_role;

-- A random password shared by the job below and the function. It never leaves the database.
SELECT vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'recordings_cron_secret');

CREATE FUNCTION public.is_recordings_cron_secret(candidate text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM vault.decrypted_secrets
        WHERE name = 'recordings_cron_secret' AND decrypted_secret = candidate
    );
$$;
REVOKE EXECUTE ON FUNCTION public.is_recordings_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_recordings_cron_secret(text) TO service_role;

-- Students' grades are stored as '11th' and '12th', but recordings were saved as '11' and '12',
-- so no student could see them.
UPDATE public.class_recordings SET grade = grade || 'th' WHERE grade IN ('11', '12');

-- Saved before file names were read properly.
UPDATE public.class_recordings
SET title = 'Accounts Grade 12 — Journal Q1', subject = 'Accounts', grade = '12th'
WHERE youtube_video_id = 'ByjuCY17ACo' AND grade IS NULL;

SELECT cron.schedule(
    'check-class-recordings',
    '*/10 * * * *',
    $$
    SELECT net.http_post(
        url := 'https://tksruuqtzxflgglnljef.supabase.co/functions/v1/drive-to-youtube',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'X-Cron-Secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'recordings_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
    );
    $$
);
