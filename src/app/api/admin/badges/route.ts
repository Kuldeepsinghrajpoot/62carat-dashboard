import { Prisma } from "@/generated/prisma/client";
import { connectDB, prisma } from "@/lib/db";
import { adminRoute } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/**
 * Counts for the red dots on the admin sidebar. The browser sends, per section, the server time it last looked at that page
 * (?orders=…&carts=…&enquiries=…); we count what arrived after that. A section without a value counts as 0.
 * `now` is returned so the browser stores server time, never its own clock.
 */
export const GET = adminRoute(async (req) => {
  const q = new URL(req.url).searchParams;
  const since = (k: string) => { const n = Number(q.get(k)); return Number.isFinite(n) && n > 0 ? new Date(n) : null; };
  const [so, sc, se, sr, sv] = [since("orders"), since("carts"), since("enquiries"), since("returns"), since("reviews")];

  await connectDB();
  const [orders, carts, enquiries, returns, reviews] = await Promise.all([
    so ? prisma.order.count({
      where: {
        status: { notIn: ["pending_payment", "cancelled"] },
        // an online order counts from the moment it was paid
        OR: [{ createdAt: { gt: so } }, { paidAt: { gt: so } }],
      },
    }) : 0,
    // carts where something was ADDED since (removing items does not light the dot)
    sc ? prisma.$queryRaw<{ n: bigint }[]>(Prisma.sql`
      SELECT COUNT(*) AS n FROM "Cart" c
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(c."items") e WHERE (e->>'addedAt')::timestamptz > ${sc}::timestamptz)`).then((r) => Number(r[0]?.n ?? 0)) : 0,
    se ? prisma.enquiry.count({ where: { createdAt: { gt: se } } }) : 0,
    sr ? prisma.returnRequest.count({ where: { createdAt: { gt: sr } } }) : 0,
    sv ? prisma.review.count({ where: { status: "pending", createdAt: { gt: sv } } }) : 0,
  ]);

  return Response.json({ now: Date.now(), counts: { orders, carts, enquiries, returns, reviews } }, { headers: { "Cache-Control": "no-store" } });
});
