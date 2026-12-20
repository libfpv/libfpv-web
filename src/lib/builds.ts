import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, openSync } from "node:fs";
import { copyFile, link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { once } from "node:events";
import path from "node:path";
import { Readable } from "node:stream";

import { getGame, type BuildPlatform, type Game } from "@/data/games";

/**
 * Builds from the player's own ROM (games with `romBuild`, /games/<id>/build).
 *
 * The site only keeps the jobs; a worker builds. A job goes:
 *
 *   1. POST /api/builds: the page uploads the ROM (checked here: lib/rom.ts)
 *      and the system. The job gets two random strings: its `id`, which the
 *      worker gets, and its `key`, which only the player gets (in the page's
 *      #<id>.<key>): status and download need both, so the id alone (shown to
 *      the worker, in a GitHub run) never gives the build away.
 *   2. The job is dispatched (LIBFPV_BUILDS_DISPATCH): "github" runs the mod's
 *      `romBuild.workflow` with workflow_dispatch, "command" runs
 *      LIBFPV_BUILDS_COMMAND on this machine (local testing). Either way the
 *      worker gets BUILD_SERVER, BUILD_JOB, BUILD_PLATFORM and BUILD_SECRET.
 *   3. The worker, authenticated with LIBFPV_BUILDS_SECRET, reports its steps
 *      (POST .../status), fetches the ROM (GET .../rom) and uploads the
 *      package (PUT .../artifact), which makes the job done.
 *   4. The player's page polls GET /api/builds/<id>?key=... and downloads
 *      GET /api/builds/<id>/download?key=...
 *
 * Only one exact ROM is accepted, so every player's package for a system is
 * the same, byte for byte, for a given mod and libfpv commit. The site keeps
 * the last one of each system (the cache) and, while it is current, gives it
 * right away instead of building: the job is done as soon as it is created,
 * and the ROM is never stored. "Current" means built from the commits the
 * workflow would build now (asked from GitHub, at most every few minutes), and
 * at most LIBFPV_BUILDS_CACHE_HOURS old; a local worker's ("command") only
 * goes by age. LIBFPV_BUILDS_CACHE=0 turns the cache off. A player who asks
 * while the same package is already being built follows that build (`follows`)
 * instead of starting another, and gets its package when it is done.
 *
 * The ROM is deleted as soon as the job ends (done or failed). A job that
 * waits or stalls too long fails by itself. A finished job and its package are
 * deleted LIBFPV_BUILDS_KEEP_HOURS after it ended.
 *
 * Everything lives in <dir>/<id>/ (job.json, rom.z64, out/<package>, and
 * worker.log for local workers), and the cache in <dir>/cache/<game>-<platform>/
 * (meta.json and the package, named by its SHA-256). Packages are hard links
 * where they can be, so a cached package costs no copy. <dir> is LIBFPV_BUILDS_DIR, default
 * ./data/builds (gitignored); in the container it's a writable bind mount
 * (docker-compose.yml). There is one server process, so the jobs are kept in
 * memory and written through to disk.
 */

export type BuildState = "queued" | "building" | "done" | "failed";

/** The worker's steps, in order (the page names each); "setup" is a failure before build.sh ran. */
export const BUILD_STEPS = ["start", "rom", "libfpv", "game", "package", "upload", "setup"] as const;
export type BuildStep = (typeof BUILD_STEPS)[number];

/** Why a job failed: the worker said so ("build", with `detail`), nobody answered in time, or it couldn't be dispatched. */
export type FailReason = "build" | "timeout";

export type Job = {
  id: string;
  key: string;
  game: string;
  platform: BuildPlatform;
  state: BuildState;
  step?: BuildStep;
  reason?: FailReason;
  /** The worker's own words on a failure (English). */
  detail?: string;
  /** The worker's log (a GitHub Actions run). */
  runUrl?: string;
  /** The GitHub Actions run's API address, to notice a run that died without a word (see checkRun). */
  runApi?: string;
  created: number;
  updated: number;
  finished?: number;
  file?: { name: string; size: number; sha256: string };
  /** The mod's and libfpv's commits the package was built from (reported by the worker). */
  commits?: Commits;
  /** Served from the cache, without a build. */
  cached?: boolean;
  /** Waits for this other job's build of the same package instead of starting its own. */
  follows?: string;
};

export type Commits = { mod: string; libfpv: string };

/** What the player's page gets: `shared` when it follows someone else's build. */
export type PublicJob = Omit<Job, "key" | "follows" | "runApi"> & { shared?: boolean; expires?: number; now: number };

export class BuildError extends Error {
  constructor(
    /** Sent to the page, which names it: "offline", "rate", "busy", "dispatch", "bad", "rom:<reason>". */
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}

const MIN = 60_000;

function int(name: string, fallback: number) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

const config = () => ({
  dispatch: process.env.LIBFPV_BUILDS_DISPATCH,
  secret: process.env.LIBFPV_BUILDS_SECRET ?? "",
  /** Builds a visitor may start per hour. */
  perHour: int("LIBFPV_BUILDS_PER_HOUR", 4),
  /** Jobs waiting or building at once, for everyone. */
  maxActive: int("LIBFPV_BUILDS_MAX_ACTIVE", 8),
  keepMs: int("LIBFPV_BUILDS_KEEP_HOURS", 24) * 60 * MIN,
  /** Nobody picked the job up. */
  queueMs: 30 * MIN,
  /** No word from the worker. */
  stallMs: 45 * MIN,
  /** The whole build. */
  maxBuildMs: 100 * MIN,
  maxArtifact: 512 * 1024 * 1024,
  cache: process.env.LIBFPV_BUILDS_CACHE !== "0",
  cacheMs: int("LIBFPV_BUILDS_CACHE_HOURS", 24 * 7) * 60 * MIN,
});

/** Whether this server can build at all (the page says so otherwise). */
export function buildsEnabled() {
  const c = config();
  const worker =
    (c.dispatch === "github" && Boolean(process.env.LIBFPV_BUILDS_GITHUB_TOKEN)) ||
    (c.dispatch === "command" && Boolean(process.env.LIBFPV_BUILDS_COMMAND));
  return worker && c.secret.length >= 16;
}

function root() {
  return path.resolve(/* turbopackIgnore: true */ process.env.LIBFPV_BUILDS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "builds"));
}

const ID = /^[A-Za-z0-9_-]{16}$/;
const jobDir = (id: string) => {
  if (!ID.test(id)) throw new Error(`bad job id ${id}`);
  return path.join(/* turbopackIgnore: true */ root(), id);
};
const romFile = (id: string) => path.join(/* turbopackIgnore: true */ jobDir(id), "rom.z64");
const outDir = (id: string) => path.join(/* turbopackIgnore: true */ jobDir(id), "out");

export const isJobId = (id: string) => ID.test(id);

type Store = {
  jobs: Map<string, Job>;
  loaded: Promise<void> | null;
  locks: Map<string, Promise<unknown>>;
  /** When each job's GitHub run was last looked at. */
  runChecks: Map<string, number>;
  /** Start times of each visitor's builds in the last hour. */
  starts: Map<string, number[]>;
  lastSweep: number;
  /** The commits a build would use now, per game, and when GitHub was asked. */
  heads: Map<string, { at: number; commits: Commits | null }>;
};

// Route handlers may each get their own copy of this module: share one store.
const g = globalThis as typeof globalThis & { __libfpvBuilds?: Store };
const store: Store = (g.__libfpvBuilds ??= { jobs: new Map(), loaded: null, locks: new Map(), runChecks: new Map(), starts: new Map(), lastSweep: 0, heads: new Map() });

function isJob(j: unknown): j is Job {
  const o = j as Job;
  return Boolean(o && typeof o === "object" && ID.test(o.id) && typeof o.key === "string" && typeof o.created === "number");
}

function load() {
  store.loaded ??= (async () => {
    let names: string[] = [];
    try {
      names = await readdir(root());
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("builds: can't read the builds folder:", e);
    }
    for (const name of names) {
      if (!ID.test(name)) continue;
      try {
        const job = JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ jobDir(name), "job.json"), "utf8"));
        if (isJob(job) && job.id === name) store.jobs.set(name, job);
      } catch {
        // a folder without a readable job.json is removed by the sweep
        store.jobs.delete(name);
      }
    }
  })();
  return store.loaded;
}

