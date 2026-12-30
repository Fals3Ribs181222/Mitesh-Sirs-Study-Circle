// Calls to Google: sign in, list the Drive folder, and copy a video to YouTube.

export interface DriveFile {
    id: string;
    name: string;
    mimeType: string;
    size: string;
    createdTime: string;
}

export class GoogleSignInError extends Error {}

async function fail(what: string, res: Response): Promise<never> {
    throw new Error(`${what} (${res.status}): ${(await res.text()).slice(0, 500)}`);
}

export async function getAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
        }),
    });
    if (!res.ok) {
        const text = await res.text();
        if (text.includes('invalid_grant')) throw new GoogleSignInError(`Google sign-in expired: ${text}`);
        throw new Error(`Google sign-in failed (${res.status}): ${text}`);
    }
    return (await res.json()).access_token;
}

/** Every video in the folder, oldest first. */
export async function listVideos(accessToken: string, folderId: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
        const url = new URL('https://www.googleapis.com/drive/v3/files');
        url.searchParams.set('q', `'${folderId}' in parents and mimeType contains 'video/' and trashed = false`);
        url.searchParams.set('orderBy', 'createdTime');
        url.searchParams.set('pageSize', '1000');
        url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,createdTime)');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!res.ok) await fail('Drive list error', res);
        const page = await res.json();
        files.push(...(page.files ?? []));
        pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
}

/** Opens a YouTube upload. The returned address stays valid for days, so a cut-off upload can carry on. */
export async function startUpload(
    accessToken: string,
    file: DriveFile,
    title: string,
    description: string,
): Promise<string> {
    const res = await fetch(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'X-Upload-Content-Type': file.mimeType,
                'X-Upload-Content-Length': file.size,
            },
            body: JSON.stringify({
                snippet: { title, description, categoryId: '27' }, // Education
                status: { privacyStatus: 'unlisted' },
            }),
        },
    );
    if (!res.ok) await fail('YouTube start upload error', res);
    await res.body?.cancel();
    const uploadUrl = res.headers.get('Location');
    if (!uploadUrl) throw new Error('YouTube did not return an upload address');
    return uploadUrl;
}

/**
 * Asks YouTube how much of the video it already has.
 * Returns the finished video's ID, the byte to carry on from, or 'expired'.
 */
async function getProgress(uploadUrl: string, size: number): Promise<{ videoId: string } | { offset: number } | 'expired'> {
    const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes */${size}` },
        redirect: 'manual', // YouTube uses status 308 for "not finished yet"
    });
    if (res.ok) return { videoId: (await res.json()).id };
    if (res.status === 308) {
        await res.body?.cancel();
        const lastByte = res.headers.get('Range')?.match(/-(\d+)$/)?.[1];
        return { offset: lastByte ? Number(lastByte) + 1 : 0 };
    }
    if (res.status === 404 || res.status === 410) {
        await res.body?.cancel();
        return 'expired';
    }
    return fail('YouTube upload status error', res);
}

/** Streams the rest of the video from Drive to YouTube. Returns the video ID, or null if the upload address expired. */
export async function continueUpload(accessToken: string, file: DriveFile, uploadUrl: string): Promise<string | null> {
    const size = Number(file.size);
    const progress = await getProgress(uploadUrl, size);
    if (progress === 'expired') return null;
    if ('videoId' in progress) return progress.videoId;

    const { offset } = progress;
    const source = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(offset ? { Range: `bytes=${offset}-` } : {}),
        },
    });
    if (!source.ok) await fail('Drive download error', source);
    if (offset && source.status !== 206) {
        await source.body?.cancel();
        throw new Error('Drive did not resume the download');
    }

    const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
            'Content-Type': file.mimeType,
            'Content-Length': String(size - offset),
            'Content-Range': `bytes ${offset}-${size - 1}/${size}`,
        },
        body: source.body,
        redirect: 'manual',
    });
    if (!res.ok) await fail('YouTube upload error', res);
    const videoId = (await res.json()).id;
    if (!videoId) throw new Error('YouTube did not return a video ID');
    return videoId;
}
