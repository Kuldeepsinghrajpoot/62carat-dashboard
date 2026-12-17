import { Prisma } from "@/generated/prisma/client";
import { connectDB, prisma } from "./db";
import { isId, orderDoc, orderInclude, productDoc, productInclude, reviveDates, userDoc, userInclude } from "./db-map";
import { toProduct, unitsOf } from "./repo";
import { parseSize } from "./size-variant";
import type { AdminCart, CardProduct, CartLine, Customer, Order, Product } from "./types";


type Doc = Record<string, any>;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : new Date().toISOString());
const id = (v: unknown) => String((v as Doc)?._id ?? v);

export const toCardProduct = (d: Doc): CardProduct => {
  const p: Product = toProduct(d);
  return { id: p.id, slug: p.slug, name: p.name, brand: p.brand, price: p.price, mrp: p.mrp, stock: p.stock, type: p.type, art: p.art, images: p.images?.slice(0, 2), sizes: p.sizes, kidSizes: p.kidSizes, colors: p.colors, available: unitsOf(d) };
};

export function toOrder(d: Doc): Order {
  return {
    id: id(d), orderNumber: d.orderNumber, userId: id(d.user),
    customer: { name: (d.customer?.name ?? "").toUpperCase(), email: d.customer?.email ?? "", phone: d.customer?.phone ?? "" },
    items: (d.items ?? []).map((i: Doc) => ({ productId: id(i.product), size: i.size || undefined, color: i.color || undefined, slug: i.slug, name: i.name, brand: i.brand, price: i.price, quantity: i.quantity, image: i.image || undefined, art: i.art, stitch: i.stitch?.measurements && Object.keys(i.stitch.measurements).length ? { measurements: i.stitch.measurements, note: i.stitch.note || undefined } : undefined, returnable: i.returnable !== false, exchangeable: i.exchangeable !== false })),
    gift: d.gift?.wrap || d.gift?.message || d.gift?.hidePrices ? { wrap: !!d.gift.wrap, message: d.gift.message || undefined, from: d.gift.from || undefined, hidePrices: !!d.gift.hidePrices } : undefined,
    giftFee: d.giftFee || undefined, stitchingFee: d.stitchingFee || undefined,
    subtotal: d.subtotal, discount: d.discount || undefined, coupon: d.coupon?.code ? { code: d.coupon.code, title: d.coupon.title || undefined } : undefined, shipping: d.shipping, total: d.total,
    address: { name: d.address?.name ?? "", phone: d.address?.phone ?? "", line1: d.address?.line1 ?? "", line2: d.address?.line2 || undefined, city: d.address?.city ?? "", state: d.address?.state ?? "", pincode: d.address?.pincode ?? "" },
    payment: {
      method: d.payment?.method, status: d.payment?.status ?? "pending",
      razorpayOrderId: d.payment?.razorpayOrderId || undefined, razorpayPaymentId: d.payment?.razorpayPaymentId || undefined,
      paidAt: d.payment?.paidAt ? iso(d.payment.paidAt) : undefined, refundId: d.payment?.refundId || undefined,
      advance: d.payment?.advance?.amount ? { amount: d.payment.advance.amount, status: d.payment.advance.status ?? "pending", paidAt: d.payment.advance.paidAt ? iso(d.payment.advance.paidAt) : undefined } : undefined,
    },
    status: d.status,
    tracking: d.tracking?.number ? { carrier: d.tracking.carrier ?? "", number: d.tracking.number, url: d.tracking.url || undefined, labelUrl: d.tracking.labelUrl || undefined, shiprocketOrderId: d.tracking.shiprocketOrderId || undefined } : undefined,
    trackingEvents: (d.trackingEvents ?? []).map((t: Doc) => ({ status: t.status, at: iso(t.at), location: t.location || undefined, note: t.note || undefined })),
    deliveredAt: d.deliveredAt ? iso(d.deliveredAt) : undefined,
    walletUsed: d.walletUsed || undefined,
    expectedBy: d.expectedBy ? iso(d.expectedBy) : undefined,
    timeline: (d.timeline ?? []).map((t: Doc) => ({ status: t.status, at: iso(t.at), note: t.note || undefined })),
    createdAt: iso(d.createdAt),
    expiresAt: d.expiresAt ? iso(d.expiresAt) : undefined,
  };
}

