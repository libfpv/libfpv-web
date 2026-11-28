import { ArrowUpRight, TriangleAlert, Users } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { cn } from "@/lib/utils";
import { communityRepo, getCommunityMods, type CommunityLink } from "@/lib/community";
import { tags } from "@/lib/rich";
import Reveal from "@/components/reveal";

const columns = ["download", "source", "media"] as const;

function Links({ items, className }: { items: CommunityLink[]; className?: string }) {
  if (!items.length) return <span className="text-muted-foreground/60">—</span>;
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {items.map((l) => (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noreferrer nofollow"
          className="inline-flex items-center gap-0.5 rounded-full border bg-background px-2.5 py-0.5 text-sm font-medium transition hover:border-foreground/40 hover:text-bf"
        >
          {l.name}
          <ArrowUpRight className="size-3.5 opacity-60" />
        </a>
      ))}
    </span>
  );
}

/**
 * The libfpv mods other people made (libfpv-games' community.json), with a
 * plain warning that they're not ours. A card per mod on phones, a table from
 * md up. Renders nothing if the list can't be read.
 */
export default async function CommunityMods({ className }: { className?: string }) {
  const [mods, t] = await Promise.all([getCommunityMods(), getTranslations("community")]);
  if (!mods.length) return null;

  const grid = "md:grid md:grid-cols-[minmax(9rem,1.1fr)_1.4fr_1fr_1fr_1fr] md:items-center md:gap-4";

  return (
    <Reveal className={className}>
      <div id="community" className="scroll-mt-24">
        <div className="flex items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-card">
            <Users className="size-5" />
          </div>
          <h3 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t.rich("title", tags)}</h3>
        </div>
        <p className="mt-3 max-w-3xl text-muted-foreground">{t.rich("description", tags)}</p>

        <div
          role="note"
          className="mt-5 flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm leading-6 text-amber-900 dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 size-5 shrink-0" />
          <p>{t.rich("warning", { ...tags, strong: (c) => <strong className="font-semibold">{c}</strong> })}</p>
        </div>

        <div className="mt-6 md:rounded-2xl md:border md:bg-card/50">
          <div
            aria-hidden
            className={cn(
              "hidden border-b px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground",
              grid,
            )}
          >
            <span>{t("game")}</span>
            <span>{t("download")}</span>
            <span>{t("source")}</span>
            <span>{t("media")}</span>
            <span>{t("author")}</span>
          </div>
          <ul className="space-y-3 md:space-y-0 md:divide-y">
            {mods.map((m) => (
              <li
                key={m.game}
                className={cn("rounded-xl border bg-card/50 p-4 md:rounded-none md:border-0 md:bg-transparent md:px-5", grid)}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 md:block">
                  <p className="font-bold">{m.game}</p>
                  {/* the author sits by the title on phones, in its own column from md up */}
                  <p className="text-sm text-muted-foreground md:hidden">
                    {t("by")}{" "}
                    {m.authors.map((a, i) => (
                      <span key={a.url}>
                        {i > 0 && ", "}
                        <a href={a.url} target="_blank" rel="noreferrer nofollow" className="font-medium text-foreground underline-offset-4 hover:underline">
                          {a.name}
                        </a>
                      </span>
                    ))}
                  </p>
                </div>
                {/* one label column per card, as wide as its longest label in this language */}
                <dl className="mt-3 grid grid-cols-[max-content_1fr] items-start gap-x-4 gap-y-2 md:contents">
                  {columns.map((c) => (
                    <div key={c} className="contents md:block">
                      <dt className="pt-0.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:sr-only">
                        {t(c)}
                      </dt>
                      <dd>
                        <Links items={m[c]} />
                      </dd>
                    </div>
                  ))}
                  <div className="hidden md:block">
                    <dt className="sr-only">{t("author")}</dt>
                    <dd>
                      <Links items={m.authors} />
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-4 text-sm text-muted-foreground">
          {t.rich("add", {
            ...tags,
            link: (c) => (
              <a href={communityRepo} target="_blank" rel="noreferrer" className="font-medium text-foreground underline-offset-4 hover:underline">
                {c}
              </a>
            ),
          })}
        </p>
      </div>
    </Reveal>
  );
}
