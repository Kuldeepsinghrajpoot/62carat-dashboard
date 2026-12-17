import { z } from "zod";
import { adminRoute, ok, readJson, HttpError } from "@/lib/api-helpers";
import { BACKUP_APP, BACKUP_TYPES, BATCH, readRecords, restoreRecords, toCsv, type BackupType } from "@/lib/backup";
import { logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const type = z.enum(BACKUP_TYPES);
const stamp = () => new Date().toISOString().slice(0, 10);

/** ?type=products|orders|customers|invoices|all  &format=json|csv  (csv is one type at a time; json restores) */
export const GET = adminRoute(async (req, _ctx, session) => {
  const u = new URL(req.url);
  const t = u.searchParams.get("type") ?? "all";
  const csv = u.searchParams.get("format") === "csv";
  if (t !== "all" && !BACKUP_TYPES.includes(t as BackupType)) throw new HttpError("Unknown backup type.", 400);
  if (csv && t === "all") throw new HttpError("CSV is one list at a time. Choose products, orders, customers or invoices.", 400);

  if (csv) {
    const body = toCsv(t as BackupType, await readRecords(t as BackupType));
    await logActivity(session, { action: "backup.export", kind: "backup", label: `${t} CSV`, summary: `Downloaded ${t} as CSV` });
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="62carat-${t}-${stamp()}.csv"`, "Cache-Control": "no-store" } });
  }
  const types = t === "all" ? [...BACKUP_TYPES] : [t as BackupType];
  const out: Record<string, unknown> = { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString() };
  for (const k of types) out[k] = await readRecords(k);
  await logActivity(session, { action: "backup.export", kind: "backup", label: `${t} JSON`, summary: `Downloaded a ${t} backup (JSON)` });
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="62carat-backup-${t}-${stamp()}.json"`, "Cache-Control": "no-store" } });
});

const restoreBody = z.object({ type, records: z.array(z.record(z.string(), z.unknown())).max(BATCH), onlyNew: z.boolean().default(false) });
const logBody = z.object({ log: z.literal(true), summary: z.string().trim().max(300) });

/** Restores one batch (merge). The page sends big files in batches and finally one "log" call. */
export const POST = adminRoute(async (req, _ctx, session) => {
  const raw = await readJson(req);
  if (logBody.safeParse(raw).success) {
    const { summary } = logBody.parse(raw);
    await logActivity(session, { action: "backup.restore", kind: "backup", label: "Restore", summary });
    return ok({ ok: true });
  }
  const v = restoreBody.parse(raw);
  return ok(await restoreRecords(v.type, v.records as never[], v.onlyNew));
});