/** The product as it is for this size choice: the kid's size can add an extra price, the women's size decides the stock. */
export function withSize(product: CardProduct, size?: string): CardProduct {
  if (!size) return product;
  const v = parseSize(size);
  const women = v.women ? product.sizes?.find((s) => s.label === v.women) : undefined;
  const extra = v.kid ? Math.max(0, product.kidSizes?.find((k) => k.label === v.kid)?.extra ?? 0) : 0;
  return { ...product, price: product.price + extra, mrp: product.mrp != null ? product.mrp + extra : undefined, ...(women ? { available: women.qty } : {}) };
}

/** Products by id (with sizes) as the plain objects toCardProduct / toProduct expect. */
async function productsById(ids: string[]): Promise<Map<string, Doc>> {
  const valid = [...new Set(ids.filter(isId))];
  if (!valid.length) return new Map();
  const rows = await prisma.product.findMany({ where: { id: { in: valid } }, include: productInclude });
  return new Map(rows.map((r) => [r.id, productDoc(r)]));
}

/** A customer's cart with live product data (price, stock). Lines whose product was deleted are dropped. */
export async function getCartLines(userId: string): Promise<CartLine[]> {
  await connectDB();
  const cart = await prisma.cart.findUnique({ where: { userId } });
  if (!cart) return [];
  const items = reviveDates((cart.items ?? []) as Doc[]);
  const products = await productsById(items.map((i) => String(i.product)));
  return items
    .filter((i) => products.has(String(i.product)))
    .map((i) => {
      const p = products.get(String(i.product))!;
      const product = toCardProduct(p);
      return { productId: String(p._id), size: i.size || undefined, color: i.color || undefined, quantity: i.quantity, addedAt: iso(i.addedAt), product: withSize(product, i.size) };
    });
}

export async function getUserOrders(userId: string): Promise<Order[]> {
  await connectDB();
  const rows = await prisma.order.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100, include: orderInclude });
  return rows.map((r) => toOrder(orderDoc(r)));
}

export async function getUserOrder(orderId: string, userId: string): Promise<Order | null> {
  if (!isId(orderId)) return null;
  await connectDB();
  const d = await prisma.order.findFirst({ where: { id: orderId, userId }, include: orderInclude });
  return d ? toOrder(orderDoc(d)) : null;
}

export async function getAdminOrders(): Promise<Order[]> {
  await connectDB();
  const rows = await prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 500, include: orderInclude });
  return rows.map((r) => toOrder(orderDoc(r)));
}

/** Every customer's non-empty cart — what the admin sees under "Carts". Disappears as customers remove items or buy. */
export async function getAdminCarts(): Promise<AdminCart[]> {
  await connectDB();
  const ids = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Cart" WHERE jsonb_array_length("items") > 0`;
  const cartRows = await prisma.cart.findMany({ where: { id: { in: ids.map((r) => r.id) } }, orderBy: { updatedAt: "desc" }, include: { user: { include: userInclude } } });
  const live = cartRows.map((c) => ({ ...c, user: userDoc(c.user), items: reviveDates((c.items ?? []) as Doc[]) })) as Doc[];
  const products = await productsById(live.flatMap((c) => (c.items as Doc[]).map((i) => String(i.product))));
  // purchase history of these customers, so the owner sees who is a returning buyer
  const userIds = [...new Set(live.map((c) => id(c.user)))].filter(isId);
  const hist: Doc[] = userIds.length ? (await prisma.$queryRaw<Doc[]>`
    SELECT "userId" AS "_id", COUNT(*) AS orders, COALESCE(SUM("total"), 0) AS spent, MAX("createdAt") AS "lastOrderAt",
           (array_agg("address" ORDER BY "createdAt" DESC))[1] AS address
    FROM "Order"
    WHERE "userId" IN (${Prisma.join(userIds)}) AND "status" NOT IN ('cancelled', 'pending_payment')
    GROUP BY "userId"`).map((h) => ({ ...h, orders: Number(h.orders), spent: Number(h.spent) })) : [];
  const byUser = new Map<string, Doc>(hist.map((h) => [String(h._id), h]));
  return live
    .map((c) => {
      const items = ((c.items ?? []) as Doc[])
        .filter((i) => products.has(String(i.product)))
        .map((i) => {
          const p = withSize(toCardProduct(products.get(String(i.product))!), i.size);
          return { productId: p.id, size: i.size || undefined, color: i.color || undefined, slug: p.slug, name: p.name, brand: p.brand, price: p.price, quantity: i.quantity as number, addedAt: iso(i.addedAt), image: p.images?.[0], art: p.art, available: p.available };
        });
      const h = byUser.get(id(c.user));
      const saved = ((c.user.addresses ?? []) as Doc[]).find((a) => a.isDefault) ?? (c.user.addresses ?? [])[0];
      const a = h?.address ?? saved;
      return {
        userId: id(c.user),
        customer: {
          name: (c.user.name ?? "").toUpperCase(), email: c.user.email, phone: c.user.phone, guest: !!c.user.guest, joined: iso(c.user.createdAt), wallet: c.user.walletBalance || 0,
          orders: h?.orders ?? 0, spent: h?.spent ?? 0, lastOrderAt: h?.lastOrderAt ? iso(h.lastOrderAt) : undefined,
          address: a ? { name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 || undefined, city: a.city, state: a.state, pincode: a.pincode } : undefined,
        },
        items, total: items.reduce((n, i) => n + i.price * i.quantity, 0), updatedAt: iso(c.updatedAt),
      };
    })
    .filter((c) => c.items.length > 0);
}

