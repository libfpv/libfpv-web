"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  AlertTriangle,
  Apple,
  ArrowUpRight,
  Check,
  CircleDashed,
  Copy,
  Download,
  FileUp,
  Gamepad2,
  Hammer,
  Loader2,
  Monitor,
  RotateCcw,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { BuildPlatform, RomBuild } from "@/data/games";
import { checkRom, hex } from "@/lib/rom";
import { tags } from "@/lib/rich";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * /games/<id>/build: the player brings their ROM, picks a system, and gets
 * their own build (lib/builds.ts). The ROM is checked here first (lib/rom.ts),
 * so a wrong dump is explained before anything is uploaded. A started build
 * lives in the URL's hash, #<id>.<key>: the page can be closed and opened
 * again, and the hash never reaches the server's logs or other sites.
 */

type GameInfo = { id: string; title: string; short: string; repo?: string; romBuild: RomBuild; pilot: string };

type Job = {
  id: string;
  platform: BuildPlatform;
  state: "queued" | "building" | "done" | "failed";
  step?: string;
  reason?: "build" | "timeout";
  detail?: string;
  runUrl?: string;
  created: number;
  updated: number;
  finished?: number;
  expires?: number;
  file?: { name: string; size: number; sha256: string };
  /** Served from the cache: built before from an identical ROM. */
  cached?: boolean;
  /** Follows a build someone else started a moment before. */
  shared?: boolean;
  now: number;
};

type Ref = { id: string; key: string };
type Recent = Ref & { game: string; platform: BuildPlatform; created: number };

const ICONS: Record<BuildPlatform, typeof Monitor> = { windows: Monitor, macos: Apple, linux: Terminal, vita: Gamepad2 };
const STEPS = ["start", "rom", "libfpv", "game", "package", "upload"] as const;
const RECENT_KEY = "libfpv.romBuilds";
const DAY = 24 * 3600 * 1000;

const richTags = {
  ...tags,
  code: (c: ReactNode) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{c}</code>,
};

function parseHash(): Ref | null {
  const m = window.location.hash.match(/^#([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{32})$/);
  return m ? { id: m[1], key: m[2] } : null;
}

function readRecent(game: string): Recent[] {
  try {
    const all = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as Recent[];
    return all.filter((r) => r.game === game && Date.now() - r.created < DAY);
  } catch {
    return [];
  }
}

function addRecent(r: Recent) {
  try {
    const all = (JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as Recent[]).filter((x) => Date.now() - x.created < DAY);
    localStorage.setItem(RECENT_KEY, JSON.stringify([r, ...all].slice(0, 10)));
  } catch {
    // private mode: the hash alone still works
  }
}

/** The system this browser runs on, to preselect it. */
function guessPlatform(available: BuildPlatform[]): BuildPlatform | null {
  const ua = navigator.userAgent;
  const guess: BuildPlatform | null = /PlayStation Vita/.test(ua)
    ? "vita"
    : /Windows/.test(ua)
      ? "windows"
      : /Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua)
        ? "macos"
        : /Linux/.test(ua) && !/Android/.test(ua)
          ? "linux"
          : null;
  return guess && available.includes(guess) ? guess : null;
}

function useSize() {
  const locale = useLocale();
  return (bytes: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024) + " MB";
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("relative overflow-hidden rounded-[2rem] border bg-card p-6 shadow-xl sm:p-8", className)}>{children}</div>;
}

function StepTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-3 text-lg font-bold tracking-tight">
      <span className="flex size-7 items-center justify-center rounded-full bg-bf font-osd text-lg text-bf-foreground">{n}</span>
      {children}
    </h2>
  );
}

// --- the form -------------------------------------------------------------------

type RomCheck =
  | { status: "idle" }
  | { status: "checking"; name: string }
  | { status: "ok"; name: string; z64: Uint8Array }
  | { status: "bad"; name: string; reason: string };

