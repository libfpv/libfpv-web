import { getGame } from "@/data/games";
import { findForPlayer, openPackage } from "@/lib/builds";
import { addBuildDownload } from "@/lib/stats";

/**
 * GET /api/builds/<id>/download?key=<key>: the finished package (lib/builds.ts),
 * counted as one of the game's downloads (lib/stats.ts) unless it resumes one.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await findForPlayer(id, new URL(req.url).searchParams.get("key"));
  const pkg = job && (await openPackage(job));
  if (!job || !pkg) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });

  const range = req.headers.get("range");
  const game = getGame(job.game);
  if (game && (!range || /^bytes=0-/.test(range.trim()))) await addBuildDownload(game);
  const type = pkg.name.endsWith(".zip") ? "application/zip" : pkg.name.endsWith(".tar.gz") ? "application/gzip" : "application/octet-stream";
  return new Response(pkg.stream, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(pkg.size),
      "Content-Disposition": `attachment; filename="${pkg.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
