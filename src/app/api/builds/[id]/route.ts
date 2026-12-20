import { findForPlayer, publicJob } from "@/lib/builds";

/** GET /api/builds/<id>?key=<key>: the build's state for the player's page (lib/builds.ts). */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await findForPlayer(id, new URL(req.url).searchParams.get("key"));
  if (!job) return Response.json({ error: "missing" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(publicJob(job), { headers: { "Cache-Control": "no-store" } });
}