/** Runs fn alone for this job: updates of one job never interleave. */
function locked<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (store.locks.get(id) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  store.locks.set(id, tail);
  void tail.then(() => store.locks.get(id) === tail && store.locks.delete(id));
  return run;
}

async function save(job: Job) {
  job.updated = Date.now();
  const file = path.join(/* turbopackIgnore: true */ jobDir(job.id), "job.json");
  await writeFile(`${file}.tmp`, JSON.stringify(job, null, 2) + "\n");
  await rename(`${file}.tmp`, file);
}

const terminal = (job: Job) => job.state === "done" || job.state === "failed";

/** Ends the job; the ROM goes as soon as it does. */
async function end(job: Job, patch: Partial<Job>) {
  Object.assign(job, patch, { finished: Date.now() });
  await rm(romFile(job.id), { force: true });
  await save(job);
}

/** Fails a job nobody picked up, or whose worker went quiet or took too long. */
async function checkTimeouts(job: Job) {
  if (terminal(job) || job.follows) return;
  const c = config();
  const now = Date.now();
  const late =
    (job.state === "queued" && now - job.created > c.queueMs) ||
    (job.state === "building" && (now - job.updated > c.stallMs || now - job.created > c.maxBuildMs));
  if (late) await locked(job.id, async () => !terminal(job) && end(job, { state: "failed", reason: "timeout" }));
  else await checkRun(job);
}

