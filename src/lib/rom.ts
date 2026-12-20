/**
 * N64 ROM checks shared by the build page (in the browser, before anything is
 * uploaded) and the server (lib/builds.ts, which checks again).
 *
 * Dumps come in three byte orders, named after their usual extensions:
 * .z64 (big-endian, what the build wants), .v64 (16-bit words byte-swapped)
 * and .n64 (32-bit words little-endian). The first word tells them apart.
 */

export type RomFormat = "z64" | "v64" | "n64";

export type RomVerdict =
  /** The ROM the build wants, as a .z64. */
  | { ok: true; z64: Uint8Array }
  /** "archive" (a .zip, .7z or .rar), "size", "notRom", "unknown" or a key of the game's `otherRoms`. */
  | { ok: false; reason: string };

export function romFormat(b: Uint8Array): RomFormat | null {
  if (b.length < 4) return null;
  const w = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  if (w === 0x80371240) return "z64";
  if (w === 0x37804012) return "v64";
  if (w === 0x40123780) return "n64";
  return null;
}

/** A copy in big-endian (.z64) order. */
export function toZ64(b: Uint8Array, format: RomFormat): Uint8Array {
  const out = new Uint8Array(b.length);
  if (format === "z64") out.set(b);
  else if (format === "v64") for (let i = 0; i + 1 < b.length; i += 2) (out[i] = b[i + 1]), (out[i + 1] = b[i]);
  else
    for (let i = 0; i + 3 < b.length; i += 4)
      (out[i] = b[i + 3]), (out[i + 1] = b[i + 2]), (out[i + 2] = b[i + 1]), (out[i + 3] = b[i]);
  return out;
}

function isArchive(b: Uint8Array) {
  const s = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  return s(0x50, 0x4b, 0x03, 0x04) || s(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c) || s(0x52, 0x61, 0x72, 0x21);
}

export const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * Checks a file against the ROM a build wants. `sha1` hashes the .z64 bytes
 * (Web Crypto in the browser, node:crypto on the server).
 */
export async function checkRom(
  bytes: Uint8Array,
  want: { sha1: string; size: number },
  otherRoms: Record<string, string>,
  sha1: (b: Uint8Array) => Promise<string>,
): Promise<RomVerdict> {
  if (isArchive(bytes)) return { ok: false, reason: "archive" };
  const format = romFormat(bytes);
  if (!format) return { ok: false, reason: "notRom" };
  const z64 = toZ64(bytes, format);
  const digest = await sha1(z64);
  if (digest === want.sha1) return { ok: true, z64 };
  if (otherRoms[digest]) return { ok: false, reason: otherRoms[digest] };
  return { ok: false, reason: bytes.length === want.size ? "unknown" : "size" };
}
