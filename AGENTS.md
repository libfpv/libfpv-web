## Clip posters

Every clip's poster, `public/games/<media>.jpg`, must be the clip's exact first
frame, so the hero carousel doesn't visibly jump from the poster to the video
when a clip starts. Whenever a clip's `.mp4`/`.webm` changes, remake its poster
from the new `.mp4`:

    ffmpeg -y -i public/games/<media>.mp4 -frames:v 1 -q:v 3 public/games/<media>.jpg

If the game sets `heroStart` (in `src/data/games.ts`), the hero starts the clip
at that time, so the poster must be the frame at `heroStart` instead:

    ffmpeg -y -ss <heroStart> -i public/games/<media>.mp4 -frames:v 1 -q:v 3 public/games/<media>.jpg

Remake it whenever `heroStart` changes too. Don't hand-pick a nicer frame.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
