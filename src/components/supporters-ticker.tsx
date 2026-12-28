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
/** The chance that a joke follows a supporter slot (a name, or the call to become the first supporter). */
const JOKE_CHANCE = 0.3;
/** The most supporter slots in a row: after this many, a joke follows for sure. */
const MAX_GAP = 3;
/**
 * Where an opening joke too long for the screen starts as the page loads, as
 * a share of the crawl's width: far enough right that its beginning stays on
 * screen a while to be read, and its end comes in as the crawl moves. Phones
 * get the right half; wider screens, which fit far more text, the right two
 * thirds.
 */
const leadStart = (width: number) => (width < 768 ? 0.5 : 1 / 3);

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

/** The jokes' seed: one per page load, the same for every render after it. */
let pageSeed: { seed: number } | null = null;
const browserSeed = () => (pageSeed ??= { seed: Math.floor(Math.random() * 2 ** 32) });
const noSubscribe = () => () => {};

/**
 * One run of the crawl: the supporters' names (or the call to become the
 * first one), repeated to fill the screen. With a seed, libfpv anecdotes
 * from the integrations' logs turn up between them, with 1 to MAX_GAP
 * names (or calls to become the first supporter) between two jokes. The run
 * opens with a joke (`lead`), which is on screen from its first letter as
 * the page loads. With no supporters yet, a joke follows every call to become
 * the first one, so it never shows twice in a row. No seed (the server's render and the first one in the browser): no
 * jokes.
 */
function buildRun(names: string[], empty: string, jokes: string[], page: { seed: number } | null) {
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
    // the opening joke: any of them (the deck is shuffled)
    const lead = deck.pop()!;
    push({ text: lead, joke: true, lead: true });
  }
  // Each supporter slot (a name, or the call to become the first supporter)
  // may be followed by a joke, and after MAX_GAP slots in a row it must be:
  // so 1 to MAX_GAP slots between jokes, the seam into the next run (which
  // opens with the lead) included, while the deck lasts. With no supporters
  // yet, the call to become the first one never shows twice in a row: a joke
  // follows each one.
  const maxGap = names.length ? MAX_GAP : 1;
  let gap = 0;
  let slot = 0;
  do {
    push({ text: names.length ? names[slot++ % names.length] : empty });
    gap++;
    if (random && deck.length && (gap >= maxGap || random() < JOKE_CHANCE)) {
      push({ text: deck.pop()!, joke: true });
      gap = 0;
    }
  } while (cells < minCells || run[run.length - 1].joke);
  return { run, cells };
}

/**
 * The hero's news crawl: libfpv's supporters going by along the
 * bottom of the goggles, in the OSD font, like a TV channel's, with a libfpv
 * anecdote now and then. It leads to the Support section.
 *
 * The crawl moves a whole cell at a time, as an OSD redraws its grid. It
 * moves by transform alone (the compositor's work, no repaint), so it keeps
 * moving on the slow screens that calm the goggles; only with reduced motion
 * does it hold still.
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
  // longer than the room, starting at leadStart with its end cut off, coming
  // in as the crawl moves (held still, just past the left fade). The crawl starts part way through its loop (a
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
    const left = width * 0.025 + cell;
    const whole = width * 0.94 - cell - lead.offsetWidth;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // held still, a long lead never comes in: show as much of it as fits
    const start = whole >= left ? whole : still ? left : width * leadStart(width);
    // block by block, like a real OSD: one step a cell (in the fallback font,
    // which isn't on the grid, about one)
    tr.style.animationTimingFunction = `steps(${Math.max(1, Math.round(half / cell))})`;
    // the CSS stops every animation with reduced motion: then the inline transform shows
    if (still) {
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
      className="group absolute inset-x-0 bottom-0 z-10 flex h-[1.6em] items-stretch overflow-hidden border-t border-white/10 bg-black/60 text-[18px] text-white xl:text-[27px]"
    >
      <span
        ref={view}
        aria-hidden
        data-layout-clip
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
