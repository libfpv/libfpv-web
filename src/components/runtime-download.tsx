import { ArrowUpRight, Download, Layers } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatSize } from "@/lib/releases";
import type { Runtime } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * The libfpv runtime's download, in its own cyan (`rt`), always placed just
 * above the mod's own files: players of a split-build mod (`runtime: true` in
 * data/games.ts) install it first, once for every libfpv game. It links
 * straight to the installer on libfpv's GitHub release, so it isn't counted
 * among the mod's downloads.
 *
 * `row` is a line of the game page's download card; `hero` is the install
 * page's button over the dark backdrop.
 */
export default function RuntimeDownload({
  runtime,
  variant = "row",
  className,
}: {
  runtime: Runtime;
  variant?: "row" | "hero";
  className?: string;
}) {
  const t = useTranslations("gamePage.download.runtime");
  const locale = useLocale();
  const label = runtime.file ?? t("name");
  const hint = [t("once"), runtime.needs && t("needs", { version: runtime.needs })].filter(Boolean).join(" · ");

  if (variant === "hero") {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>
        <Button asChild size="lg" className="bg-rt text-rt-foreground hover:bg-rt/90">
          <a href={runtime.url} title={label}>
            <Download />
            <span className="truncate">{label}</span>
            {runtime.size !== undefined && <span className="whitespace-nowrap font-normal opacity-70">{formatSize(locale, runtime.size)}</span>}
          </a>
        </Button>
        <span className="text-sm text-white/70">
          <span className="font-semibold text-cyan-300">{t("badge")}</span> · {hint}
        </span>
      </div>
    );
  }

  return (
    <a
      href={runtime.url}
      className={cn(
        "group flex items-center gap-4 rounded-2xl border border-rt/40 bg-rt/[0.06] p-4 transition hover:-translate-y-0.5 hover:border-rt/70 hover:shadow-lg",
        className,
      )}
    >
      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-rt/30 bg-rt/10">
        <Layers className="size-5 text-rt" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{t("name")}</span>
          <span className="rounded-full bg-rt/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rt">{t("badge")}</span>
        </div>
        <div className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {label}
          {runtime.size !== undefined && (
            <>
              {" · "}
              <span className="whitespace-nowrap">{formatSize(locale, runtime.size)}</span>
            </>
          )}
        </div>
        <div className="text-xs text-muted-foreground/80">{hint}</div>
      </div>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-rt" />
    </a>
  );
}
