import { readdirSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { games } from "@/data/games";

// Every locale has its dictionary (src/navigation.ts can't load outside Next.js).
const locales = readdirSync("dicts").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));

/**
 * Every page, in every language, must fit every screen from a small phone to a
 * desktop: no text or control may run past the screen's edge, or be cut off by
 * a box it overflows. Long words, file names and hashes must wrap. See "Fits
 * every screen" in AGENTS.md.
 *
 * Allowed: text inside a box that scrolls (overflow-x: auto/scroll, like a
 * code block), text ending in an ellipsis (`truncate`), and anything inside an
 * element marked `data-layout-clip` (a ticker or carousel that is meant to run
 * past its edges), and text hidden for screen readers only (`sr-only`).
 */

const viewports = [
  { name: "phone-small", width: 320, height: 568 },
  { name: "phone", width: 375, height: 667 },
  { name: "phone-large", width: 430, height: 932 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1280, height: 720 },
  { name: "desktop", width: 1920, height: 1080 },
];

const pages = [
  "/",
  "/games",
  ...games.flatMap((g) => [`/games/${g.id}`, ...(g.hosted ? [`/games/${g.id}/install`] : []), ...(g.romBuild ? [`/games/${g.id}/build`] : [])]),
];

type Problem = { what: string; where: string; by: number };

/** Runs in the page: everything that runs past the screen or past a box clipping it. */
function findOverflow(): Problem[] {
  const vw = document.documentElement.clientWidth;
  const slack = 1;
  const problems: Problem[] = [];

  const describe = (el: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 4).join(".") : "";
      parts.unshift(e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + (cls ? `.${cls}` : ""));
    }
    return parts.join(" > ");
  };

  const invisible = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return true;
      // Visually hidden for screen readers only (`sr-only`).
      if (s.position === "absolute" && s.clip === "rect(0px, 0px, 0px, 0px)") return true;
    }
    return false;
  };

  /**
   * How far the box [left, right] of `el` runs out of the boxes that clip it
   * and, what is left of it, out of the screen (0: it fits). `media` (images,
   * video) may be cropped by their box: only what shows must fit the screen.
   */
  const overflowOf = (el: Node, left: number, right: number, media = false) => {
    let by = 0;
    let l = left;
    let r = right;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      if (a.hasAttribute("data-layout-clip")) return 0;
      const s = getComputedStyle(a);
      if (s.overflowX === "visible") continue;
      const box = a.getBoundingClientRect();
      // A box that scrolls (a code block) or ends its text with an ellipsis
      // (`truncate`) may hold more than it shows.
      const shows = s.overflowX === "auto" || s.overflowX === "scroll" || s.textOverflow === "ellipsis" || media;
      if (!shows) by = Math.max(by, r - box.right, box.left - l);
      l = Math.max(l, box.left);
      r = Math.min(r, box.right);
      if (r <= l) return by;
    }
    return Math.max(by, r - vw, -l);
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || !n.textContent?.trim() || parent.closest("script, style, noscript, template")) continue;
    if (invisible(parent)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const by = overflowOf(n, r.left, r.right);
      if (by > slack) {
        problems.push({ what: `text "${n.textContent.trim().slice(0, 50)}"`, where: describe(parent), by: Math.round(by) });
        break;
      }
    }
  }

  for (const el of document.querySelectorAll("a, button, input, select, textarea, img, video, svg")) {
    if (el.closest("svg") !== el && el.tagName.toLowerCase() === "svg") continue;
    if (invisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const by = overflowOf(el, r.left, r.right, /^(img|video)$/i.test(el.tagName));
    if (by > slack) problems.push({ what: el.tagName.toLowerCase(), where: describe(el), by: Math.round(by) });
  }

  const sw = document.documentElement.scrollWidth;
  if (sw > vw + slack) problems.unshift({ what: `page is ${sw}px wide`, where: "html", by: sw - vw });
  return problems;
}

/** Scrolls through the page so everything that appears on scroll (Reveal) has appeared. */
async function revealAll(page: Page) {
  await page.evaluate(async () => {
    // No transitions: measure where things end up, not where they come from.
    const style = document.createElement("style");
    style.textContent = "*, *::before, *::after { transition: none !important; }";
    document.head.append(style);
    const step = window.innerHeight / 2;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 30));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(300);
}

for (const locale of locales) {
  for (const path of pages) {
    test(`${locale} ${path} fits every screen`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL! }]);
      // Only this server: the analytics script is on the VPS, which some CI
      // runners can't reach, and a request that hangs holds back `load`.
      const { origin } = new URL(baseURL!);
      await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== origin, (route) => route.abort());
      const found: string[] = [];
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const res = await page.goto(path, { waitUntil: "load" });
        expect(res?.ok(), `${path} answered ${res?.status()}`).toBeTruthy();
        await revealAll(page);
        for (const p of await page.evaluate(findOverflow)) found.push(`${vp.name} ${vp.width}px: ${p.what} overflows by ${p.by}px at ${p.where}`);
      }
      expect(found, `${locale} ${path}`).toEqual([]);
    });
  }
}
