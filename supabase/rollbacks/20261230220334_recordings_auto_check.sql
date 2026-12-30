-- Undoes 20261230220334_recordings_auto_check.sql.
-- The corrected grades and title on old recordings are kept: undoing them would hide the videos from students again.
SELECT cron.unschedule('check-class-recordings');
DROP FUNCTION public.is_recordings_cron_secret(text);
DELETE FROM vault.secrets WHERE name = 'recordings_cron_secret';
DROP TABLE public.recording_uploads;
