import { findForWorker, isWorker, workerArtifact } from "@/lib/builds";

/** PUT /api/builds/<id>/artifact?name=<package>&mod=<commit>&libfpv=<commit>: the worker's finished package; the job is then done (lib/builds.ts). */
export const dynamic = "force-dynamic";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isWorker(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  const job = await findForWorker(id);
  if (!job) return Response.json({ error: "gone" }, { status: 410 });
  const result = await workerArtifact(job, new URL(req.url).searchParams, req.body);
  const status = { ok: 200, bad: 400, gone: 410, failed: 500 }[result];
  return Response.json(result === "ok" ? { ok: true } : { error: result }, { status });
}
