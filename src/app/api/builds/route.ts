import { createHash } from "node:crypto";

import { getGame, type BuildPlatform } from "@/data/games";
import { BuildError, buildsEnabled, clientAddress, createBuild } from "@/lib/builds";
import { checkRom } from "@/lib/rom";

/**
 * GET /api/builds: { enabled }, whether this server builds from ROMs now.
 * POST /api/builds (multipart: game, platform, rom): starts a build from the
 * player's ROM (lib/builds.ts) and answers { id, key }, or { error } with a
 * code the page names (BuildError, "rom:<reason>" for lib/rom.ts's verdicts).
 */
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });

/** A ROM is 8 MiB; leave room for the form around it. */
const MAX_BODY = 16 * 1024 * 1024;

export async function GET() {
  return Response.json({ enabled: buildsEnabled() }, { headers: noStore });
}

export async function POST(req: Request) {
  if (!buildsEnabled()) return fail("offline", 503);
  const length = Number(req.headers.get("content-length"));
  if (!length || length > MAX_BODY) return fail("rom:size", 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("bad", 400);
  }
  const game = getGame(String(form.get("game")));
  const platform = String(form.get("platform")) as BuildPlatform;
  const rom = form.get("rom");
  if (!game?.romBuild?.platforms[platform] || !(rom instanceof Blob)) return fail("bad", 400);
  if (rom.size > MAX_BODY) return fail("rom:size", 413);

  const { romBuild } = game;
  const verdict = await checkRom(new Uint8Array(await rom.arrayBuffer()), romBuild.rom, romBuild.otherRoms, async (b) =>
    createHash("sha1").update(b).digest("hex"),
  );
  if (!verdict.ok) return fail(`rom:${verdict.reason}`, 422);

  try {
    return Response.json(await createBuild(game, platform, verdict.z64, clientAddress(req)), { headers: noStore });
  } catch (e) {
    if (e instanceof BuildError) return fail(e.code, e.status);
    console.error("builds: couldn't start a build:", e);
    return fail("dispatch", 500);
  }
}