/**
 * A GitHub run that ends without a word to the site (its runner image is gone,
 * it was cancelled while queued, ...) would leave its job, and every job
 * following it, waiting for the timeouts. So once the worker has been quiet
 * for 2 minutes, ask GitHub (at most every minute): a run that has ended
 * while its job hasn't died without reporting.
 */
async function checkRun(job: Job) {
  if (terminal(job) || job.follows || !job.runApi?.startsWith("https://api.github.com/")) return;
  const now = Date.now();
  if (now - job.updated < 2 * MIN || now - (store.runChecks.get(job.id) ?? 0) < MIN) return;
  store.runChecks.set(job.id, now);
  let run: { status?: string; conclusion?: string | null };
  try {
    const res = await fetch(job.runApi, { headers: githubHeaders(), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return;
    run = await res.json();
  } catch {
    return;
  }
  if (run.status !== "completed") return;
  await locked(job.id, async () => {
    if (!terminal(job)) await end(job, { state: "failed", reason: "build", detail: `The GitHub run ended (${run.conclusion ?? "no conclusion"}) without reporting to the site.` });
  });
  store.runChecks.delete(job.id);
}

/** At most every few minutes: timeouts, and finished jobs past their time are deleted. */
async function sweep() {
  const now = Date.now();
  if (now - store.lastSweep < 5 * MIN) return;
  store.lastSweep = now;
  const { keepMs } = config();
  for (const job of [...store.jobs.values()]) await follow(job);
  for (const job of [...store.jobs.values()]) {
    await checkTimeouts(job);
    if (terminal(job) && now - (job.finished ?? job.updated) > keepMs) {
      store.jobs.delete(job.id);
      await rm(jobDir(job.id), { recursive: true, force: true });
    }
  }
  // leftovers: folders of jobs that are no longer known
  let names: string[] = [];
  try {
    names = await readdir(root());
  } catch {
    return;
  }
  for (const name of names) {
    if (!ID.test(name) || store.jobs.has(name)) continue;
    const s = await stat(jobDir(name)).catch(() => null);
    if (s && now - s.mtimeMs > keepMs) await rm(jobDir(name), { recursive: true, force: true });
  }
  await sweepCache();
}

async function ready() {
  await load();
  await sweep();
}

async function find(id: string) {
  await ready();
  if (!ID.test(id)) return null;
  const job = store.jobs.get(id);
  if (job) {
    await follow(job);
    await checkTimeouts(job);
  }
  return job ?? null;
}

/** Puts `src` at `dst` as a hard link, or a copy where links don't work. */
async function place(src: string, dst: string) {
  await mkdir(path.dirname(dst), { recursive: true });
  await rm(dst, { force: true });
  try {
    await link(src, dst);
  } catch {
    await copyFile(src, dst);
  }
}

/** A follower takes on its leader's progress, and its package or failure at the end. */
async function follow(job: Job) {
  if (!job.follows || terminal(job)) return;
  const leader = store.jobs.get(job.follows);
  await locked(job.id, async () => {
    if (terminal(job)) return;
    if (!leader || (leader.state === "done" && !leader.file)) return end(job, { state: "failed", reason: "build" });
    if (leader.state === "done" && leader.file) {
      await place(path.join(/* turbopackIgnore: true */ outDir(leader.id), leader.file.name), path.join(/* turbopackIgnore: true */ outDir(job.id), leader.file.name));
      return end(job, { state: "done", step: "upload", file: leader.file, commits: leader.commits, runUrl: leader.runUrl });
    }
    if (leader.state === "failed") return end(job, { state: "failed", reason: leader.reason, detail: leader.detail, step: leader.step, runUrl: leader.runUrl });
    if (leader.state !== job.state || leader.step !== job.step || leader.runUrl !== job.runUrl) {
      Object.assign(job, { state: leader.state, step: leader.step, runUrl: leader.runUrl });
      await save(job);
    }
  });
}

// --- the cache --------------------------------------------------------------

type CacheEntry = { name: string; size: number; sha256: string; commits: Commits; built: number };

const SHA = /^[0-9a-f]{7,64}$/;
const cacheRoot = () => path.join(/* turbopackIgnore: true */ root(), "cache");
const cacheDir = (game: string, platform: BuildPlatform) => {
  if (!/^[a-z0-9]+$/.test(game) || !/^[a-z]+$/.test(platform)) throw new Error("bad cache name");
  return path.join(/* turbopackIgnore: true */ cacheRoot(), `${game}-${platform}`);
};

async function readCache(game: Game, platform: BuildPlatform): Promise<(CacheEntry & { path: string }) | null> {
  try {
    const dir = cacheDir(game.id, platform);
    const m = JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ dir, "meta.json"), "utf8")) as CacheEntry;
    if (m.name !== game.romBuild?.platforms[platform]?.file || !/^[0-9a-f]{64}$/.test(m.sha256)) return null;
    if (!SHA.test(m.commits?.mod ?? "") || !SHA.test(m.commits?.libfpv ?? "")) return null;
    const file = path.join(/* turbopackIgnore: true */ dir, m.sha256);
    const s = await stat(file).catch(() => null);
    return s?.isFile() && s.size === m.size ? { ...m, path: file } : null;
  } catch {
    return null;
  }
}

