import { connectDB, prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { adminRoute, ok } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** Newest first. ?kind=product|order|coupon|invoice|settings|backup|customer, ?q=text, ?before=<iso time> for the next page. */
export const GET = adminRoute(async (req) => {
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind");
  const q = (u.searchParams.get("q") ?? "").trim().slice(0, 60);
  const before = u.searchParams.get("before");
  const find: Prisma.ActivityLogWhereInput = {};
  if (kind && kind !== "all") find.kind = kind;
  if (before && !isNaN(+new Date(before))) find.at = { lt: new Date(before) };
  if (q) find.OR = [{ label: { contains: q, mode: "insensitive" } }, { summary: { contains: q, mode: "insensitive" } }, { actor: { path: ["name"], string_contains: q, mode: "insensitive" } }, { actor: { path: ["email"], string_contains: q, mode: "insensitive" } }];
  await connectDB();
  const limit = 40;
  const rows: any[] = await prisma.activityLog.findMany({ where: find, orderBy: { at: "desc" }, take: limit + 1 });
  const more = rows.length > limit;
  const items = rows.slice(0, limit).map((r) => ({
    id: String(r.id), at: new Date(r.at).toISOString(), actor: r.actor?.name || r.actor?.email || "System", action: r.action, kind: r.kind,
    entityId: r.entityId || undefined, label: r.label || "", summary: r.summary || "", changes: (r.changes ?? []).map((c: any) => ({ field: c.field, from: c.from, to: c.to })),
  }));
  return ok({ items, next: more ? items[items.length - 1].at : null });
});