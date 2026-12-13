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

## View and download counters

Each game's page, card and home-page row shows its views (👁) and downloads (cards read them all at once from `GET /api/stats`), kept in `data/stats/counters.json` (`LIBFPV_STATS_DIR`, gitignored; `src/lib/stats.ts`):

```json
{ "rdr2": { "views": 120, "downloads": 31, "files": { "rdr2-fpv.zip": 31 } } }
```

- **A view** is a page load: the page `POST`s `/api/games/<id>/view` from the browser, and shows the counters it answers with.
- **A download** is a request to `/downloads/<id>/<file>`, every game's download link. It counts, then serves a hosted ZIP or redirects to the file on the mod's latest GitHub release. A ranged request that doesn't start at byte 0 (a resumed download) isn't counted again.

On the VPS, `docker-compose.yml` bind-mounts `./data/stats` writable; the container runs as uid 1001, so create it once with `mkdir -p data/stats && sudo chown 1001:1001 data/stats`. If it isn't writable, the counters still work but only in memory (logged once) and reset on restart.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`: lint + build, then SSH as `deploy@hammerill.com`, whose key may only run `/usr/local/bin/deploy-libfpv-web` (as `kyrylo`). That checks the commit out in `~/dockers/docker-libfpv` and runs `docker compose up -d --build`. The container listens on `127.0.0.1:3010`, behind `docker-nginx` (`confs/00-libfpv.com.conf`). The Let's Encrypt cert (`libfpv.com`, `www.libfpv.com`, HTTP-01 webroot) renews from `kyrylo`'s crontab. Manual redeploy on the VPS: `./rebuild.sh`.

## License

GPL-3.0-or-later ([LICENSE](LICENSE)), like libfpv.

These files are taken from Betaflight's OSD font, `default.mcm` from [Betaflight Configurator](https://github.com/betaflight/betaflight-configurator) (`resources/osd/2/default.mcm`, GPL-3.0), the same file as libfpv's `assets/fonts/betaflight-default.mcm`:

- `public/osd-font.png`: the whole font as a 16x16 sprite sheet, made by `scripts/mcm-to-png.py`.
- `public/libfpv-logo.svg`: the logo, the glyphs `LIBFPV` from that font (the same file as libfpv's `docs/img/libfpv-logo.svg`).
- `public/libfpv-icon.svg`, `public/libfpv-icon.png` and the favicon `src/app/icon.png`: the icon, `LIB` over `FPV` in the same glyphs (libfpv's `docs/img/libfpv-icon.*`).

The site's footer says so too. Game names, footage and stills belong to their owners. The mods offered for download have their own licenses, listed in each ZIP and install guide.