/** The commits the workflow would build now: the mod's `romBuild.ref` and libfpv's branch, from GitHub. */
async function currentCommits(game: Game): Promise<Commits | null> {
  const known = store.heads.get(game.id);
  if (known && Date.now() - known.at < 5 * MIN) return known.commits;
  const rb = game.romBuild!;
  const mod = game.repo?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/)?.[1];
  const head = async (repo: string, ref: string) => {
    const token = process.env.LIBFPV_BUILDS_GITHUB_TOKEN;
    const res = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`, {
      headers: {
        Accept: "application/vnd.github.sha",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "libfpv-web",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
    const sha = (await res.text()).trim();
    if (!res.ok || !SHA.test(sha)) throw new Error(`GitHub answered ${res.status} for ${repo}@${ref}`);
    return sha;
  };
  let commits: Commits | null = null;
  try {
    if (!mod) throw new Error(`${game.id} has no GitHub repository`);
    const [m, l] = await Promise.all([head(mod, process.env.LIBFPV_BUILDS_GITHUB_REF || rb.ref), head(rb.libfpv.repo, rb.libfpv.ref)]);
    commits = { mod: m, libfpv: l };
  } catch (e) {
    // unknown: build rather than risk an old package
    console.error("builds: can't read the current commits:", e);
  }
  store.heads.set(game.id, { at: Date.now(), commits });
  return commits;
}

/** The cached package, if it is what a build would make now. */
async function cachedPackage(game: Game, platform: BuildPlatform) {
  const c = config();
  if (!c.cache) return null;
  const entry = await readCache(game, platform);
  if (!entry || Date.now() - entry.built > c.cacheMs) return null;
  if (c.dispatch === "github") {
    const now = await currentCommits(game);
    if (!now || now.mod !== entry.commits.mod || now.libfpv !== entry.commits.libfpv) return null;
  }
  return entry;
}

/** A finished build becomes its system's cached package. */
async function storeCache(job: Job) {
  const game = getGame(job.game);
  if (!config().cache || !game || !job.file || !job.commits) return;
  try {
    const dir = cacheDir(game.id, job.platform);
    await place(path.join(/* turbopackIgnore: true */ outDir(job.id), job.file.name), path.join(/* turbopackIgnore: true */ dir, job.file.sha256));
    const meta: CacheEntry = { ...job.file, commits: job.commits, built: job.finished ?? Date.now() };
    const file = path.join(/* turbopackIgnore: true */ dir, "meta.json");
    await writeFile(`${file}.tmp`, JSON.stringify(meta, null, 2) + "\n");
    await rename(`${file}.tmp`, file);
  } catch (e) {
    console.error(`builds: couldn't cache job ${job.id}'s package:`, e);
  }
}

/** Packages that are no longer any system's cached one. */
async function sweepCache() {
  let dirs: string[] = [];
  try {
    dirs = await readdir(cacheRoot());
  } catch {
    return;
  }
  for (const d of dirs) {
    const dir = path.join(/* turbopackIgnore: true */ cacheRoot(), d);
    let keep = "";
    try {
      keep = (JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ dir, "meta.json"), "utf8")) as CacheEntry).sha256;
    } catch {
      // no meta: nothing is current
    }
    for (const f of await readdir(dir).catch(() => [] as string[])) {
      if (f !== keep && f !== "meta.json") await rm(path.join(/* turbopackIgnore: true */ dir, f), { force: true });
    }
  }
}

function same(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

// --- the player's side ------------------------------------------------------

/**
 * The visitor's address, for the hourly limit: nginx's X-Real-IP, or the last
 * X-Forwarded-For hop (the one nginx added).
 */
export function clientAddress(req: Request) {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return fwd?.at(-1) ?? "local";
}

function takeStart(who: string) {
  const now = Date.now();
  const recent = (store.starts.get(who) ?? []).filter((t) => now - t < 60 * MIN);
  if (recent.length >= config().perHour) return false;
  recent.push(now);
  store.starts.set(who, recent);
  // forget visitors with nothing in the last hour
  if (store.starts.size > 10_000) for (const [k, v] of store.starts) if (v.every((t) => now - t >= 60 * MIN)) store.starts.delete(k);
  return true;
}

/**
 * Gives the player `game` for `platform`, whose ROM was checked already
 * (lib/rom.ts): the cached package when it is current, else a place behind a
 * build of the same package already under way, else a new build. Returns the
 * job's id and key. Only new builds count against the limits.
 */
export async function createBuild(game: Game, platform: BuildPlatform, rom: Uint8Array, who: string) {
  if (!buildsEnabled()) throw new BuildError("offline", 503);
  if (!game.romBuild?.platforms[platform]) throw new BuildError("bad", 400);
  await ready();

  const now = Date.now();
  const job: Job = {
    id: randomBytes(12).toString("base64url"),
    key: randomBytes(24).toString("base64url"),
    game: game.id,
    platform,
    state: "queued",
    created: now,
    updated: now,
  };

  const hit = await cachedPackage(game, platform);
  if (hit) {
    await place(hit.path, path.join(/* turbopackIgnore: true */ outDir(job.id), hit.name));
    const { name, size, sha256, commits } = hit;
    Object.assign(job, { state: "done", step: "upload", cached: true, file: { name, size, sha256 }, commits, finished: now });
    await save(job);
    store.jobs.set(job.id, job);
    console.log(`builds: job ${job.id} (${game.id}, ${platform}) served from the cache`);
    return { id: job.id, key: job.key };
  }

  const leader = [...store.jobs.values()].find((j) => j.game === game.id && j.platform === platform && !j.follows && !terminal(j));
  if (leader) {
    Object.assign(job, { follows: leader.id, state: leader.state, step: leader.step, runUrl: leader.runUrl });
    await mkdir(jobDir(job.id), { recursive: true });
    await save(job);
    store.jobs.set(job.id, job);
    console.log(`builds: job ${job.id} (${game.id}, ${platform}) follows ${leader.id}`);
    return { id: job.id, key: job.key };
  }

  const active = [...store.jobs.values()].filter((j) => !terminal(j) && !j.follows).length;
  if (active >= config().maxActive) throw new BuildError("busy", 503);
  if (!takeStart(who)) throw new BuildError("rate", 429);

  await mkdir(jobDir(job.id), { recursive: true });
  await writeFile(romFile(job.id), rom);
  await save(job);
  store.jobs.set(job.id, job);

  try {
    await dispatch(job, game);
  } catch (e) {
    console.error(`builds: couldn't dispatch job ${job.id}:`, e);
    store.jobs.delete(job.id);
    await rm(jobDir(job.id), { recursive: true, force: true });
    throw new BuildError("dispatch", 502);
  }
  console.log(`builds: job ${job.id} (${game.id}, ${platform}) dispatched (${config().dispatch})`);
  return { id: job.id, key: job.key };
}

