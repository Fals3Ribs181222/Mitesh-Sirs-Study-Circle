// Copies new class videos from the Google Drive folder to YouTube (unlisted) and adds them to class_recordings.
// Runs every 10 minutes from the "check-class-recordings" database job, and when a teacher presses
// "Check for new videos". Each run copies one video. A video too big for one run carries on in the next.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { parseFilename } from './filename.ts';
import { continueUpload, type DriveFile, getAccessToken, GoogleSignInError, listVideos, startUpload } from './google.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const LOCK_MINUTES = 8; // longer than a function can run, so two runs never copy the same video
const MAX_FAILURES = 5; // then wait for a teacher to press the button

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: Record<string, unknown>): Response {
    return Response.json(body, { status, headers: corsHeaders });
}

/** Who is calling: the database job, a teacher or admin, or nobody we allow. */
async function getCaller(req: Request): Promise<'job' | 'teacher' | null> {
    const cronSecret = req.headers.get('X-Cron-Secret');
    if (cronSecret) {
        const { data } = await db.rpc('is_recordings_cron_secret', { candidate: cronSecret });
        return data === true ? 'job' : null;
    }
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return null;
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return null;
    const { data } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
    return data?.role === 'teacher' || data?.role === 'admin' ? 'teacher' : null;
}

/** Videos that still need copying: ones never tried first, then the least recently tried. */
async function findWaiting(videos: DriveFile[], maxFailures: number): Promise<DriveFile[]> {
    const [saved, uploads] = await Promise.all([
        db.from('class_recordings').select('drive_file_id').not('drive_file_id', 'is', null),
        db.from('recording_uploads').select('drive_file_id, failures, locked_until'),
    ]);
    if (saved.error) throw saved.error;
    if (uploads.error) throw uploads.error;

    const done = new Set(saved.data.map((r) => r.drive_file_id));
    const tried = new Map(uploads.data.map((u) => [u.drive_file_id, u]));
    const lastTried = (v: DriveFile) => Date.parse(tried.get(v.id)?.locked_until ?? '') || 0;
    return videos
        .filter((v) => Number(v.size) > 0 && !done.has(v.id) && (tried.get(v.id)?.failures ?? 0) < maxFailures)
        .sort((a, b) => lastTried(a) - lastTried(b));
}

/** Reserves a video for this run. Returns its upload record, or null if another run has it. */
async function lock(video: DriveFile) {
    const added = await db.from('recording_uploads')
        .upsert({ drive_file_id: video.id, file_name: video.name }, { onConflict: 'drive_file_id', ignoreDuplicates: true });
    if (added.error) throw added.error;
    const now = Date.now();
    const { data, error } = await db.from('recording_uploads')
        .update({ locked_until: new Date(now + LOCK_MINUTES * 60_000).toISOString() })
        .eq('drive_file_id', video.id)
        .lt('locked_until', new Date(now).toISOString())
        .select()
        .maybeSingle();
    if (error) throw error;
    return data;
}

async function saveProgress(video: DriveFile, values: Record<string, unknown>) {
    const { error } = await db.from('recording_uploads').update(values).eq('drive_file_id', video.id);
    if (error) throw error;
}

async function copyVideo(video: DriveFile, accessToken: string, upload: { failures: number; upload_url: string | null; youtube_video_id: string | null }) {
    const { title, subject, grade, recordedAt } = parseFilename(video.name);
    try {
        let videoId = upload.youtube_video_id;
        if (!videoId) {
            let uploadUrl = upload.upload_url;
            if (!uploadUrl) {
                const description = ['Class recording', subject, grade && `Grade ${grade}`, recordedAt].filter(Boolean).join(' · ');
                uploadUrl = await startUpload(accessToken, video, title, description);
                await saveProgress(video, { upload_url: uploadUrl });
            }
            videoId = await continueUpload(accessToken, video, uploadUrl);
            if (!videoId) {
                await saveProgress(video, { upload_url: null });
                throw new Error('The YouTube upload expired and will start again');
            }
            await saveProgress(video, { youtube_video_id: videoId });
        }

        const { error } = await db.from('class_recordings').insert({
            title,
            subject,
            grade,
            youtube_video_id: videoId,
            drive_file_id: video.id,
            recorded_at: recordedAt,
        });
        if (error) throw error;
        await saveProgress(video, { failures: 0, last_error: null });
        console.log(`drive-to-youtube: saved "${title}" (${videoId})`);
    } catch (err) {
        const message = (err as Error).message;
        console.error(`drive-to-youtube: "${video.name}" failed:`, message);
        await saveProgress(video, {
            failures: upload.failures + 1,
            last_error: message,
            locked_until: new Date().toISOString(),
        });
    }
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
    const caller = await getCaller(req);
    if (!caller) return reply(403, { error: 'Not allowed' });

    try {
        const accessToken = await getAccessToken(
            Deno.env.get('GOOGLE_CLIENT_ID')!,
            Deno.env.get('GOOGLE_CLIENT_SECRET')!,
            Deno.env.get('GOOGLE_REFRESH_TOKEN')!,
        );
        const videos = await listVideos(accessToken, Deno.env.get('DRIVE_FOLDER_ID')!);
        const waiting = await findWaiting(videos, caller === 'teacher' ? Infinity : MAX_FAILURES);

        for (const video of waiting) {
            const upload = await lock(video);
            if (!upload) continue;
            // Reply now and copy in the background, because a video can take minutes.
            EdgeRuntime.waitUntil(copyVideo(video, accessToken, upload));
            break;
        }
        return reply(200, { waiting: waiting.length });
    } catch (err) {
        console.error('drive-to-youtube error:', err);
        if (err instanceof GoogleSignInError) {
            return reply(502, { error: 'The website has lost its Google sign-in, so it can\'t see the Drive folder.' });
        }
        return reply(500, { error: 'Could not check Google Drive. Please try again later.' });
    }
});
