# libfpv-web

The website for [libfpv](https://github.com/hammerill/libfpv): compatible games, features, docs links and support.

Next.js 14 (App Router) + Tailwind CSS, same stack and look as hammerill.com.

Node 24 LTS (`.nvmrc`; Next.js 16 needs 20.9+, and Node 27 prereleases break it):

```sh
nvm install && nvm use
npm install
npm run dev      # http://localhost:3000
```

- Links (GitHub, docs, etc.): `src/config.ts`.
- Languages: English, French, Ukrainian, with [next-intl](https://next-intl.dev) as on hammerill.com. All text lives in `dicts/<locale>.json` (`<nbsp></nbsp>` is a non-breaking space, `<b>` is bold); the components only hold structure. The URL never carries the locale: the proxy (`src/proxy.ts`, Next.js 16's name for middleware) picks it from the `NEXT_LOCALE` cookie, set by the language switcher in the header, then from `Accept-Language`, and rewrites to `src/app/[locale]` internally. `/fr` and the like redirect to `/` and set the cookie. To add a language: a new `dicts/<locale>.json` and an entry in `src/navigation.ts`.
- Game pages: `/games` lists them, `/games/<id>` is each game's page (`id` is the mod's code without `-fpv`): downloads, web build, gallery, requirements, keys. Downloads come from the mod's latest GitHub release via `src/lib/releases.ts`; the files are each game's `downloads` in `src/data/games.ts`. Gallery stills go in `public/gallery/<id>/`, listed in the game's `gallery`: 800x600 (4:3), centre-cropped from a 1080p recording, from across the whole run rather than its first seconds (`ffmpeg -ss T -i in.mp4 -frames:v 1 -vf "crop=ih*4/3:ih,scale=800:600:flags=lanczos" -q:v 3 N.jpg`).
- Games: `src/data/games.ts` (text in `dicts/*.json` under `gameData.<id>`). Each game's clip lives in `public/games/<media>.{webm,mp4,jpg}`, made from the mod's GIF. Every clip is 4:3, 640x480 (`MEDIA_ASPECT`): a 16:9 recording is cropped to its centre, where libfpv's OSD is (add `crop=ih*4/3:ih` to the filters below). On wide screens the home hero shows the clip whole in the middle over a blurred copy of itself; on phones it fills the screen:

```sh
ffmpeg -i in.gif -movflags +faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 22 -preset slow -an public/games/NAME.mp4
ffmpeg -i in.gif -c:v libvpx-vp9 -crf 34 -b:v 0 -an -pix_fmt yuv420p public/games/NAME.webm
ffmpeg -ss 1.5 -i in.gif -frames:v 1 -q:v 3 public/games/NAME.jpg
```

From a video instead of a GIF, the clip can be sharper at the same size (BeamNG's: the first 30 s of a 4:3 recording, 640x480 at 30 fps, two-pass to about 1000k for H.264 and 750k for VP9, ~3-4 MB each).

Then run `scripts/make-bg-clips.sh` (or `scripts/make-bg-clips.sh NAME` to remake one): it makes `NAME-bg.{webm,mp4}`, the copy the backdrops play (home hero, game page headers), with their saturation and slight blur baked in. As CSS filters on a full-screen video they cost a full-screen pass on every frame, which slows 4K screens down.

## Hosted downloads

A game with `hosted: true` in `src/data/games.ts` (RDR2, BeamNG.drive) is distributed only here, not on GitHub. Its release pipeline uploads three files to `<LIBFPV_DOWNLOADS_DIR>/<id>/` (`src/lib/downloads.ts`): the ZIP, `INSTALL.md` and `release.json` (build number, date, mod and libfpv commits, libfpv version, size and SHA-256 of each file). The game's page shows that build, `/games/<id>/install` renders the guide (Markdown, English only, no raw HTML), and the ZIP is at `/downloads/<id>/<file>`. Both pages read the files on every request, so a new build shows without redeploying the site.

A game with `runtime: true` is a Windows split build that ships only `libfpv.dll`: its players install the **libfpv runtime** first. Both pages show the runtime's installer (cyan, the `rt` color) just above the mod's files, from the newest libfpv GitHub release that has one (`src/lib/runtime.ts`, `src/components/runtime-download.tsx`), with "needs X.Y.Z or newer" from `release.json`'s `libfpv_version`. That link goes straight to GitHub and isn't counted.

- **Locally:** `LIBFPV_DOWNLOADS_DIR` defaults to `data/downloads` (gitignored). Put a build there, for example with rdr2-fpv's `tools/package.sh data/downloads/rdr2`; `npm run dev` then serves the ZIP through `src/app/downloads`.
- **On the VPS:** the folder is `/srv/www/libfpv-downloads` (`LIBFPV_DOWNLOADS` in `~/dockers/docker-libfpv/.env`), mounted read-only into the container. nginx proxies `/downloads/` to the app like any other path, so every download is counted (see below). Each game's pipeline has its own SSH key for `deploy`, pinned to `rrsync -wo /srv/www/libfpv-downloads/<id>`: it can write that one folder and nothing else.

## Builds from your ROM

A game with `romBuild` in `src/data/games.ts` (Super Mario 64: a download would contain the game's assets) is built for each player from their own ROM. `/games/<id>/build` (`src/components/rom-builder.tsx`) takes the ROM and a system (Windows, macOS, Linux, PS Vita), checks the ROM in the browser before uploading it (`src/lib/rom.ts`: .z64, .n64 and .v64 are all accepted; the Japanese and European versions and archives are named as such), and follows the build to its download. The site only keeps the jobs (`src/lib/builds.ts`, which describes the protocol); a worker builds them: the mod's `romBuild.workflow` on GitHub Actions (sm64ex-fpv's `.github/workflows/rom-build.yml` and `tools/rom-build/`).

- Only one exact ROM is accepted, so every player's package for a system is identical. The site keeps the last one of each system and gives it right away while it is current: built from the commits the workflow would build now (the mod's `romBuild.ref` and libfpv's `romBuild.libfpv`, asked from GitHub at most every 5 minutes) and under a week old (`LIBFPV_BUILDS_CACHE_HOURS`; `LIBFPV_BUILDS_CACHE=0` turns it off). The player still brings the ROM, which then isn't stored at all. A player asking while the same package is being built follows that build instead of starting another. Neither counts against the limits below.
- The ROM is deleted as soon as its build ends, and the package 24 hours later (`LIBFPV_BUILDS_KEEP_HOURS`). A job nobody picks up in 30 minutes, or whose worker goes quiet for 45, fails by itself.
- The page's URL holds the build as `#<id>.<key>`: the worker (and the public GitHub run) only ever sees the id, and the status and download need the key too. Builds count as the game's downloads.
- Limits: 4 builds an hour per visitor (`LIBFPV_BUILDS_PER_HOUR`, by nginx's `X-Real-IP`), 8 jobs waiting or building at once (`LIBFPV_BUILDS_MAX_ACTIVE`).
- Jobs live in `LIBFPV_BUILDS_DIR`, default `data/builds` (gitignored), the cache in its `cache/`. A local worker's cache only goes by age: delete `data/builds/cache` after changing the mod to get a fresh build.

| Variable | |
|---|---|
| `LIBFPV_BUILDS_DISPATCH` | `github` (production) or `command` (local testing). Unset: the page says building is offline |
| `LIBFPV_BUILDS_SECRET` | The workers' shared secret, 16 characters or more (`openssl rand -hex 32`). GitHub's copy is the mod's `ROM_BUILD_SECRET` repository secret |
| `LIBFPV_BUILDS_GITHUB_TOKEN` | `github`: a fine-grained token with **Actions: read and write** on the mod's repository only, to dispatch the workflow |
| `LIBFPV_BUILDS_GITHUB_REF` | `github`: the branch to run the workflow from (default: the game's `romBuild.ref`) |
| `LIBFPV_BUILDS_COMMAND` | `command`: what to run for each job, with `BUILD_SERVER`, `BUILD_JOB`, `BUILD_PLATFORM` and `BUILD_SECRET` in its environment |
| `LIBFPV_BUILDS_SERVER` | The address workers call back (default: `https://libfpv.com`, or `http://127.0.0.1:$PORT` for `command`) |

**Testing locally**, with sm64ex-fpv checked out next to this repo (see its `tools/rom-build/README.md` for the toolchains):

```sh
export LIBFPV_BUILDS_DISPATCH=command LIBFPV_BUILDS_SECRET=local-test-secret-0123456789
# the whole protocol without compiling anything (uploads a dummy file):
export LIBFPV_BUILDS_COMMAND="BUILD_FAKE=1 ../sm64ex-fpv/tools/rom-build/local-worker.sh"
# or real builds with this machine's toolchains (Windows and Vita cross-compile from Linux/WSL):
export LIBFPV_BUILDS_COMMAND="../sm64ex-fpv/tools/rom-build/local-worker.sh"
npm run dev   # then open http://localhost:3000/games/sm64/build
```

Each local job's output goes to `data/builds/<id>/worker.log`. To try the real GitHub workflow against a local site, expose it (e.g. `cloudflared tunnel --url http://localhost:3000`) and set `LIBFPV_BUILDS_DISPATCH=github`, the token, and `LIBFPV_BUILDS_SERVER` to the tunnel's address; the workflow must be on the mod's default branch.

**On the VPS:** set `LIBFPV_BUILDS_DISPATCH=github`, `LIBFPV_BUILDS_SECRET` and `LIBFPV_BUILDS_GITHUB_TOKEN` in `~/dockers/docker-libfpv/.env`, create the builds folder once (`mkdir -p data/builds && sudo chown 1001:1001 data/builds`, before deploying: compose refuses a missing bind source), and let nginx take the uploads on `/api/builds` (`client_max_body_size 16m` for the ROM, `512m` for `/api/builds/<id>/artifact`, with `proxy_request_buffering off` there) and pass `X-Real-IP`.

## View and download counters

Each game's page, card and home-page row shows its views (👁) and downloads (cards read them all at once from `GET /api/stats`), kept in `data/stats/counters.json` (`LIBFPV_STATS_DIR`, gitignored; `src/lib/stats.ts`):

```json
{ "rdr2": { "views": 120, "downloads": 31, "files": { "rdr2-fpv.zip": 31 } } }
```

- **A view** is a page load: the page `POST`s `/api/games/<id>/view` from the browser, and shows the counters it answers with.
- **A download** is a request to `/downloads/<id>/<file>`, every game's download link. It counts, then serves a hosted ZIP or redirects to the file on the mod's latest GitHub release. A ranged request that doesn't start at byte 0 (a resumed download) isn't counted again.

On the VPS, `docker-compose.yml` bind-mounts `./data/stats` writable; the container runs as uid 1001, so create it once with `mkdir -p data/stats && sudo chown 1001:1001 data/stats`. If it isn't writable, the counters still work but only in memory (logged once) and reset on restart.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`: lint + build, then SSH as `deploy@hammerill.com`, whose key may only run `/usr/local/bin/deploy-libfpv-web` (as `kyrylo`). Some runners can't reach the VPS, so each SSH try is a separate job on a new runner (up to 7). That checks the commit out in `~/dockers/docker-libfpv` and runs `docker compose up -d --build`. The container listens on `127.0.0.1:3010`, behind `docker-nginx` (`confs/00-libfpv.com.conf`). The Let's Encrypt cert (`libfpv.com`, `www.libfpv.com`, HTTP-01 webroot) renews from `kyrylo`'s crontab. Manual redeploy on the VPS: `./rebuild.sh`.

## License

GPL-3.0-or-later ([LICENSE](LICENSE)), like libfpv.

These files are taken from Betaflight's OSD font, `default.mcm` from [Betaflight Configurator](https://github.com/betaflight/betaflight-configurator) (`resources/osd/2/default.mcm`, GPL-3.0), the same file as libfpv's `assets/fonts/betaflight-default.mcm`:

- `public/osd-font.png`: the whole font as a 16x16 sprite sheet, made by `scripts/mcm-to-png.py`.
- `public/libfpv-logo.svg`: the logo, the glyphs `LIBFPV` from that font (the same file as libfpv's `docs/img/libfpv-logo.svg`).
- `public/libfpv-icon.svg`, `public/libfpv-icon.png` and the favicon `src/app/icon.png`: the icon, `LIB` over `FPV` in the same glyphs (libfpv's `docs/img/libfpv-icon.*`).

The site's footer says so too. Game names, footage and stills belong to their owners. The mods offered for download have their own licenses, listed in each ZIP and install guide.