/** The job, if the key is its own. */
export async function findForPlayer(id: string, key: string | null) {
  const job = await find(id);
  return job && key && same(job.key, key) ? job : null;
}

export function publicJob(job: Job): PublicJob {
  const { key, follows, runApi, ...rest } = job;
  const expires = job.finished ? job.finished + config().keepMs : undefined;
  return { ...rest, shared: Boolean(follows) || undefined, expires, now: Date.now() };
}

/** The finished package, to stream to the player. */
export async function openPackage(job: Job) {
  if (job.state !== "done" || !job.file) return null;
  const file = path.join(/* turbopackIgnore: true */ outDir(job.id), job.file.name);
  const s = await stat(file).catch(() => null);
  if (!s?.isFile()) return null;
  return { name: job.file.name, size: s.size, stream: Readable.toWeb(createReadStream(file)) as ReadableStream };
}

// --- dispatching -------------------------------------------------------------

function githubHeaders() {
  return {
    Authorization: `Bearer ${process.env.LIBFPV_BUILDS_GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "libfpv-web",
  };
}

function serverUrl() {
  const set = process.env.LIBFPV_BUILDS_SERVER;
  if (set) return set.replace(/\/+$/, "");
  return config().dispatch === "command" ? `http://127.0.0.1:${process.env.PORT || 3000}` : "https://libfpv.com";
}

async function dispatch(job: Job, game: Game) {
  const rb = game.romBuild!;
  if (config().dispatch === "github") {
    const slug = game.repo?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/)?.[1];
    if (!slug) throw new Error(`${game.id} has no GitHub repository`);
    const res = await fetch(`https://api.github.com/repos/${slug}/actions/workflows/${rb.workflow}/dispatches`, {
      method: "POST",
      headers: githubHeaders(),
      body: JSON.stringify({
        ref: process.env.LIBFPV_BUILDS_GITHUB_REF || rb.ref,
        inputs: { job: job.id, platform: job.platform, server: serverUrl() },
        return_run_details: true,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    // 200 with the run's addresses (204 without, from an older GitHub)
    const run = (await res.json().catch(() => null)) as { run_url?: unknown; html_url?: unknown } | null;
    const api = cleanUrl(run?.run_url);
    const html = cleanUrl(run?.html_url);
    if (api || html) {
      await locked(job.id, async () => {
        if (terminal(job)) return;
        if (api?.startsWith("https://api.github.com/")) job.runApi = api;
        job.runUrl ??= html;
        await save(job);
      });
    }
    return;
  }

  // "command": a worker on this machine (sm64ex-fpv's tools/rom-build/local-worker.sh)
  const log = path.join(/* turbopackIgnore: true */ jobDir(job.id), "worker.log");
  const fd = openSync(log, "a");
  const { LIBFPV_BUILDS_GITHUB_TOKEN, ...env } = process.env;
  const child = spawn("/bin/sh", ["-c", process.env.LIBFPV_BUILDS_COMMAND!], {
    env: {
      ...env,
      BUILD_SERVER: serverUrl(),
      BUILD_JOB: job.id,
      BUILD_PLATFORM: job.platform,
      BUILD_SECRET: config().secret,
    },
    stdio: ["ignore", fd, fd],
    detached: true,
  });
  closeSync(fd);
  console.log(`builds: job ${job.id}: local worker started, log in ${log}`);
  const failed = (detail: string) =>
    locked(job.id, async () => {
      if (!terminal(job) && store.jobs.get(job.id) === job) await end(job, { state: "failed", reason: "build", detail });
    }).catch((e) => console.error("builds:", e));
  child.on("error", (e) => void failed(`The local worker couldn't start: ${e.message}`));
  child.on("exit", (code, signal) => {
    if (code !== 0) void failed(`The local worker stopped (${signal ?? `exit code ${code}`}); see ${log}`);
  });
  child.unref();
}

// --- the worker's side -------------------------------------------------------

/** Whether the request carries the worker secret. */
export function isWorker(req: Request) {
  const { secret } = config();
  const auth = req.headers.get("authorization") ?? "";
  return secret.length >= 16 && auth.startsWith("Bearer ") && same(auth.slice(7), secret);
}

/** A job the worker may still work on. */
export async function findForWorker(id: string) {
  const job = await find(id);
  return job && !terminal(job) ? job : null;
}

function cleanUrl(v: unknown) {
  if (typeof v !== "string" || !v) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** POST .../status: { state: "building" | "failed", step, message?, runUrl? }. Late reports of an ended job are ignored. */
export async function workerStatus(job: Job, body: Record<string, unknown>) {
  const state = body.state === "failed" ? "failed" : body.state === "building" ? "building" : null;
  if (!state) return false;
  const step = BUILD_STEPS.includes(body.step as BuildStep) ? (body.step as BuildStep) : job.step;
  const runUrl = cleanUrl(body.runUrl) ?? job.runUrl;
  const message = typeof body.message === "string" ? body.message.slice(0, 500) : undefined;
  await locked(job.id, async () => {
    if (terminal(job)) return;
    if (state === "failed") await end(job, { state, step, runUrl, reason: "build", detail: message || undefined });
    else {
      Object.assign(job, { state, step, runUrl });
      await save(job);
    }
  });
  return true;
}

/** GET .../rom: the ROM, for the worker. */
export async function openRom(job: Job) {
  const s = await stat(romFile(job.id)).catch(() => null);
  if (!s?.isFile()) return null;
  return { size: s.size, stream: Readable.toWeb(createReadStream(romFile(job.id))) as ReadableStream };
}

/**
 * PUT .../artifact?name=<package>&mod=<commit>&libfpv=<commit>: stores the
 * package, ends the job as done, and makes it its system's cached package
 * (only with both commits: without them it couldn't be told current).
 */
export async function workerArtifact(job: Job, params: URLSearchParams, body: ReadableStream<Uint8Array> | null) {
  const name = params.get("name");
  const want = getGame(job.game)?.romBuild?.platforms[job.platform]?.file;
  if (!body || !name || name !== want) return "bad";
  const mod = params.get("mod") ?? "";
  const libfpv = params.get("libfpv") ?? "";
  const commits = SHA.test(mod) && SHA.test(libfpv) ? { mod, libfpv } : undefined;
  await mkdir(outDir(job.id), { recursive: true });
  const file = path.join(/* turbopackIgnore: true */ outDir(job.id), name);
  const tmp = `${file}.part`;
  const out = createWriteStream(tmp);
  const hash = createHash("sha256");
  let size = 0;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > config().maxArtifact) throw new Error("too large");
      hash.update(value);
      if (!out.write(value)) await once(out, "drain");
    }
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
  } catch (e) {
    out.destroy();
    await rm(tmp, { force: true });
    console.error(`builds: job ${job.id}: upload failed:`, e);
    return "failed";
  }
  if (size === 0) {
    await rm(tmp, { force: true });
    return "bad";
  }
  return locked(job.id, async () => {
    if (terminal(job)) {
      await rm(tmp, { force: true });
      return "gone";
    }
    await rename(tmp, file);
    await end(job, { state: "done", step: "upload", file: { name, size, sha256: hash.digest("hex") }, commits });
    await storeCache(job);
    console.log(`builds: job ${job.id} done (${name}, ${size} bytes)`);
    return "ok";
  });
}
