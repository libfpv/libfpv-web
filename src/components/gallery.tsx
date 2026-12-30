"use client";
/* eslint-disable @next/next/no-img-element -- small stills and YouTube thumbnails, shown as is */

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight, Expand, Play, X, Youtube } from "lucide-react";
import { useTranslations } from "next-intl";

import type { VideoAuthor } from "@/data/games";
import { cn } from "@/lib/utils";
import GameVideo from "@/components/game-video";

export type GalleryItem =
  | { kind: "clip"; media: string }
  | { kind: "image"; src: string }
  | { kind: "youtube"; id: string; /** Its author, if it isn't libfpv's own video. */ by?: VideoAuthor };

function Thumb({ item, title }: { item: GalleryItem; title: string }) {
  if (item.kind === "clip") return <GameVideo media={item.media} title={title} />;
  if (item.kind === "image") return <img src={item.src} alt="" loading="lazy" className="h-full w-full object-cover" />;
  return (
    <>
      <img src={`https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-white text-black shadow-2xl transition duration-300 group-hover:scale-110">
          <Play className="ml-0.5 size-6 fill-current" />
        </span>
      </span>
    </>
  );
}

function Full({ item, label }: { item: GalleryItem; label: string }) {
  if (item.kind === "clip")
    return (
      <video className="h-full w-full object-contain" autoPlay muted loop playsInline poster={`/games/${item.media}.jpg`} aria-label={label}>
        <source src={`/games/${item.media}.webm`} type="video/webm" />
        <source src={`/games/${item.media}.mp4`} type="video/mp4" />
      </video>
    );
  if (item.kind === "image") return <img src={item.src} alt={label} className="h-full w-full object-contain" />;
  return (
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${item.id}?autoplay=1&rel=0`}
      title={label}
      className="h-full w-full"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
    />
  );
}

const navButton =
  "absolute bottom-4 flex size-12 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2";

/**
 * One item, as large as the screen allows, in a modal. A native <dialog>, as
 * the top layer is the only place safe from <Reveal>: its transform would
 * otherwise make `fixed` mean "inside the gallery", not "on the screen". It
 * also brings Escape, Android's back gesture, and keeping and restoring focus.
 *
 * The dialog itself is the whole screen, so a click that lands on it, and not
 * on something in it, is a click on the margins. The arrows are at the bottom,
 * near the thumbs, on a phone, and in the side margins on anything wider.
 */
function Viewer({
  item,
  label,
  title,
  name,
  onStep,
  onClose,
}: {
  item: GalleryItem;
  label: string;
  title: string;
  name: string;
  /** Not given if there is nothing to step to. */
  onStep?: (d: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("gallery");
  const ref = useRef<HTMLDialogElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  // Closing goes through the dialog (then onClose), for it to restore the focus.
  const close = () => ref.current?.close();

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") onStep?.(1);
      else if (e.key === "ArrowLeft") onStep?.(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStep]);

  // One finger, and not zoomed in: otherwise it's a pinch, or panning the zoomed image.
  const onTouchStart = (e: TouchEvent) => {
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
    touch.current = e.touches.length === 1 && !zoomed ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!touch.current) return;
    const dx = e.changedTouches[0].clientX - touch.current.x;
    const dy = e.changedTouches[0].clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) onStep?.(dx < 0 ? 1 : -1);
  };

  return (
    <dialog
      ref={ref}
      aria-label={name}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => (touch.current = null)}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none touch-pinch-zoom items-center justify-center overflow-hidden bg-black/80 px-3 pb-20 pt-3 text-white outline-none backdrop-blur-md animate-in fade-in-0 backdrop:bg-transparent open:flex sm:px-20 sm:py-6"
    >
      {/* As wide as fits, unless that is too tall: --rest is the height that isn't the item's (paddings, title bar). */}
      <div
        className={cn(
          "overflow-hidden rounded-xl bg-zinc-950 shadow-2xl ring-1 ring-white/15 [--rest:8.75rem] sm:rounded-2xl sm:[--rest:6rem]",
          item.kind === "youtube"
            ? "w-[min(100%,calc((100dvh-var(--rest))*16/9))]"
            : "w-[min(100%,calc((100dvh-var(--rest))*4/3))]",
        )}
      >
        <div className="flex h-12 items-center justify-between gap-3 pl-4 pr-0.5">
          <span className="osd-text min-w-0 flex-1 truncate text-xl">{title}</span>
          {item.kind === "youtube" && item.by && (
            <a
              href={item.by.url}
              target="_blank"
              rel="noreferrer"
              aria-label={t("videoBy", { author: item.by.name })}
              className="flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline"
            >
              <Youtube className="size-4" aria-hidden />
              <span className="sm:hidden">{item.by.name}</span>
              <span className="hidden sm:inline">{t("videoBy", { author: item.by.name })}</span>
            </a>
          )}
          <button
            type="button"
            onClick={close}
            aria-label={t("close")}
            className="flex size-11 shrink-0 items-center justify-center rounded-full transition hover:bg-white/15"
          >
            <X className="size-6" />
          </button>
        </div>
        <div className={cn("w-full bg-black", item.kind === "youtube" ? "aspect-video" : "aspect-[4/3]")}>
          <Full key={label} item={item} label={label} />
        </div>
      </div>
      {onStep && (
        <>
          <button type="button" onClick={() => onStep(-1)} aria-label={t("prev")} className={cn(navButton, "left-4")}>
            <ChevronLeft className="size-6" />
          </button>
          <button type="button" onClick={() => onStep(1)} aria-label={t("next")} className={cn(navButton, "right-4")}>
            <ChevronRight className="size-6" />
          </button>
        </>
      )}
    </dialog>
  );
}

