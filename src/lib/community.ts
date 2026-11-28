/** Where the community list lives; its release is rebuilt on every push to main. */
export const communityRepo = "https://github.com/libfpv/libfpv-games";
const source = `${communityRepo}/releases/latest/download/community.json`;

export type CommunityLink = { name: string; url: string };

export type CommunityMod = {
  game: string;
  download: CommunityLink[];
  source: CommunityLink[];
  media: CommunityLink[];
  authors: CommunityLink[];
};

const fields = ["download", "source", "media", "authors"] as const;

function links(v: unknown): CommunityLink[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (l): l is CommunityLink =>
      typeof l?.name === "string" && l.name.trim() !== "" && typeof l?.url === "string" && l.url.startsWith("https://"),
  );
}

/**
 * Mods other people built on libfpv, from libfpv-games' community.json, read
 * at most once an hour (ISR), like the star count. Anything malformed is
 * dropped; if GitHub can't be reached, the list is empty and the section hides.
 */
export async function getCommunityMods(): Promise<CommunityMod[]> {
  try {
    const res = await fetch(source, { next: { revalidate: 3600 } });
    if (!res.ok) return [];
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return [];
    return data.flatMap((m) => {
      if (typeof m?.game !== "string" || !m.game.trim()) return [];
      const mod = { game: m.game.trim() } as CommunityMod;
      for (const f of fields) mod[f] = links(m[f]);
      return mod.authors.length ? [mod] : [];
    });
  } catch {
    return [];
  }
}
