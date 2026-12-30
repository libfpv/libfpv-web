/**
 * The games' structure. Their text (subtitle, pitch, highlights, web build
 * steps) lives in dicts/<locale>.json under gameData.<id>. Highlights are what
 * this game's own world brings: its content, its hazards, its people. Not
 * libfpv features (those are in components/features.tsx and apply to every
 * mod), so nothing there should read as exclusive when it isn't.
 */
/**
 * A file players download: an asset of the mod's latest GitHub release, or,
 * for a `hosted` game, a file libfpv.com serves itself (lib/releases.ts).
 */
export type Download = {
  /** The release asset's file name. */
  file: string;
  /** Which system it is for (a key of games.platforms in the dicts, or shown as is). */
  platform: string;
  /**
   * Names the file had before: their /downloads/<id>/<name> links redirect to
   * this one, and their download counts are added to its count.
   */
  formerFiles?: string[];
};

/** A system libfpv.com can build a mod for from the player's own ROM (`romBuild`). */
export type BuildPlatform = "windows" | "macos" | "linux" | "vita";

/**
 * Builds from the player's own ROM, for a mod whose download would contain the
 * game's assets (a decompilation): /games/<id>/build takes the ROM and a
 * system, and a build worker (the mod's `workflow` on GitHub Actions, or a
 * local command when testing) builds the package for that one player
 * (lib/builds.ts).
 */
export type RomBuild = {
  /** What it builds for, in the order shown, and the package each one makes. */
  platforms: Partial<Record<BuildPlatform, { file: string }>>;
  /** The one ROM it builds from: its name and SHA-1 as a big-endian .z64, and its size. */
  rom: { name: string; sha1: string; size: number };
  /** Other dumps of the game, recognized to tell the player what's wrong: SHA-1 (.z64) → a key of romBuild.rom in the dicts. */
  otherRoms: Record<string, string>;
  /** The workflow file in the mod's repository, and the branch it is dispatched on. */
  workflow: string;
  ref: string;
  /** The libfpv the workflow builds with (its repository and branch): with `ref`, what makes a cached package current. */
  libfpv: { repo: string; ref: string };
};

/** A default key and what it does: gamePage.controls.actions.<action> in dicts/*.json. */
export type Control = { keys: string[]; action: string };

/** The author of a video made by someone else, and their channel. */
export type VideoAuthor = { name: string; url: string };

export type Game = {
  /**
   * Also the game's page: /games/<id>. It is the mod's code without "-fpv"
   * (gtasa for gtasa-fpv).
   */
  id: string;
  title: string;
  /** Short name, used where space is tight ("not in GTA IV yet"). */
  short: string;
  /**
   * The mod's public repository. None: the mod's source isn't published, and
   * it is distributed only here (`hosted`).
   */
  repo?: string;
  /** The mod's name ("gtasa-fpv"), shown on the OSD and the download card. */
  repoName: string;
  /**
   * The downloads are hosted on libfpv.com instead of GitHub releases: the
   * mod's release pipeline uploads the ZIP, its install guide (INSTALL.md) and
   * release.json to <LIBFPV_DOWNLOADS_DIR>/<id>/, and the site renders the
   * guide at /games/<id>/install.
   */
  hosted?: boolean;
  /**
   * The mod is a Windows split build that ships only libfpv.dll: players
   * install the libfpv runtime (libfpv-server, the fonts and the presets)
   * first, from libfpv's GitHub releases. Its download is shown above the
   * mod's (lib/runtime.ts, components/runtime-download.tsx).
   */
  runtime?: boolean;
  /**
   * Media in /public/games: <media>.mp4, .webm and .jpg (poster: the clip's
   * exact first frame, see AGENTS.md "Clip posters"). Every clip
   * and gallery still is 4:3 (MEDIA_ASPECT): clips 640x480, stills 800x600.
   * A 16:9 recording is cropped to its centre, where libfpv's OSD lives.
   */
  media: string;
  /**
   * The first libfpv game: its page says "#1 of N libfpv games". Only one
   * game has it; the others' order on the site changes, so they get no number.
   */
  first?: true;
  /**
   * Only the systems the mod is playable on ("Windows", "macOS", "Web"...).
   * Don't add tags for the port, loader or tooling it is built on (no
   * "sm64ex port", "modloader", "ScriptHookRDR2"): with the status badge,
   * these are the card's only tags.
   */
  platforms: string[];
  status: "playable" | "in development";
  video?: string;
  /**
   * Who made `video`, if it isn't libfpv's own: they are named, with a link to
   * their channel, wherever the video is shown or linked.
   */
  videoBy?: VideoAuthor;
  /** VTX channel label shown on the clip, purely decorative. */
  channel: string;
  /** A playable web build (WASM), embedded in the game's slot on click. */
  webBuild?: string;
  /**
   * How to get from the web build's title screen to a drone, shown right under the embed:
   * the keys of each step. Each step's text is gameData.<id>.steps[i] in dicts/*.json.
   */
  webSteps?: string[][];
  /** Who stays behind with the radio ("CJ"), named in the controls. */
  pilot: string;
  /** What players download from the game's page. None: the mod ships as source. */
  downloads?: Download[];
  /** Default keys, shown on the game's page. */
  controls: Control[];
  /**
   * Stills for the game's page gallery, in /public/gallery/<id>/. The clip
   * (and `video`, if any) come first on their own.
   */
  gallery?: string[];
  /** Media used in the hero carousel instead of `media` (e.g. a pre-trimmed copy). */
  heroMedia?: string;
  /**
   * Seconds to skip at the start of the clip in the hero carousel. The poster
   * must then be the frame at this time (AGENTS.md "Clip posters").
   */
  heroStart?: number;
  /** The player builds the mod from their own ROM on /games/<id>/build. */
  romBuild?: RomBuild;
};