/**
 * The game's clip, video and stills in a grid; any of them opens full size,
 * in a Viewer. The clip leads, larger than the rest. The clip
 * and stills are 4:3 (MEDIA_ASPECT in data/games.ts); YouTube stays 16:9.
 */
export default function Gallery({ items, game }: { items: GalleryItem[]; game: string }) {
  const t = useTranslations("gallery");
  const [open, setOpen] = useState<number | null>(null);
  const hasVideo = items.some((x) => x.kind === "youtube");
  const credits = items.flatMap((x) => (x.kind === "youtube" && x.by ? [x.by] : []));

  const label = (item: GalleryItem, i: number) =>
    item.kind === "clip"
      ? t("clip", { game })
      : item.kind === "youtube"
        ? item.by
          ? t("videoCredited", { game, author: item.by.name })
          : t("video", { game })
        : t("still", { game, n: items.slice(0, i + 1).filter((x) => x.kind === "image").length });

  const step = useCallback(
    (d: number) => setOpen((o) => (o === null ? o : (o + d + items.length) % items.length)),
    [items.length],
  );

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setOpen(i)}
            aria-label={t("open", { item: label(item, i) })}
            className={cn(
              "group relative overflow-hidden rounded-2xl bg-black shadow-lg ring-1 ring-black/10 transition duration-300 hover:-translate-y-0.5 hover:shadow-2xl dark:ring-white/10",
              // The clip leads at double size. With a video next to it, both
              // take a half row each, and the stills line up below.
              i === 0 && (hasVideo ? "col-span-2" : "col-span-2 lg:row-span-2 lg:aspect-auto lg:h-full"),
              item.kind === "youtube" ? "col-span-2 aspect-video" : "aspect-[4/3]",
            )}
          >
            <Thumb item={item} title={game} />
            <span aria-hidden className="scanlines pointer-events-none absolute inset-0 opacity-25" />
            <span aria-hidden className="vignette pointer-events-none absolute inset-0 opacity-40" />
            {item.kind !== "youtube" && (
              <span className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur transition group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
                <Expand className="size-4" />
              </span>
            )}
            <span aria-hidden className="osd-text pointer-events-none absolute bottom-1.5 left-2.5 text-base sm:text-lg">
              {item.kind === "clip" ? "● LIVE" : item.kind === "youtube" ? (item.by ? `VIDEO · ${item.by.name}` : "VIDEO") : `IMG ${String(i).padStart(2, "0")}`}
            </span>
          </button>
        ))}
      </div>

      {credits.map((by) => (
        <p key={by.url} className="mt-4 text-center text-sm text-muted-foreground">
          <a
            href={by.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 font-medium underline underline-offset-4 transition hover:text-foreground"
          >
            <Youtube className="size-4 shrink-0" aria-hidden />
            {t("videoBy", { author: by.name })}
          </a>
        </p>
      ))}

      {open !== null && (
        <Viewer
          item={items[open]}
          label={label(items[open], open)}
          title={`${game} · ${open + 1}/${items.length}`}
          name={t("dialog", { game })}
          onStep={items.length > 1 ? step : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