function RomDrop({ game, check, onFile }: { game: GameInfo; check: RomCheck; onFile: (f: File) => void }) {
  const t = useTranslations("romBuild");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
        className={cn(
          "mt-4 flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition",
          over ? "border-bf bg-bf/10" : "hover:border-bf/60 hover:bg-background/60",
          check.status === "ok" && "border-solid border-emerald-500/60 bg-emerald-500/5",
          check.status === "bad" && "border-solid border-red-500/60 bg-red-500/5",
        )}
      >
        {check.status === "idle" && (
          <>
            <FileUp className="size-8 text-bf" />
            <span className="text-base font-semibold">{t("drop.title")}</span>
            <span className="text-sm text-muted-foreground">{t("drop.or")}</span>
          </>
        )}
        {check.status === "checking" && (
          <>
            <Loader2 className="size-8 animate-spin text-bf" />
            <span className="text-sm text-muted-foreground">{t("drop.checking")}</span>
          </>
        )}
        {check.status === "ok" && (
          <>
            <ShieldCheck className="size-8 text-emerald-500" />
            <span className="text-base font-semibold">{t("rom.ok", { name: game.romBuild.rom.name })}</span>
            <span className="max-w-full truncate font-mono text-xs text-muted-foreground">{check.name}</span>
          </>
        )}
        {check.status === "bad" && (
          <>
            <X className="size-8 text-red-500" />
            <span className="text-base font-semibold">{t.rich(`rom.${check.reason}`, { ...richTags, name: game.romBuild.rom.name })}</span>
            <span className="max-w-full truncate font-mono text-xs text-muted-foreground">{check.name}</span>
          </>
        )}
      </button>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".z64,.n64,.v64,.rom,.bin"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <p className="mt-3 text-sm text-muted-foreground">{t.rich("drop.formats", { ...richTags, name: game.romBuild.rom.name })}</p>
    </div>
  );
}

