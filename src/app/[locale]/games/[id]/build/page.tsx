import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { ChevronRight } from "lucide-react";

import { games, getGame } from "@/data/games";
import { getStars } from "@/lib/github";
import { plain, tags } from "@/lib/rich";
import { Link } from "@/navigation";
import Header from "@/components/header";
import Footer from "@/components/footer";
import RomBuilder from "@/components/rom-builder";
import { FeedBackdrop } from "@/components/game-bits";

type Props = { params: Promise<{ locale: string; id: string }> };

/**
 * /games/<id>/build: a game whose download would contain the game's own
 * assets is built here for each player from their own ROM (`romBuild`,
 * lib/builds.ts). The page is static; the form and the build's progress
 * (#<id>.<key>) are components/rom-builder.tsx.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return games.filter((g) => g.romBuild).map((g) => ({ id: g.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, id } = await params;
  const game = getGame(id);
  if (!game?.romBuild) return {};
  const t = await getTranslations({ locale, namespace: "romBuild" });
  const title = t("metaTitle", { game: game.title });
  const description = plain(t.raw("metaDescription") as string).replace("{game}", game.title);
  return {
    title,
    description,
    alternates: { canonical: `/games/${id}/build` },
    openGraph: {
      title,
      description,
      siteName: "libfpv",
      type: "website",
      locale,
      url: `/games/${id}/build`,
      images: [{ url: `/games/${game.media}.jpg`, alt: game.title }],
    },
  };
}

export default async function BuildPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const game = getGame(id);
  if (!game?.romBuild) notFound();

  const [stars, t, tp, messages] = await Promise.all([getStars(), getTranslations("romBuild"), getTranslations("gamePage"), getMessages()]);

  return (
    <>
      <Header stars={stars} />
      <main>
        <section id="top" className="relative isolate overflow-hidden bg-black text-white">
          <FeedBackdrop media={game.media} />
          <div className="container pb-14 pt-28 lg:pb-20 lg:pt-36">
            <nav aria-label={tp("breadcrumb")} className="flex flex-wrap items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-white/60">
              <Link href="/games" className="transition hover:text-white">
                {tp("allGames")}
              </Link>
              <ChevronRight className="size-4" aria-hidden />
              <Link href={`/games/${game.id}`} className="transition hover:text-white">
                {game.short}
              </Link>
              <ChevronRight className="size-4" aria-hidden />
              <span className="text-white/90" aria-current="page">
                {t("eyebrow")}
              </span>
            </nav>
            <h1 className="mt-5 max-w-3xl text-balance text-4xl font-extrabold tracking-tight sm:text-5xl">{t("title", { game: game.title })}</h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-white/80">{t.rich("lead", { ...tags, rom: game.romBuild.rom.name })}</p>
          </div>
        </section>

        <section className="relative py-14 lg:py-20">
          <div className="container max-w-3xl">
            {/* only this page's client component needs these texts: not sent with every page (layout.tsx) */}
            <NextIntlClientProvider messages={{ romBuild: messages.romBuild }}>
              <RomBuilder
                game={{ id: game.id, title: game.title, short: game.short, repo: game.repo, romBuild: game.romBuild, pilot: game.pilot }}
              />
            </NextIntlClientProvider>
            <div className="mt-14 border-t pt-8">
              <Link href={`/games/${game.id}`} className="text-sm font-medium underline-offset-4 hover:underline">
                ← {t("back", { game: game.short })}
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
