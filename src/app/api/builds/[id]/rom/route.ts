import { findForWorker, isWorker, openRom } from "@/lib/builds";

/** GET /api/builds/<id>/rom: the job's ROM, for its worker only (lib/builds.ts). */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isWorker(req)) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const job = await findForWorker(id);
  const rom = job && (await openRom(job));
  if (!rom) return new Response("Not found", { status: 404 });
  return new Response(rom.stream, {
    headers: { "Content-Type": "application/octet-stream", "Content-Length": String(rom.size), "Cache-Control": "no-store" },
  });
}
