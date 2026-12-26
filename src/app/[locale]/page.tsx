import Header from "@/components/header";
import Hero from "@/components/hero";
import Stats from "@/components/stats";
import Games from "@/components/games";
import Features from "@/components/features";
import Social from "@/components/social";
import OpenSource from "@/components/open-source";
import Modders from "@/components/modders";
import Support from "@/components/support";
import Footer from "@/components/footer";
import { setRequestLocale } from "next-intl/server";

import { getStars } from "@/lib/github";
import { getSupporters } from "@/lib/supporters";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [stars, supporters] = await Promise.all([getStars(), getSupporters()]);

  return (
    <>
      <Header stars={stars} />
      <main>
        <Hero stars={stars} supporters={supporters} />
        <Stats />
        <Games />
        <Social />
        <Features />
        <OpenSource stars={stars} />
        <Modders />
        <Support supporters={supporters} />
      </main>
      <Footer />
    </>
  );
}
