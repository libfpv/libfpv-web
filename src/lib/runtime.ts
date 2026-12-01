import { links } from "@/config";

/**
 * The libfpv runtime: what players of a split-build mod (`runtime: true` in
 * data/games.ts) install before the mod. It holds libfpv-server, the OSD
 * fonts and the presets of every released libfpv version, so the newest
 * installer covers every mod (libfpv's docs/INTEGRATION.md, "Split builds").
 */
export type Runtime = {
  /** "libfpv-runtime-1.2.1-setup.exe"; none when GitHub couldn't be read. */
  file?: string;
  /** The installer's version ("1.2.1"). */
  version?: string;
  /** The installer itself, or the release page when it couldn't be found. */
  url: string;
  /** The release page, with the runtime's README and source. */
  page: string;
  size?: number;
  /** The oldest runtime the mod's build works with ("1.2.1"), when known. */
  needs?: string;
};

type GithubRelease = {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; size: number; browser_download_url: string }[];
};

const SETUP = /^libfpv-runtime-(\d+\.\d+\.\d+)-setup\.exe$/;

/** -1, 0 or 1, for "1.2.1"-style versions. */
function compare(a: string, b: string) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/**
 * The newest released runtime installer, read from libfpv's GitHub releases
 * at most once an hour (ISR), like the star count. `needs` is the version the
 * mod was built with: if the newest installer is somehow older, or GitHub
 * can't be reached, the link goes to a release page instead of a file.
 */
export async function getRuntime(needs?: string): Promise<Runtime> {
  const releases = `${links.github}/releases`;
  const fallback: Runtime = {
    url: needs ? `${releases}/tag/v${needs}` : `${releases}/latest`,
    page: needs ? `${releases}/tag/v${needs}` : `${releases}/latest`,
    version: needs,
    needs,
  };

  const repo = links.github.replace("https://github.com/", "");
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=20`, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return fallback;
    const list = (await res.json()) as GithubRelease[];
    for (const r of list) {
      if (r.draft || r.prerelease) continue;
      const asset = r.assets.find((a) => SETUP.test(a.name));
      if (!asset) continue;
      const version = SETUP.exec(asset.name)![1];
      if (needs && compare(version, needs) < 0) return fallback;
      return { file: asset.name, version, url: asset.browser_download_url, page: r.html_url, size: asset.size, needs };
    }
    return fallback;
  } catch {
    return fallback;
  }
}
