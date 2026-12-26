"use client";

import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import Osd, { OsdText, SYM } from "@/components/osd";

/** The crawl's speed, in OSD cells a second. */
const CELLS_PER_SECOND = 4;
/** The run repeats its names until it is at least this many cells long, so one run spans a 4K screen. */
const MIN_CELLS = 200;
/** With jokes in it, the run is longer, so one comes back only every few minutes (at 4 cells a second). */
const MIN_CELLS_JOKES = 600;
/** The chance that a slot of the run is a joke (never two in a row, never the first). */
const JOKE_CHANCE = 0.3;
/**
 * How much longer than the room on screen the opening joke may be: its end
 * is then cut off at first and comes in as the crawl moves.
 */
const LEAD_OVERFLOW = 1.15;

/**
 * The longest opening joke for this window as the page loads: the room
 * between the crawl's fades (2.5% and 94% of the screen's width), a cell
 * clear of each, minus its " · ", times LEAD_OVERFLOW. Cells are 12 px,
 * 18 px from xl (1280 px) up.
 */
function fittingCells() {
  const width = window.innerWidth;
  const cell = width >= 1280 ? 18 : 12;
  return Math.floor(((width * 0.915) / cell - 5) * LEAD_OVERFLOW);
}
/** A pilot name longer than this many cells is cut, so it stays on a phone's screen. */
const PILOT_CELLS = 16;

type Item = { text: string; joke?: boolean; lead?: boolean };

/** A small seeded PRNG (mulberry32), so a run is the same on every render. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The jokes' seed and the room for the opening one: one per page load, the same for every render after it. */
let pageSeed: { seed: number; leadCells: number } | null = null;
const browserSeed = () => (pageSeed ??= { seed: Math.floor(Math.random() * 2 ** 32), leadCells: fittingCells() });
const noSubscribe = () => () => {};

/**
 * One run of the crawl: the supporters' names (or the call to become the
 * first one), repeated to fill the screen. With a seed, libfpv anecdotes
 * from the integrations' logs turn up now and then: between the names, or
 * in place of a call to become the first supporter. The run opens with a
 * short one (`lead`), which is on screen from its first letter as the page
 * loads. No seed (the server's render and the first one in the browser): no
 * jokes.
 */
function buildRun(names: string[], empty: string, jokes: string[], page: { seed: number; leadCells: number } | null) {
  const random = page === null ? null : rng(page.seed);
  // a shuffled deck, so no joke repeats within a run
  const deck = [...jokes];
  if (random) {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
  }
  const minCells = random && deck.length ? MIN_CELLS_JOKES : MIN_CELLS;
  const run: Item[] = [];
  let cells = 0;
  const push = (item: Item) => {
    run.push(item);
    cells += item.text.length + 3; // the text and " · "
  };
  if (random && deck.length) {
    // the opening joke: one that fits whole on this screen, else the shortest
    const fits = deck.filter((j) => j.length <= page!.leadCells);
    const lead = fits.length
      ? fits[Math.floor(random() * fits.length)]
      : deck.reduce((a, b) => (b.length < a.length ? b : a));
    deck.splice(deck.indexOf(lead), 1);
    push({ text: lead, joke: true, lead: true });
  }
  const joke = () => random !== null && deck.length > 0 && run.length > 0 && !run[run.length - 1].joke && random() < JOKE_CHANCE;
  do {
    if (names.length) {
      for (const n of names) {
        push({ text: n });
        if (joke()) push({ text: deck.pop()!, joke: true });
      }
    } else {
      push(joke() ? { text: deck.pop()!, joke: true } : { text: empty });
    }
  } while (cells < minCells);
  return { run, cells };
}

/**
 * The hero's news crawl (md and up): libfpv's supporters going by along the
 * bottom of the goggles, in the OSD font, like a TV channel's, with a libfpv
 * anecdote now and then. It leads to the Support section.
 *
 * The crawl moves by transform alone (the compositor's work, no repaint), so
 * it keeps moving on the slow screens that calm the goggles; only with
 * reduced motion does it hold still.
 */
