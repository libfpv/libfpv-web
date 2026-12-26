"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { ArrowDown, Play } from "lucide-react";
import { useTranslations } from "next-intl";

import { links } from "@/config";
import { games } from "@/data/games";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { GithubIcon, PatreonIcon } from "@/components/icons";
import StarCount from "@/components/star-count";
import Osd, { SYM } from "@/components/osd";
import { SupporterPilot, SupportersTicker } from "@/components/supporters-ticker";
import { tags } from "@/lib/rich";

const CYCLE_MS = 12000;
const STATIC_MS = 380;

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

/** Screens wide enough for the clip's blurred side fill (Tailwind's md). */
const WIDE = "(min-width: 768px)";

function useWide() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/** Frames slower than this (median) turn the goggles calm: below ~45 fps. */
const SLOW_FRAME_MS = 22;
const CALM_KEY = "libfpv-calm-goggles";

/**
 * Whether this machine draws the hero too slowly for the moving noise and the
 * rolling line. Each makes the whole full-screen stack redraw on every display
 * frame; on a 4K screen run by an integrated GPU (Intel UHD), that halves the
 * frame rate. After the hero has played for a moment, its frame times are
 * measured once; a slow screen is remembered (by its resolution in device
 * pixels), so the next visit starts calm.
 */
function screenId() {
  return `${Math.round(screen.width * devicePixelRatio)}x${Math.round(screen.height * devicePixelRatio)}`;
}

function rememberedCalm() {
  try {
    return localStorage.getItem(CALM_KEY) === screenId();
  } catch {
    return false;
  }
}

function useCalmGoggles() {
  const remembered = useSyncExternalStore(
    () => () => {},
    rememberedCalm,
    () => false,
  );
  const [measured, setMeasured] = useState(false);

  useEffect(() => {
    if (remembered) return;

    let raf = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    // measured only while the hero is what is on screen
    const watching = () => document.visibilityState === "visible" && window.scrollY < window.innerHeight / 2;

    const measure = () => {
      if (done || !watching()) return;
      const frames: number[] = [];
      let last = performance.now();
      const end = last + 2000;
      const step = (now: number) => {
        if (!watching()) return; // a later visibility change starts over
        frames.push(now - last);
        last = now;
        if (now < end) {
          raf = requestAnimationFrame(step);
          return;
        }
        done = true;
        frames.sort((a, b) => a - b);
        if (frames[frames.length >> 1] > SLOW_FRAME_MS) {
          setMeasured(true);
          try {
            localStorage.setItem(CALM_KEY, screenId());
          } catch {}
        }
      };
      raf = requestAnimationFrame(step);
    };
    // let the clip start first
    const start = () => {
      cancelAnimationFrame(raf);
      clearTimeout(wait);
      wait = setTimeout(measure, 1500);
    };

    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      done = true;
      cancelAnimationFrame(raf);
      clearTimeout(wait);
      document.removeEventListener("visibilitychange", start);
    };
  }, [remembered]);

  return remembered || measured;
}

/** The current channel's clip, starting (and looping back) at `start`. */
function Feed({
  media,
  start,
  className,
  videoRef,
}: {
  media: string;
  start: number;
  className?: string;
  videoRef?: (v: HTMLVideoElement | null) => void;
}) {
  // Clips with a heroStart skip their first seconds, also when they loop.
  const seekToStart = (v: HTMLVideoElement) => {
    if (start > 0 && v.currentTime < start) v.currentTime = start;
  };
  return (
    <video
      ref={videoRef}
      className={className}
      autoPlay
      muted
      loop={start === 0}
      playsInline
      onLoadedMetadata={(e) => seekToStart(e.currentTarget)}
      onEnded={(e) => {
        e.currentTarget.currentTime = start;
        void e.currentTarget.play();
      }}
      poster={`/games/${media}.jpg`}
    >
      {/* the -bg clip has the saturation and a slight blur baked in
          (scripts/make-bg-clips.sh): as CSS filters they cost a full-screen
          pass on every frame */}
      <source src={`/games/${media}-bg.webm`} type="video/webm" />
      <source src={`/games/${media}-bg.mp4`} type="video/mp4" />
    </video>
  );
}

/** The blur of the sides, in canvas pixels (64 across the screen width). */
const FILL_BLUR = 1.5;
/** Drawn past the canvas edges, so the blur has no transparent rim. */
const FILL_BLEED = 6;

