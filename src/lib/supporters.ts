import { links } from "@/config";

/**
 * libfpv's supporters, from the Supporters section of its README.
 * libfpv's tools/patreon-supporters.py writes that section (and the mods'
 * About tab) from Patreon, so this site needs no Patreon token: the list
 * changes here when libfpv's README does.
 */
const README = `${links.github.replace("https://github.com/", "https://raw.githubusercontent.com/")}/main/README.md`;
const BEGIN = "<!-- supporters -->";
const END = "<!-- /supporters -->";

/**
 * The supporters' names, the earliest first, refreshed at most once an hour
 * (ISR). An empty list while there are none; null if the README can't be
 * read, and then the site shows no list at all rather than a wrong "none".
 */
export async function getSupporters(): Promise<string[] | null> {
  try {
    const res = await fetch(README, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const md = await res.text();
    const a = md.indexOf(BEGIN);
    const b = md.indexOf(END);
    if (a < 0 || b < a) return null;
    return parseSupporters(md.slice(a + BEGIN.length, b));
  } catch {
    return null;
  }
}

/**
 * The section's one line: "A, B and C." (names Markdown-escaped), or the
 * italic "_None for now..._" while there are none.
 */
export function parseSupporters(section: string): string[] {
  const text = section.trim();
  // an escaped name starts with a backslash, never with "_"
  if (!text || text.startsWith("_")) return [];
  const list = text.replace(/\.$/, "");
  const and = list.lastIndexOf(" and ");
  const names = and < 0 ? [list] : [...list.slice(0, and).split(", "), list.slice(and + " and ".length)];
  return names.map((n) => latinize(n.replace(/\\(.)/g, "$1").trim())).filter(Boolean);
}

// Cyrillic to Latin, roughly as Ukrainian passports spell it, with Russian's
// and Belarusian's own letters added. Approximate on purpose: it only has to
// read well in the OSD font, which has no Cyrillic.
const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ё: "io", ж: "zh",
  з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ў: "u", ф: "f", х: "kh", ц: "ts", ч: "ch",
  ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "iu", я: "ia",
};

/** A name with its Cyrillic letters spelled in Latin ones (Олександр: Oleksandr); other scripts stay. */
export function latinize(name: string) {
  return Array.from(name, (ch) => {
    const lower = ch.toLowerCase();
    const latin = CYRILLIC[lower];
    if (latin === undefined) return ch;
    return ch === lower ? latin : latin.charAt(0).toUpperCase() + latin.slice(1);
  }).join("");
}