const stills = ["1.jpg", "2.jpg", "3.jpg", "4.jpg"];

/** The keys every libfpv mod shares (gamePage.controls.actions.*). */
const launch: Control = { keys: ["F7"], action: "launch" };
const overlay: Control = { keys: ["F8"], action: "overlay" };
const respawn: Control = { keys: ["R"], action: "respawn" };
const back: Control = { keys: ["F"], action: "back" };
const moveHere: Control = { keys: ["Y"], action: "move" };
const cameras = (key: string): Control => ({ keys: [key], action: "camera" });

/** In the order of the gallery in libfpv's README. */
export const games: Game[] = [
  {
    id: "sm64",
    title: "Super Mario 64",
    short: "Mario 64",
    repo: "https://github.com/hammerill/sm64ex-fpv",
    repoName: "sm64ex-fpv",
    media: "sm64",
    platforms: ["Windows", "macOS", "Linux", "PS Vita", "Web"],
    status: "playable",
    video: "https://www.youtube.com/watch?v=rRNXeNIIXfI",
    channel: "R1",
    pilot: "Mario",
    first: true,
    controls: [launch, back, respawn, cameras("V"), overlay],
    gallery: stills,
    webBuild: "https://sm64ex-fpv.hammerill.com",
    webSteps: [["Space", "Space"], [], ["F7"]],
    romBuild: {
      platforms: {
        windows: { file: "sm64ex-fpv-windows.zip" },
        macos: { file: "sm64ex-fpv-macos.zip" },
        linux: { file: "sm64ex-fpv-linux.tar.gz" },
        vita: { file: "sm64ex-fpv.vpk" },
      },
      // sm64ex-fpv's sm64.<version>.sha1
      rom: { name: "Super Mario 64 (USA)", sha1: "9bef1128717f958171a4afac3ed78ee2bb4e86ce", size: 8 * 1024 * 1024 },
      otherRoms: {
        "8a20a5c83d6ceb0f0506cfc9fa20d8f438cafe51": "jp",
        "4ac5721683d0e0b6bbb561b58a71740845dceea9": "eu",
        "3f319ae697533a255a1003d09202379d78d5a2e0": "sh",
      },
      workflow: "rom-build.yml",
      ref: "nightly",
      libfpv: { repo: "hammerill/libfpv", ref: "main" },
    },
  },
  {
    id: "portal2",
    title: "Portal 2",
    short: "Portal 2",
    repo: "https://github.com/hammerill/portal-2-fpv",
    repoName: "portal-2-fpv",
    media: "portal2",
    platforms: ["Windows", "macOS", "Apple Silicon"],
    status: "playable",
    channel: "R2",
    pilot: "Chell",
    downloads: [
      { file: "portal-2-fpv.zip", platform: "Windows" },
      { file: "portal-2-fpv-macos.zip", platform: "macOS" },
    ],
    controls: [
      launch,
      back,
      overlay,
      cameras("C"),
      respawn,
      moveHere,
      { keys: ["Mouse 1", "1"], action: "portalBlue" },
      { keys: ["Mouse 2", "2"], action: "portalOrange" },
      { keys: ["E"], action: "use" },
      { keys: ["G"], action: "grab" },
    ],
    gallery: stills,
  },
  {
    id: "rdr2",
    title: "Red Dead Redemption 2",
    short: "RDR2",
    repoName: "rdr2-fpv",
    hosted: true,
    runtime: true,
    media: "rdr2",
    platforms: ["Windows"],
    status: "playable",
    video: "https://www.youtube.com/watch?v=9Yr9XNFoRRg",
    channel: "R3",
    pilot: "Arthur",
    downloads: [{ file: "rdr2-fpv.zip", platform: "Windows" }],
    controls: [launch, back, overlay, cameras("C"), respawn, moveHere],
    gallery: stills,
  },
  {
    id: "beamng",
    title: "BeamNG.drive",
    short: "BeamNG",
    repoName: "beamng-fpv",
    hosted: true,
    runtime: true,
    media: "beamng",
    platforms: ["Windows"],
    status: "playable",
    video: "https://www.youtube.com/watch?v=S2A94sSzhZg",
    channel: "R4",
    pilot: "your car",
    downloads: [{ file: "libfpv.zip", platform: "Windows", formerFiles: ["beamng-fpv.zip"] }],
    controls: [
      { keys: ["F7"], action: "launchCar" },
      { keys: ["F"], action: "backCar" },
      overlay,
      cameras("V"),
      respawn,
      { keys: ["Y"], action: "moveCar" },
      { keys: ["P"], action: "replayPause" },
    ],
    gallery: stills,
  },
  {
    id: "gtasa",
    title: "GTA San Andreas",
    short: "San Andreas",
    repo: "https://github.com/hammerill/gtasa-fpv",
    repoName: "gtasa-fpv",
    media: "gtasa",
    platforms: ["Windows"],
    status: "playable",
    video: "https://www.youtube.com/watch?v=tsXKFhD8TOw",
    channel: "R5",
    pilot: "CJ",
    downloads: [{ file: "gtasa-fpv.zip", platform: "Windows" }],
    controls: [launch, back, overlay, cameras("C"), respawn, moveHere],
    gallery: stills,
  },
  {
    id: "gtaiv",
    title: "GTA IV",
    short: "GTA IV",
    repo: "https://github.com/hammerill/gtaiv-fpv",
    repoName: "gtaiv-fpv",
    media: "gtaiv",
    platforms: ["Windows"],
    status: "playable",
    video: "https://www.youtube.com/watch?v=BNvkuLsNn9w",
    videoBy: { name: "ItsJackFPV", url: "https://www.youtube.com/@itsjackfpv" },
    channel: "R6",
    pilot: "Niko",
    downloads: [{ file: "gtaiv-fpv.zip", platform: "Windows" }],
    controls: [launch, back, overlay, cameras("C"), respawn, moveHere],
    gallery: stills,
  },
  {
    id: "revc",
    title: "GTA Vice City",
    short: "Vice City",
    repo: "https://github.com/hammerill/reVC-mac-fpv",
    repoName: "reVC-mac-fpv",
    media: "revc",
    platforms: ["Windows", "macOS", "Apple Silicon"],
    status: "playable",
    channel: "R7",
    pilot: "Tommy",
    downloads: [
      { file: "libfpv-VC.zip", platform: "Windows" },
      { file: "libfpv-reVC.zip", platform: "macOS" },
    ],
    controls: [launch, back, overlay, cameras("C"), respawn, moveHere],
    gallery: stills,
  },
];

/** The shape (width / height) of every game clip and gallery still: see Game.media. */
export const MEDIA_ASPECT = 4 / 3;

export function getGame(id: string) {
  return games.find((g) => g.id === id);
}