/**
 * The wide screen's sides: the feed's own frames painted small on a canvas and
 * blurred, so they never drift from the clip in the middle (a second <video>
 * would). Until the first frame, the poster stands in, on the same canvas.
 *
 * The blur happens on the 64x36 canvas (ctx.filter), which the browser then
 * only scales up: a CSS blur on the full-screen element would be redone at
 * screen resolution on every video frame. Without ctx.filter (Safari before
 * 18), the CSS blur stays.
 */
function FeedFill({ video, poster }: { video: HTMLVideoElement | null; poster: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState(false);
  const [canvasBlur, setCanvasBlur] = useState(true);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const blurs = "filter" in ctx;
    setCanvasBlur(blurs);
    setPainted(false);
    let fromVideo = false;

    // the middle 16:9 band of a 4:3 source, like the screen around it
    const draw = (src: CanvasImageSource, w: number, h: number, filter: string) => {
      const band = (w * 9) / 16;
      if (blurs) ctx.filter = filter;
      const b = blurs ? FILL_BLEED : 0;
      ctx.drawImage(src, 0, (h - band) / 2, w, band, -b, -b, c.width + 2 * b, c.height + 2 * b);
      setPainted(true);
    };

    // the poster is the plain clip; the -bg video has its saturation baked in
    const img = new window.Image();
    img.onload = () => {
      if (!fromVideo) draw(img, img.naturalWidth, img.naturalHeight, `blur(${FILL_BLUR}px) saturate(1.15)`);
    };
    img.src = poster;

    if (!video) return () => void (img.onload = null);
    let stop = false;
    let rvfc = 0;
    let raf = 0;
    const paint = () => {
      if (video.readyState < 2 || !video.videoWidth) return;
      fromVideo = true;
      draw(video, video.videoWidth, video.videoHeight, `blur(${FILL_BLUR}px)`);
    };
    const hasRvfc = "requestVideoFrameCallback" in video;
    const loop = () => {
      if (stop) return;
      paint();
      if (hasRvfc) rvfc = video.requestVideoFrameCallback(loop);
      else raf = requestAnimationFrame(loop);
    };
    loop();
    // a seek (heroStart, looping back) can land while the video is paused
    video.addEventListener("seeked", paint);
    return () => {
      stop = true;
      img.onload = null;
      if (hasRvfc) video.cancelVideoFrameCallback(rvfc);
      cancelAnimationFrame(raf);
      video.removeEventListener("seeked", paint);
    };
  }, [video, poster]);

  return (
    <div aria-hidden className={cn("absolute inset-0 scale-110 opacity-55", !canvasBlur && "blur-2xl")}>
      <canvas
        ref={canvas}
        width={64}
        height={36}
        className={cn("absolute inset-0 h-full w-full object-cover transition-opacity", painted ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
}

/**
 * The page opens as if you put the goggles on: a game's FPV feed full-screen,
 * analog noise, a Betaflight-style OSD around the edges. The feed hops
 * between games like switching VTX channels.
 */
export default function Hero({ stars, supporters }: { stars: number | null; supporters: string[] | null }) {
  const t = useTranslations("hero");
  const [idx, setIdx] = useState(0);
  const [staticBurst, setStaticBurst] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // channel hops so far: on phones, each hop passes the pilot name to the next supporter
  const [hops, setHops] = useState(0);
  const wide = useWide();
  const calm = useCalmGoggles();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cycle = useRef<ReturnType<typeof setTimeout>>(undefined);

  const switchTo = useCallback((next: number | "next") => {
    // any switch, automatic or picked by hand, cancels the pending hop
    clearTimeout(cycle.current);
    setStaticBurst(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setIdx((prev) => (next === "next" ? (prev + 1) % games.length : next));
      setHops((h) => h + 1);
      setTimeout(() => setStaticBurst(false), 90);
    }, STATIC_MS);
  }, []);

  // channel hopping: each channel gets a full CYCLE_MS from when it comes on
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    cycle.current = setTimeout(() => switchTo("next"), CYCLE_MS);
    return () => clearTimeout(cycle.current);
  }, [idx, switchTo]);

  // flight timer
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const current = games[idx];
  const start = current.heroStart ?? 0;
  const media = current.heroMedia ?? current.media;

  const volts = Math.max(13.8, 16.6 - seconds * 0.004).toFixed(1);
  const speed = 38 + Math.round(Math.sin(seconds / 2) * 14 + 14);
  const alt = 12 + Math.round(Math.cos(seconds / 3) * 6 + 6);
  // the supporters' crawl along the bottom (md and up) lifts the bottom OSD
  const ticker = supporters !== null;

  return (
    <section id="top" className="relative isolate flex min-h-[100svh] w-full items-center justify-center overflow-hidden bg-black text-white">
      {/* the feed: full-bleed on phones. On wider screens the 4:3 clip stays
          whole in the middle, its edges fading into a blurred copy of itself. */}
      <div className="absolute inset-0 -z-20 flex justify-center">
        {wide && <FeedFill key={`${current.id}-fill`} video={video} poster={`/games/${media}.jpg`} />}
        <Feed
          key={current.id}
          media={media}
          start={start}
          videoRef={setVideo}
          className="h-full w-full scale-105 object-cover opacity-55 md:relative md:aspect-[4/3] md:w-auto md:max-w-none md:shrink-0 md:scale-100 md:[mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
        />
      </div>

      {/* goggles: noise, scanlines, rolling line, vignette, darkening */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/45 to-black/85" />
        <div className="scanlines absolute inset-0 opacity-60" />
        {/* a plain blend: faint white noise looks the same as with mix-blend-screen,
            which would re-blend everything beneath it on every frame */}
        {/* on slow screens (useCalmGoggles) the noise holds still and the line is gone */}
        <div className={cn("noise absolute -inset-[10%] opacity-[0.07]", !calm && "animate-noise-shift")} />
        {!calm && (
          <div className="absolute inset-x-0 top-0 h-10 animate-roll-line bg-gradient-to-b from-transparent via-white/[0.06] to-transparent" />
        )}
        <div className="vignette absolute inset-0" />
        <div
          className={cn(
            "noise absolute -inset-[10%] bg-[length:160px_160px] transition-opacity duration-100",
            // animated only while it shows
            staticBurst ? "animate-noise-shift opacity-90" : "opacity-0",
          )}
        />
        <div className={cn("absolute inset-0 bg-white/10 transition-opacity duration-100", staticBurst ? "opacity-100" : "opacity-0")} />
      </div>

      {/* OSD, drawn with Betaflight's own font. The shadow goes on each group,
          not on this full-screen box: a filter there is a full-screen pass on
          every frame (on a 4K screen with an integrated GPU, half the frame time). */}
      <div aria-hidden className="pointer-events-none absolute inset-0 select-none text-[18px] md:text-[27px] xl:text-[36px] [&>*]:drop-shadow-[0_0_2px_rgba(0,0,0,0.6)]">
        <div className="absolute left-4 top-20 flex flex-col gap-1 sm:left-8 lg:left-12">
          <Osd text={`${SYM.LINK_QUALITY}2:99`} />
          <Osd text={`${SYM.RSSI}98`} className="hidden sm:inline-flex" />
        </div>
        {/* above the hero's text (positioned, later in the page), whose top padding covers
            this spot and would take the pilot's taps; the rest of it lets them through */}
        <div className="absolute left-1/2 top-20 z-10 flex -translate-x-1/2 flex-col items-center gap-1">
          <div className="flex items-center gap-[0.3em]">
            <span className="inline-block size-[0.5em] animate-blink rounded-full bg-red-500" />
            <Osd text={`REC ${SYM.FLY_M}${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`} />
          </div>
          {/* phones: the supporters one at a time, as the pilot (wider screens have the crawl) */}
          {supporters && <SupporterPilot names={supporters} hop={hops} className="whitespace-nowrap md:hidden" />}
        </div>
        <div className="absolute right-4 top-20 flex flex-col items-end gap-1 sm:right-8 lg:right-12">
          <Osd text={`${Number(volts) > 15 ? SYM.BATT_FULL : SYM.BATT_5}${volts}${SYM.VOLT}`} />
          <Osd text={`12.4${SYM.AMP}`} className="hidden sm:inline-flex" />
        </div>

        <Osd
          text={`${SYM.SPEED}${speed}${SYM.KPH}`}
          className="absolute left-4 top-1/2 hidden -translate-y-1/2 sm:left-8 md:inline-flex lg:left-12"
        />
        <Osd
          text={`${SYM.ALTITUDE}${alt}.4${SYM.M}`}
          className="absolute right-4 top-1/2 hidden -translate-y-1/2 sm:right-8 md:inline-flex lg:right-12"
        />

        <div className={cn("absolute bottom-6 left-4 flex flex-col gap-1 sm:left-8 lg:left-12", ticker && "md:bottom-[47px] xl:bottom-[64px]")}>
          <Osd text="ACRO" />
          <Osd text="BF 2025.12" className="hidden sm:inline-flex" />
        </div>
        <div
          className={cn(
            "absolute bottom-6 right-4 flex flex-col items-end gap-1 sm:right-8 lg:right-12",
            ticker && "md:bottom-[47px] xl:bottom-[64px]",
          )}
        >
          <Osd text={`${SYM.ARROW_NORTH_WEST}${SYM.HOMEFLAG}128${SYM.M}`} />
          <Osd text={`CH ${current.channel}`} className="hidden sm:inline-flex" />
        </div>
      </div>

      {/* title */}
      <div className="container relative flex flex-col items-center px-6 pb-24 pt-36 text-center sm:pt-28">
        <div
          className="relative mb-8 w-[min(72vw,26rem)]
          before:absolute before:inset-x-0 before:top-1/2 before:-z-10 before:h-40 before:-translate-y-1/2 before:rounded-full before:bg-gradient-radial before:from-blue-900/60 before:blur-2xl"
        >
          <Image
            src="/libfpv-logo.svg"
            alt="libfpv"
            width={528}
            height={80}
            priority
            className="h-auto w-full drop-shadow-[0_0_1.25rem_rgba(255,255,255,0.35)] [image-rendering:pixelated]"
          />
        </div>

        <h1 className="max-w-4xl text-balance text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-7xl">
          {t.rich("title", {
            ...tags,
            accent: (chunks) => (
              <span className="bg-gradient-to-r from-white via-amber-200 to-amber-300 bg-clip-text text-transparent">{chunks}</span>
            ),
          })}
        </h1>
        <p className="mt-6 max-w-2xl text-balance text-base text-white/80 sm:text-lg lg:text-xl">
          {t.rich("lead", { ...tags, b: (chunks) => <span className="font-semibold text-white">{chunks}</span> })}
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg" className="bg-white text-black hover:bg-white/90">
            <a href="#games">
              <Play className="fill-current" />
              {t("watch")}
            </a>
          </Button>
          <Button asChild size="lg" variant="glass">
            <a href={links.github} target="_blank" rel="noreferrer">
              <GithubIcon className="size-5" />
              {t("source")}
              <StarCount stars={stars} className="bg-white/15" />
            </a>
          </Button>
          <Button asChild size="lg" variant="patreon">
            <a href="#support">
              <PatreonIcon />
              {t("support")}
            </a>
          </Button>
        </div>

        {/* channels */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-2" role="tablist" aria-label={t("feed")}>
          {games.map((g, i) => {
            const active = g.id === current.id;
            return (
              <button
                key={g.id}
                role="tab"
                aria-selected={active}
                // the game already playing: go down to its card (games.tsx)
                onClick={() => (active ? document.getElementById(`game-${g.id}`)?.scrollIntoView() : switchTo(i))}
                className={cn(
                  "rounded-full border px-3 py-1 font-osd text-base uppercase tracking-wider transition",
                  active ? "border-white/75 bg-white/75 text-black" : "border-white/25 bg-black/30 text-white/70 hover:border-white/60 hover:text-white",
                )}
              >
                {g.channel} ·{" "}
                {/* short names on phones keep the dial to a few rows as games are added */}
                <span className="sm:hidden">{g.short}</span>
                <span className="hidden sm:inline">{g.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      <a
        href="#games"
        aria-label={t("scroll")}
        className={cn(
          "absolute bottom-24 left-1/2 hidden -translate-x-1/2 animate-float text-white/60 transition hover:text-white sm:block md:bottom-8",
          ticker && "md:bottom-[53px] xl:bottom-[68px]",
        )}
      >
        <ArrowDown className="size-6" />
      </a>

      {supporters && <SupportersTicker names={supporters} calm={calm} />}

    </section>
  );
}

