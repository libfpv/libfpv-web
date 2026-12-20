import { findForWorker, isWorker, workerStatus } from "@/lib/builds";

/** POST /api/builds/<id>/status: the worker's progress or failure (lib/builds.ts). */
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isWorker(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  const job = await findForWorker(id);
  // an ended job takes no more reports: say so without an error, the worker has nothing to fix
  if (!job) return Response.json({ ok: false, ended: true });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad" }, { status: 400 });
  }
  if (!body || typeof body !== "object") return Response.json({ error: "bad" }, { status: 400 });
  return (await workerStatus(job, body)) ? Response.json({ ok: true }) : Response.json({ error: "bad" }, { status: 400 });
}
