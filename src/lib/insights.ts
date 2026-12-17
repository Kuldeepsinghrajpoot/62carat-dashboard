import { connectDB, prisma } from "./db";


export interface DayPoint { date: string; label: string; revenue: number; orders: number }
export interface Bar { label: string; value: number; extra?: string }
export interface Insights {
  days: number;
  totals: { revenue: number; orders: number; units: number; avgOrder: number; cancelled: number; returnRate: number; returnedUnits: number };
  daily: DayPoint[]; sizes: Bar[]; colors: Bar[]; products: Bar[]; payments: Bar[];
  returnReasons: Bar[]; returnProducts: Bar[]; returnSizes: Bar[]; returnTypes: Bar[];
}

const IST = 5.5 * 3600_000;
const ymd = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);

/** One bar for each of the last `days` days (IST), with zeros for days without orders. */
export function fillDays(rows: { _id: string; revenue: number; orders: number }[], days: number, now = Date.now()): DayPoint[] {
  const map = new Map(rows.map((r) => [r._id, r]));
  return Array.from({ length: days }, (_, k) => {
    const date = ymd(now - (days - 1 - k) * 86_400_000);
    const r = map.get(date);
    return { date, label: new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), revenue: r?.revenue ?? 0, orders: r?.orders ?? 0 };
  });
}
const bars = (rows: any[], n = 8): Bar[] => rows.slice(0, n).map((r) => ({ label: String(r._id ?? "—"), value: r.value, extra: r.extra }));

export async function getInsights(days: number, now = Date.now()): Promise<Insights> {
  await connectDB();
  const since = new Date(now - (days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const sinceIst = new Date(+new Date(ymd(now - (days - 1) * 86_400_000) + "T00:00:00Z") - IST);
  const L = `o."createdAt" >= $1 AND o."status" NOT IN ('pending_payment', 'cancelled')`;
  const R = `r."createdAt" >= $1 AND r."status" <> 'cancelled'`;
  const q = <T,>(sql: string) => prisma.$queryRawUnsafe<T[]>(sql, sinceIst);
  type Bar2 = { _id: string | null; value: number };
  const n = (rows: any[]) => rows.map((r) => ({ ...r, value: Number(r.value) }));

  const [daily, pay, sizes, colors, products, totals, cancelled, rReason, rProduct, rSize, rType, rUnits] = await Promise.all([
    q<any>(`SELECT to_char((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS _id, SUM(o."total") AS revenue, COUNT(*) AS orders FROM "Order" o WHERE ${L} GROUP BY 1`)
      .then((rows) => rows.map((r) => ({ _id: r._id as string, revenue: Number(r.revenue), orders: Number(r.orders) }))),
    q<Bar2>(`SELECT o."paymentMethod" AS _id, COUNT(*) AS value FROM "Order" o WHERE ${L} GROUP BY 1 ORDER BY value DESC`).then(n),
    q<Bar2>(`SELECT COALESCE(i."size", '—') AS _id, SUM(i."quantity") AS value FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o."id" WHERE ${L} GROUP BY 1 ORDER BY value DESC`).then(n),
    q<Bar2>(`SELECT i."color" AS _id, SUM(i."quantity") AS value FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o."id" WHERE ${L} AND i."color" IS NOT NULL AND i."color" <> '' GROUP BY 1 ORDER BY value DESC`).then(n),
    q<any>(`SELECT i."name" AS _id, SUM(i."quantity") AS value, SUM(i."price" * i."quantity") AS rev FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o."id" WHERE ${L} GROUP BY 1 ORDER BY value DESC LIMIT 8`).then((rows) => rows.map((r) => ({ ...r, value: Number(r.value), rev: Number(r.rev ?? 0) }))),
    q<any>(`SELECT COALESCE(SUM(o."total"), 0) AS revenue, COUNT(*) AS orders, COALESCE((SELECT SUM(i."quantity") FROM "Order" o2 JOIN "OrderItem" i ON i."orderId" = o2."id" WHERE o2."createdAt" >= $1 AND o2."status" NOT IN ('pending_payment', 'cancelled')), 0) AS units FROM "Order" o WHERE ${L}`)
      .then((rows) => rows.map((r) => ({ revenue: Number(r.revenue), orders: Number(r.orders), units: Number(r.units) }))),
    prisma.order.count({ where: { createdAt: { gte: sinceIst }, status: "cancelled" } }),
    q<Bar2>(`SELECT r."reason" AS _id, COUNT(*) AS value FROM "ReturnRequest" r WHERE ${R} GROUP BY 1 ORDER BY value DESC`).then(n),
    q<Bar2>(`SELECT e->>'name' AS _id, SUM((e->>'quantity')::numeric) AS value FROM "ReturnRequest" r, jsonb_array_elements(r."items") e WHERE ${R} GROUP BY 1 ORDER BY value DESC`).then(n),
    q<Bar2>(`SELECT COALESCE(e->>'size', '—') AS _id, SUM((e->>'quantity')::numeric) AS value FROM "ReturnRequest" r, jsonb_array_elements(r."items") e WHERE ${R} GROUP BY 1 ORDER BY value DESC`).then(n),
    q<Bar2>(`SELECT r."type" AS _id, COUNT(*) AS value FROM "ReturnRequest" r WHERE ${R} GROUP BY 1`).then(n),
    q<any>(`SELECT SUM((e->>'quantity')::numeric) AS units FROM "ReturnRequest" r, jsonb_array_elements(r."items") e WHERE ${R}`).then((rows) => rows.map((r) => ({ units: Number(r.units ?? 0) }))),
  ]);

  const t = totals[0] ?? { revenue: 0, orders: 0, units: 0 };
  const returnedUnits = rUnits[0]?.units ?? 0;
  return {
    days,
    totals: { revenue: t.revenue, orders: t.orders, units: t.units, avgOrder: t.orders ? Math.round(t.revenue / t.orders) : 0, cancelled, returnedUnits, returnRate: t.units ? Math.round((returnedUnits / t.units) * 1000) / 10 : 0 },
    daily: fillDays(daily, days, now),
    sizes: bars(sizes, 10), colors: bars(colors), payments: bars(pay).map((b) => ({ ...b, label: b.label === "cod" ? "Cash on delivery" : b.label === "razorpay" ? "Paid online" : b.label })),
    products: products.slice(0, 8).map((p: any) => ({ label: p._id, value: p.value, extra: `₹${Math.round(p.rev).toLocaleString("en-IN")}` })),
    returnReasons: bars(rReason), returnProducts: bars(rProduct, 6), returnSizes: bars(rSize), returnTypes: bars(rType).map((b) => ({ ...b, label: b.label === "exchange" ? "Exchange" : "Return" })),
  };
}