export function SupportersTicker({ names }: { names: string[] }) {
  const t = useTranslations("hero.supporters");
  // In Ukrainian the whole crawl is in the fallback font: most of it is
  // Cyrillic, which the OSD font can't draw, and Latin names or game titles
  // in the OSD font beside it looked out of place.
  const fallback = useLocale() === "uk";
  const jokes = t.raw("jokes") as string[];
  const empty = t("empty");

  // picked in the browser only, so the server's HTML and hydration agree
  const page = useSyncExternalStore(noSubscribe, browserSeed, () => null);

  // the track holds two runs and slides by one, so it loops without a seam
  const { run, cells } = useMemo(() => buildRun(names, empty, jokes, page), [names, empty, jokes, page]);

  // As the page loads, the opening joke is on screen from its first letter:
  // whole and as far right as it fits (so it stays whole longest), or, when
  // longer than the room, just past the left fade with its end cut off until
  // the crawl brings it in. The crawl starts part way through its loop (a
  // negative delay), or, held still, is shifted there. Either way the lead is
  // the second run's, so the first run's end fills the bar to its left.
  const view = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const v = view.current;
    const tr = track.current;
    const lead = tr?.querySelector<HTMLElement>("[data-lead]");
    if (!v || !tr || !lead) return;
    const width = v.clientWidth;
    const half = tr.scrollWidth / 2; // one run
    const cell = lead.offsetHeight * (2 / 3); // an OSD cell is 2/3 of its height
    // between the fades (2.5% and 94%), a cell clear of each
    const start = Math.max(width * 0.025 + cell, width * 0.94 - cell - lead.offsetWidth);
    // the CSS stops every animation with reduced motion: then the inline transform shows
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      tr.style.transform = `translate3d(${start - half}px,0,0)`;
      tr.style.animationDelay = "";
    } else {
      // the second run's lead (at `half`) ends up at `start`
      tr.style.transform = "";
      tr.style.animationDelay = `${-((half - start) / half) * (cells / CELLS_PER_SECOND)}s`;
    }
  }, [run, cells]);

  return (
    <a
      href="#support"
      aria-label={names.length ? t("aria", { names: names.join(", ") }) : t("ariaEmpty")}
      className="group absolute inset-x-0 bottom-0 z-10 hidden h-[1.6em] items-stretch overflow-hidden border-t border-white/10 bg-black/60 text-[18px] text-white md:flex xl:text-[27px]"
    >
      <span
        ref={view}
        aria-hidden
        className="relative flex min-w-0 flex-1 items-center overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_2.5%,black_94%,transparent)]"
      >
        <span
          ref={track}
          className="flex w-max shrink-0 animate-drift will-change-transform group-hover:[animation-play-state:paused]"
          style={{ animationDuration: `${cells / CELLS_PER_SECOND}s` }}
        >
          {[0, 1].map((copy) => (
            <span key={copy} className="flex items-center">
              {run.map((item, i) => (
                <span key={i} className="flex items-center" data-lead={item.lead && copy === 1 ? "" : undefined}>
                  <OsdText
                    text={item.text}
                    fallback={fallback}
                    className={cn("transition-opacity group-hover:opacity-100", item.joke ? "opacity-70" : "opacity-90")}
                  />
                  {fallback ? (
                    <OsdText text=" · " fallback className="opacity-60" />
                  ) : (
                    <Osd text={` ${SYM.DOT} `} className="opacity-60" />
                  )}
                </span>
              ))}
            </span>
          ))}
        </span>
      </span>
    </a>
  );
}

/**
 * On phones, where a crawl would fight the channel dial for room: one
 * supporter at a time as the feed's pilot, the OSD's pilot name element,
 * passing to the next on every channel hop (`hop`).
 */
export function SupporterPilot({ names, hop, className }: { names: string[]; hop: number; className?: string }) {
  const t = useTranslations("hero.supporters");
  const name = names.length ? names[hop % names.length] : t("you");
  const shown = name.length > PILOT_CELLS ? `${name.slice(0, PILOT_CELLS - 2)}..` : name;
  return (
    // the OSD around it is hidden from screen readers; the Support section lists the names
    <a href="#support" tabIndex={-1} className={cn("pointer-events-auto inline-flex items-center gap-[0.6667em]", className)}>
      <OsdText text={t("pilot")} className="opacity-70" />
      <OsdText key={name} text={shown} className="animate-in fade-in-0 duration-300" />
    </a>
  );
}
