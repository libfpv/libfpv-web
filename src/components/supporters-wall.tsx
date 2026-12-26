import { useTranslations } from "next-intl";

import { links } from "@/config";
import Reveal from "@/components/reveal";
import { Button } from "@/components/ui/button";
import { PatreonIcon } from "@/components/icons";
import { OsdText, isLatin } from "@/components/osd";
import { cn } from "@/lib/utils";
import { tags } from "@/lib/rich";

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

/**
 * The Support section's full list of libfpv's supporters, the
 * earliest first: a goggles screen (scanlines, vignette, OSD corners) like
 * the hero's, where the same names go by in the crawl.
 */
export default function SupportersWall({ names }: { names: string[] }) {
  const t = useTranslations("support.wall");

  return (
    <Reveal className="mx-auto mt-6 max-w-6xl">
      <div
        id="supporters"
        className="relative isolate scroll-mt-24 overflow-hidden rounded-[2rem] border border-white/10 bg-[#05070d] p-8 text-white shadow-[0_2rem_6rem_-2.5rem_rgba(255,66,77,0.45)] sm:p-10"
      >
        {/* the goggles */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute -left-24 -top-32 size-80 rounded-full bg-patreon/25 blur-3xl" />
          <div className="absolute -bottom-40 right-0 size-96 rounded-full bg-blue-900/40 blur-3xl" />
          <div className="scanlines absolute inset-0 opacity-50" />
          <div className="vignette absolute inset-0 opacity-60" />
        </div>

        {/* OSD corners */}
        <div aria-hidden className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[18px]">
          <span className="flex items-center gap-[0.4em]">
            <span className="inline-block size-[0.45em] animate-blink rounded-full bg-patreon" />
            <OsdText text={t("osd")} />
          </span>
          <OsdText text={t("count", { count: names.length })} className="text-bf" />
        </div>

        <h3 className="mt-6 text-2xl font-extrabold tracking-tight sm:text-3xl">{t("title")}</h3>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/65 sm:text-base">{t.rich("body", tags)}</p>

        {names.length ? (
          <ol className="mt-8 flex flex-wrap gap-2.5">
            {names.map((n, i) => (
              <li
                key={`${i}-${n}`}
                className="flex items-baseline gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 transition hover:border-patreon/60 hover:bg-patreon/10"
              >
                <span className="font-osd text-base text-white/40">{pad(i + 1)}</span>
                <span className={cn("osd-text leading-none", isLatin(n) ? "text-2xl" : "text-xl")}>{n}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="mt-8 flex flex-col items-start gap-5 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span aria-hidden className="osd-text animate-blink text-3xl text-white/80">
                {"_"}
              </span>
              <p className="osd-text text-2xl leading-tight">{t.rich("empty", tags)}</p>
            </div>
            <Button asChild variant="patreon" className="shrink-0">
              <a href={links.patreon} target="_blank" rel="noreferrer">
                <PatreonIcon />
                {t("first")}
              </a>
            </Button>
          </div>
        )}
      </div>
    </Reveal>
  );
}