export async function getCustomers(): Promise<Customer[]> {
  await connectDB();
  const [users, orders, carts] = await Promise.all([
    prisma.user.findMany({ where: { guest: false }, orderBy: { createdAt: "desc" }, take: 1000 }),
    prisma.order.groupBy({ by: ["userId"], where: { status: { notIn: ["cancelled", "pending_payment"] } }, _count: { _all: true }, _sum: { total: true } }),
    prisma.$queryRaw<{ userId: string }[]>`SELECT "userId" FROM "Cart" WHERE jsonb_array_length("items") > 0`,
  ]);
  const stats = new Map<string, { orders: number; spent: number }>(orders.map((o) => [o.userId, { orders: o._count._all, spent: o._sum.total ?? 0 }]));
  const withCart = new Set(carts.map((c) => c.userId));
  return users.map((r) => userDoc(r) as Doc).map((u) => ({
    id: id(u), name: (u.name ?? "").toUpperCase(), email: u.email, phone: u.phone, createdAt: iso(u.createdAt),
    orders: stats.get(id(u))?.orders ?? 0, spent: stats.get(id(u))?.spent ?? 0, carts: withCart.has(id(u)) ? 1 : 0, wallet: u.walletBalance ?? 0,
  }));
}

export async function getShopStats() {
  await connectDB();
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const sold = { status: { notIn: ["cancelled", "pending_payment"] } };
  const [revenueAgg, ordersThisMonth, toProcess, cartAgg, customers, lowStock] = await Promise.all([
    prisma.order.aggregate({ where: { ...sold, createdAt: { gte: monthStart } }, _sum: { total: true } }),
    prisma.order.count({ where: { ...sold, createdAt: { gte: monthStart } } }),
    prisma.order.count({ where: { status: { in: ["placed", "confirmed"] } } }),
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "Cart" WHERE jsonb_array_length("items") > 0`,
    prisma.user.count({ where: { guest: false } }),
    prisma.product.count({ where: { quantity: { gt: 0, lte: 3 } } }),
  ]);
  return {
    revenue: revenueAgg._sum.total ?? 0,
    ordersThisMonth,
    toProcess,
    activeCarts: Number(cartAgg[0]?.n ?? 0),
    customers,
    lowStock,
  };
}

export async function getWishlistProducts(userId: string): Promise<Product[]> {
  await connectDB();
  const u = isId(userId) ? await prisma.user.findUnique({ where: { id: userId }, select: { wishlist: true } }) : null;
  const ids = (u?.wishlist ?? []).filter(isId);
  if (!ids.length) return [];
  const rows = await prisma.product.findMany({ where: { id: { in: ids } }, include: productInclude });
  return rows.map((r) => toProduct(productDoc(r)));
}

export async function getSavedAddress(userId: string) {
  await connectDB();
  const u = isId(userId) ? await prisma.user.findUnique({ where: { id: userId }, select: { lastAddress: true } }) : null;
  const a = u?.lastAddress as Doc | null | undefined;
  return a?.line1 ? { name: a.name ?? "", phone: a.phone ?? "", line1: a.line1, line2: a.line2 ?? "", city: a.city ?? "", state: a.state ?? "", pincode: a.pincode ?? "" } : null;
}