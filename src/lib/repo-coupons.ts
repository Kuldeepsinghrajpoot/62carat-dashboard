import { connectDB, prisma } from "./db";
import { docs as toDocs } from "./db-map";
import type { AdminCoupon, PickCollection, PickCustomer } from "./coupon-types";

type Doc = Record<string, any>;

/** Every coupon (newest first) with how many orders used it. Cancelled orders do not count. */
export async function getAdminCoupons(): Promise<AdminCoupon[]> {
  await connectDB();
  const [rows, usage] = await Promise.all([
    prisma.coupon.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.$queryRaw<{ code: string; used: bigint; saved: number | null }[]>`
      SELECT "coupon"->>'code' AS code, COUNT(*) AS used, COALESCE(SUM("discount"), 0) AS saved
      FROM "Order"
      WHERE "coupon"->>'code' IS NOT NULL AND "status" <> 'cancelled'
      GROUP BY "coupon"->>'code'`,
  ]);
  const docs = toDocs<Doc>(rows);
  const by = new Map(usage.map((u) => [String(u.code), { used: Number(u.used), saved: Number(u.saved ?? 0) }]));
  return docs.map((d) => ({
    id: String(d._id), code: d.code, title: d.title ?? "", description: d.description ?? "", type: d.type, value: d.value ?? 0,
    maxDiscount: d.maxDiscount ?? 0, minOrder: d.minOrder ?? 0,
    startsAt: d.startsAt ? new Date(d.startsAt).toISOString() : undefined, endsAt: d.endsAt ? new Date(d.endsAt).toISOString() : undefined,
    usageLimit: d.usageLimit ?? 0, perCustomer: d.perCustomer ?? 0, firstOrderOnly: !!d.firstOrderOnly,
    scope: d.scope ?? "all", products: (d.products ?? []).map(String), collections: (d.collections ?? []).map(String),
    excludeSale: !!d.excludeSale, payWith: d.payWith ?? "any", audience: d.audience ?? "everyone", customers: (d.customers ?? []).map(String),
    active: !!d.active, visible: d.visible !== false,
    used: by.get(d.code)?.used ?? 0, saved: by.get(d.code)?.saved ?? 0, createdAt: new Date(d.createdAt).toISOString(),
  }));
}

export async function getPickCollections(): Promise<PickCollection[]> {
  await connectDB();
  const rows = await prisma.collection.findMany({ orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } });
  return rows.map((d) => ({ id: d.id, name: d.name }));
}

/** Real customers (not guests) for the "only these customers" picker. */
export async function getPickCustomers(): Promise<PickCustomer[]> {
  await connectDB();
  const rows = await prisma.user.findMany({ where: { guest: false }, orderBy: { createdAt: "desc" }, take: 1000, select: { id: true, name: true, email: true, phone: true } });
  return rows.map((d) => ({ id: d.id, name: d.name ?? "", email: d.email ?? "", phone: d.phone ?? "" }));
}