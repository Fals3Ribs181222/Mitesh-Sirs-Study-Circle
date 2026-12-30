# Class Recordings

Sir puts a class video in one Google Drive folder. The website copies it to YouTube and lists it under **Recordings**.

## How it works

1. **Sir uploads a video** to the Drive folder (`DRIVE_FOLDER_ID`).
2. **The website checks the folder every 10 minutes.** A database job, `check-class-recordings`, calls the `drive-to-youtube` function. The "Check for new videos" button does the same check straight away.
3. **The function copies one video per check** to YouTube as **unlisted**. If a big video doesn't finish in one check, the next check carries on where it stopped.
4. **The file name becomes the title, subject, grade and date**, and the video is saved in `class_recordings`.
5. **A teacher adds the video to a playlist.** Students open Recordings, then a playlist. They only see videos of their own grade.

## Naming a video

`Subject Grade Topic Date`, for example `Accounts 12th Journal Q1 2026-05-13.mp4`.

| Part | Accepted |
|---|---|
| Subject | Accounts, Commerce or Economics |
| Grade | `11`, `11th`, `Gr11`, `Grade 11`, `Class 11`, and the same for 12 |
| Topic | Anything |
| Date (optional) | `2026-05-13` or `13-05-2026` |

Spaces, dashes and underscores all work. **Without a grade, students can't see the video.** Renaming the file in Drive after it has been copied changes nothing on the website.

## Google sign-in

The function signs in with `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REFRESH_TOKEN`, stored as Supabase function secrets. The account must be able to read the Drive folder and must own the YouTube channel. While the Google app is in "Testing" mode, the sign-in expires after 7 days, so it must be "In production".

## When a video doesn't appear

- `recording_uploads` has a row for each video the function has tried, with `failures` and `last_error`.
- After 5 failures the automatic check leaves a video alone. The button tries it again.

## Tests

`node --test "supabase/functions/**/*.test.ts"`