function PlatformPicker({ game, value, onChange }: { game: GameInfo; value: BuildPlatform | null; onChange: (p: BuildPlatform) => void }) {
  const t = useTranslations("romBuild.platforms");
  const platforms = Object.keys(game.romBuild.platforms) as BuildPlatform[];
  return (
    <div role="radiogroup" className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {platforms.map((p) => {
        const Icon = ICONS[p];
        const on = value === p;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(p)}
            className={cn(
              "flex items-center gap-4 rounded-2xl border bg-background p-4 text-left transition hover:-translate-y-0.5 hover:shadow-lg",
              on ? "border-bf ring-2 ring-bf/40" : "hover:border-bf/60",
            )}
          >
            <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl border", on ? "border-bf bg-bf text-bf-foreground" : "bg-card")}>
              <Icon className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold">{t(`${p}.name`)}</div>
              <div className="text-sm leading-5 text-muted-foreground">{t(`${p}.note`)}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function BuildForm({ game, onStarted }: { game: GameInfo; onStarted: (r: Ref, platform: BuildPlatform) => void }) {
  const t = useTranslations("romBuild");
  const [check, setCheck] = useState<RomCheck>({ status: "idle" });
  // only rendered in the browser (RomBuilder waits for hydration): navigator and localStorage are there
  const [platform, setPlatform] = useState(() => guessPlatform(Object.keys(game.romBuild.platforms) as BuildPlatform[]));
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent] = useState(() => readRecent(game.id));

  const onFile = useCallback(
    async (f: File) => {
      setError(null);
      setCheck({ status: "checking", name: f.name });
      // a ROM is 8 MB (some dumps are padded to more): anything much bigger isn't one
      if (f.size > 64 * 1024 * 1024) return setCheck({ status: "bad", name: f.name, reason: "size" });
      const bytes = new Uint8Array(await f.arrayBuffer());
      const { rom, otherRoms } = game.romBuild;
      const verdict = await checkRom(bytes, rom, otherRoms, async (b) =>
        hex(await crypto.subtle.digest("SHA-1", b)),
      );
      setCheck(verdict.ok ? { status: "ok", name: f.name, z64: verdict.z64 } : { status: "bad", name: f.name, reason: verdict.reason });
    },
    [game],
  );

  const submit = () => {
    if (check.status !== "ok" || !platform) return;
    setError(null);
    setProgress(0);
    const form = new FormData();
    form.set("game", game.id);
    form.set("platform", platform);
    form.set("rom", new Blob([check.z64]), "rom.z64");
    // XHR, not fetch: it reports the upload's progress
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/builds");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(e.loaded / e.total);
    xhr.onerror = () => {
      setProgress(null);
      setError("network");
    };
    xhr.onload = () => {
      setProgress(null);
      const body = xhr.response as { id?: string; key?: string; error?: string } | null;
      if (xhr.status === 200 && body?.id && body.key) {
        addRecent({ id: body.id, key: body.key, game: game.id, platform, created: Date.now() });
        onStarted({ id: body.id, key: body.key }, platform);
      } else setError(body?.error ?? "generic");
    };
    xhr.send(form);
  };

  const errorText = (code: string) =>
    code.startsWith("rom:")
      ? t.rich(`rom.${code.slice(4)}`, { ...richTags, name: game.romBuild.rom.name })
      : t(t.has(`errors.${code}`) ? `errors.${code}` : "errors.generic");

  const ready = check.status === "ok" && platform !== null && progress === null;

  return (
    <div className="grid grid-cols-1 gap-6">
      <Card>
        <StepTitle n={1}>{t("steps.rom")}</StepTitle>
        <RomDrop game={game} check={check} onFile={onFile} />
      </Card>

      <Card>
        <StepTitle n={2}>{t("steps.platform")}</StepTitle>
        <PlatformPicker game={game} value={platform} onChange={setPlatform} />
      </Card>

      <Card>
        <StepTitle n={3}>{t("steps.build")}</StepTitle>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{t.rich("privacy", richTags)}</p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button size="lg" disabled={!ready} onClick={submit}>
            {progress === null ? <Hammer /> : <Loader2 className="animate-spin" />}
            {progress === null ? t("submit") : t("uploading", { percent: Math.round(progress * 100) })}
          </Button>
          {!ready && progress === null && (
            <span className="text-sm text-muted-foreground">{check.status !== "ok" ? t("needRom") : t("needPlatform")}</span>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-4 flex gap-2 rounded-xl border border-red-500/40 bg-red-500/5 p-3 text-sm leading-6">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-500" />
            <span>{errorText(error)}</span>
          </p>
        )}
      </Card>

      {recent.length > 0 && <RecentBuilds recent={recent} />}
    </div>
  );
}

function RecentBuilds({ recent }: { recent: Recent[] }) {
  const t = useTranslations("romBuild");
  const tp = useTranslations("romBuild.platforms");
  const locale = useLocale();
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  return (
    <div className="rounded-2xl border bg-background/60 p-5">
      <h3 className="text-sm font-semibold">{t("recent")}</h3>
      <ul className="mt-2 grid grid-cols-1 gap-1 text-sm">
        {recent.map((r) => (
          <li key={r.id}>
            <a href={`#${r.id}.${r.key}`} className="underline-offset-4 hover:underline">
              {tp(`${r.platform}.name`)} · {time.format(new Date(r.created))}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- the build's progress -----------------------------------------------------------

function useJob(r: Ref) {
  const [job, setJob] = useState<Job | null>(null);
  const [missing, setMissing] = useState(false);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/builds/${r.id}?key=${encodeURIComponent(r.key)}`, { cache: "no-store" });
        if (stop) return;
        if (res.status === 404) return setMissing(true);
        if (res.ok) {
          const j = (await res.json()) as Job;
          setJob(j);
          setOffset(j.now - Date.now());
          if (j.state === "done" || j.state === "failed") return;
        }
      } catch {
        // offline for a moment: keep polling
      }
      if (!stop) timer = setTimeout(poll, document.hidden ? 15_000 : 3_000);
    };
    void poll();
    const wake = () => !document.hidden && (clearTimeout(timer), void poll());
    document.addEventListener("visibilitychange", wake);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [r.id, r.key]);
  return { job, missing, offset };
}

/** The server's clock, ticking every second while `running`. */
function useNow(offset: number, running: boolean) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(i);
  }, [running]);
  return tick + offset;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Steps({ job }: { job: Job }) {
  const t = useTranslations("romBuild.status.steps");
  const current = job.state === "queued" ? -1 : Math.max(0, STEPS.indexOf((job.step ?? "start") as (typeof STEPS)[number]));
  return (
    <ol className="mt-6 grid grid-cols-1 gap-2.5">
      {STEPS.map((s, i) => {
        const done = job.state === "done" || i < current;
        const now = job.state === "building" && i === current;
        const broke = job.state === "failed" && i === current;
        return (
          <li key={s} className={cn("flex items-center gap-3 text-sm", !done && !now && !broke && "text-muted-foreground")}>
            {done ? (
              <Check className="size-4 text-emerald-500" />
            ) : now ? (
              <Loader2 className="size-4 animate-spin text-bf" />
            ) : broke ? (
              <X className="size-4 text-red-500" />
            ) : (
              <CircleDashed className="size-4" />
            )}
            <span className={cn(now && "font-semibold")}>{t(s)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function CopyLink() {
  const t = useTranslations("romBuild.status");
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? t("copied") : t("copy")}
    </Button>
  );
}

function Install({ game, platform }: { game: GameInfo; platform: BuildPlatform }) {
  const t = useTranslations("romBuild.install");
  const steps = t.raw(platform) as string[];
  const link = (href: string) =>
    function ExternalLink(c: ReactNode) {
      return (
        <a href={href} target="_blank" rel="noreferrer" className="font-medium text-foreground underline underline-offset-4">
          {c}
        </a>
      );
    };
  return (
    <div className="mt-8 border-t pt-6">
      <h3 className="text-lg font-bold tracking-tight">{t("title")}</h3>
      <ol className="mt-4 grid grid-cols-1 gap-3">
        {steps.map((_, i) => (
          <li key={i} className="flex gap-3 leading-6">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-semibold">{i + 1}</span>
            <span>
              {t.rich(`${platform}.${i}`, {
                ...richTags,
                pilot: game.pilot,
                hacks: link("https://vita.hacks.guide"),
                shacc: link("https://cimmerian.gitbook.io/vita-troubleshooting-guide/shader-compiler/extract-libshacccg.suprx"),
                docs: link(`${game.repo ?? ""}/blob/nightly/FPV_DRONE.md`),
              })}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function BuildStatus({ game, r, onNew }: { game: GameInfo; r: Ref; onNew: () => void }) {
  const t = useTranslations("romBuild.status");
  const tp = useTranslations("romBuild.platforms");
  const locale = useLocale();
  const size = useSize();
  const { job, missing, offset } = useJob(r);
  const running = job?.state === "queued" || job?.state === "building";
  const now = useNow(offset, running);

  if (missing) {
    return (
      <Card>
        <h2 className="text-2xl font-extrabold tracking-tight">{t("missing")}</h2>
        <p className="mt-3 leading-7 text-muted-foreground">{t("missingBody")}</p>
        <Button className="mt-6" size="lg" onClick={onNew}>
          <Hammer />
          {t("new")}
        </Button>
      </Card>
    );
  }
  if (!job) {
    return (
      <Card className="flex items-center gap-3 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
        {t("loading")}
      </Card>
    );
  }

  const Icon = ICONS[job.platform];
  const platform = tp(`${job.platform}.name`);
  const until = job.expires ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(job.expires)) : null;

  return (
    <Card>
      <div className="glow-blob -right-20 -top-20 h-72 w-72 opacity-60" />
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={cn(
            "flex size-12 items-center justify-center rounded-2xl",
            job.state === "done" ? "bg-emerald-500 text-white" : job.state === "failed" ? "bg-red-500 text-white" : "bg-bf text-bf-foreground",
          )}
        >
          <Icon className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-muted-foreground">
            {game.title} · {platform}
          </div>
          <h2 className="text-2xl font-extrabold tracking-tight">{t(job.state)}</h2>
        </div>
        {running && <span className="font-osd text-3xl tabular-nums">{clock(now - job.created)}</span>}
      </div>

      {job.cached && <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("cached")}</p>}
      {job.shared && running && <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("shared")}</p>}
      {running && <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("typical")}</p>}

      <Steps job={job} />

      {job.state === "failed" && (
        <div className="mt-6 rounded-xl border border-red-500/40 bg-red-500/5 p-4 text-sm leading-6">
          <p>{t(job.reason === "timeout" ? "timeout" : "failedBody")}</p>
          {job.detail && <p className="mt-2 font-mono text-xs text-muted-foreground">{job.detail}</p>}
        </div>
      )}

      {job.state === "done" && job.file && (
        <div className="mt-8">
          <a
            href={`/api/builds/${r.id}/download?key=${encodeURIComponent(r.key)}`}
            className="group flex items-center gap-4 rounded-2xl border bg-background p-4 transition hover:-translate-y-0.5 hover:border-bf/60 hover:shadow-lg"
          >
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-bf text-bf-foreground">
              <Download className="size-5 transition group-hover:translate-y-0.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{t("download", { platform })}</div>
              <div className="truncate font-mono text-xs text-muted-foreground">
                {job.file.name} · {size(job.file.size)}
              </div>
              <div className="truncate font-mono text-[11px] text-muted-foreground/80" title={job.file.sha256}>
                SHA-256 {job.file.sha256}
              </div>
            </div>
          </a>
          {until && <p className="mt-3 text-sm text-muted-foreground">{t("expires", { date: until })}</p>}
          <Install game={game} platform={job.platform} />
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        {running && <CopyLink />}
        {job.runUrl && (
          <Button asChild variant="outline" size="sm">
            <a href={job.runUrl} target="_blank" rel="noreferrer">
              {t("log")}
              <ArrowUpRight />
            </a>
          </Button>
        )}
        {!running && (
          <Button variant={job.state === "failed" ? "default" : "outline"} size="sm" onClick={onNew}>
            <RotateCcw />
            {job.state === "failed" ? t("again") : t("another")}
          </Button>
        )}
      </div>
    </Card>
  );
}

// --- the page ---------------------------------------------------------------------

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const noSubscribe = () => () => {};

export default function RomBuilder({ game }: { game: GameInfo }) {
  const t = useTranslations("romBuild");
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => null);
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const ref = useMemo(() => (hash === null ? null : parseHash()), [hash]);
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/builds", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { enabled?: boolean }) => setEnabled(Boolean(b.enabled)))
      .catch(() => setEnabled(false));
  }, []);

  const startNew = useCallback(() => {
    // pushState fires no hashchange: tell the hash store ourselves
    history.pushState(null, "", window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const content = useMemo(() => {
    if (!hydrated) return null;
    if (ref) return <BuildStatus key={ref.id} game={game} r={ref} onNew={startNew} />;
    if (enabled === false) {
      return (
        <Card>
          <AlertTriangle className="size-6 text-bf" />
          <p className="mt-3 leading-7">{t("offline")}</p>
        </Card>
      );
    }
    return (
      <BuildForm
        game={game}
        onStarted={(r) => {
          window.location.hash = `${r.id}.${r.key}`;
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    );
  }, [hydrated, ref, enabled, game, startNew, t]);

  return <div className="min-h-[24rem]">{content}</div>;
}
