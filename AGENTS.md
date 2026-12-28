## Node: `nvm use` first

Run `nvm use` in this folder before any `node`, `npm` or `npx` command: it picks
the version in `.nvmrc`. An agent's shell keeps nothing between commands, so put
it in the same one (`nvm use && npm run test:layout`). On another version, such
as a Node 27 alpha, the dev server answers every page with
`headers.hasOwnProperty is not a function`, and the layout test times out
waiting for it.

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

## Fits every screen

Every page, in every language, must fit every screen from a 320px phone to a
wide desktop: no text, button or link may run past the screen's edge or be cut
off by its box. Text wraps onto a new line; it never pushes the page wider.

- Long unbreakable text in running text (file names, hashes, URLs, code)
  wraps: `[overflow-wrap:anywhere]`. Keep a size or a short unit together with
  `whitespace-nowrap` ("10 MB", not "10" / "MB").
- `Button` wraps its label onto a new line (it has `min-h-*`, not a fixed
  height): don't give it `whitespace-nowrap` or a fixed `h-*`. Where a button
  holds a file name (the install page's downloads), the name goes in
  `<span className="truncate">` so it ends in "…" instead, with the full name in
  the button's `title`; the size next to it stays whole.
- A `grid` with one column on phones says so: `grid grid-cols-1 sm:grid-cols-2`,
  never a bare `grid`. A bare grid sizes its column to its widest content (a
  `truncate`d hash), and the whole section gets wider than the phone.
- A flex row whose items can't all fit on a phone wraps (`flex-wrap`), or its
  text item has `min-w-0` so it can shrink and wrap.
- Elsewhere, `truncate` only for secondary text whose full value is shown
  elsewhere or in a `title` (the SHA-256 on the download card).
- Nothing gets a fixed width that ignores the screen: use `max-w-*` with
  `w-full`, or let it size itself.
- Something that is meant to run past its box (the supporters ticker) is
  marked `data-layout-clip`.
- French and Ukrainian strings are often longer than English: check them, not
  only `en`.

`npm run test:layout` (tests/layout.spec.ts, Playwright) opens every page in
every locale at 320, 375, 430, 768, 1280 and 1920px wide, and fails on any
text or control past the screen or cut off by a box, naming the element. It
reuses a running `npm run dev` on `PORT` (default 3000) or starts one; CI runs
it on the production build before deploying. Run it after changing the UI; a
new page outside /games/<id> goes in its list. For visual design work use the
`frontend-design` skill (the plugin is enabled in `.claude/settings.json`).

## Wording: "a radio", never "your own radio"

Never write "your own radio" (or "your own transmitter"), nor a title that
stresses that the player owns one ("Your radio, your gamepad"): write "a radio".
The same goes for the translations ("une radio", not "votre propre radio";
"апаратура", not "ваша власна апаратура"). Other "your own X" is fine where the
ownership is the point ("your own driving"), and so is a plain "your radio" in
instructions.

## Editing this file

Everything between `<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->` (and any other `BEGIN:nextjs-*` block) is
written by Next.js: `next dev` and `next build` replace it, and anything added
inside it is lost. Add or change rules only outside those markers, above them.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
