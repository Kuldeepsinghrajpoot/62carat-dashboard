/* One-time copy of an existing MongoDB database into PostgreSQL.
 *
 *   1. Create the tables first:   npx prisma migrate deploy
 *   2. Run:                       MONGODB_URI="mongodb+srv://…" npm run migrate:mongo
 *      (add --dry-run to only count and report problems, add --wipe to empty the Postgres tables first)
 *
 * It only READS from MongoDB. Ids are kept (the 24-character hex ObjectId becomes the text id), so /api/images/<id> links,
 * order references and the website's saved ids keep working. Rows that point at something that no longer exists
 * (an order whose customer was deleted, a review of a deleted product …) are skipped and listed at the end. */
import { MongoClient, ObjectId, Binary } from "mongodb";
import { prisma } from "../src/lib/db";
import { orderData, returnData, addressRows } from "../src/lib/db-map";

 
type Row = Record<string, any>;
const dry = process.argv.includes("--dry-run");
const wipe = process.argv.includes("--wipe");
const skipped: string[] = [];

/** ObjectId → hex string, Binary → Buffer, anywhere inside the value. Dates stay Dates. */
function plain(v: any): any {
  if (v instanceof ObjectId) return v.toHexString();
  if (v instanceof Binary) return Buffer.from(v.buffer);
  if (Buffer.isBuffer(v) || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "__v").map(([k, x]) => [k, plain(x)]));
  return v;
}
const REFS: Record<string, string> = { user: "userId", order: "orderId", product: "productId", returnRequest: "returnRequestId" };

/** Keep only the columns the Prisma model has (so old leftovers never break an insert); drop nulls so defaults apply. */
/** The model list (names + fields) of the generated client. */
const models = (): Record<string, Row> => (prisma as any)._runtimeDataModel.models;
const scalars = (model: string) => {
  const m = models()[model];
  return new Map<string, Row>((m.fields as Row[]).filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => [f.name, f]));
};
function generic(model: string, d: Row): Row {
  const cols = scalars(model);
  const out: Row = {};
  for (const [k0, v] of Object.entries(d)) {
    const k = k0 === "_id" ? "id" : REFS[k0] && cols.has(REFS[k0]) && !cols.has(k0) ? REFS[k0] : k0;
    const f = cols.get(k);
    if (!f || v === null || v === undefined) continue;
    out[k] = f.type === "Json" ? v : v;
  }
  return out;
}

async function insert(model: string, delegate: any, rows: Row[], label = model) {
  let ok = 0;
  if (!dry) {
    for (const r of rows) {
      try {
        await delegate.create({ data: r });
        ok++;
      } catch (e: any) {
        skipped.push(`${label} ${r.id ?? ""}: ${String(e.message).split("\n").filter(Boolean).pop()}`);
      }
    }
  } else ok = rows.length;
  console.log(`  ${label.padEnd(14)} ${ok}/${rows.length}`);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to the old MongoDB connection string");
  const client = await new MongoClient(uri).connect();
  const mdb = client.db();
  const all = async (c: string): Promise<Row[]> => (await mdb.collection(c).find({}).toArray()).map(plain);
  console.log(`Copying ${mdb.databaseName} → PostgreSQL${dry ? " (dry run)" : ""}`);

  if (wipe && !dry) {
    const names = Object.keys(models()).map((n) => `"${n}"`).join(",");
    await prisma.$executeRawUnsafe(`TRUNCATE ${names} CASCADE`);
    console.log("  emptied the PostgreSQL tables");
  }

  const simple: [string, string, string][] = [
    ["Admin", "admin", "admins"], ["Collection", "collection", "collections"], ["Video", "video", "videos"], ["Slide", "slide", "slides"], ["Brand", "brand", "brands"],
    ["Banner", "banner", "banners"], ["Announcement", "announcement", "announcements"], ["SizeGuide", "sizeGuide", "sizeguides"], ["Coupon", "coupon", "coupons"],
    ["Enquiry", "enquiry", "enquiries"], ["Image", "image", "images"], ["ActivityLog", "activityLog", "activitylogs"], ["Breach", "breach", "breaches"],
  ];
  const fix: Record<string, (r: Row) => Row> = {
    Coupon: (r) => ({ ...r, code: String(r.code ?? "").trim().toUpperCase() }),
  };

  /* users + addresses */
  const users = await all("users");
  const userIds = new Set(users.map((u) => u._id));
  await insert("User", prisma.user, users.map((u) => ({ ...generic("User", { ...u, email: String(u.email ?? "").toLowerCase().trim() }), addresses: { create: addressRows(u.addresses) } })), "User");

  /* products + sizes */
  const products = await all("products");
  const productIds = new Set(products.map((p) => p._id));
  await insert("Product", prisma.product, products.map((p) => ({ ...generic("Product", p), sizes: { create: (p.sizes ?? []).map((s: Row, i: number) => ({ label: s.label, qty: s.qty ?? 0, position: i })) } })), "Product");

  for (const [model, key, coll] of simple) {
    const rows = (await all(coll)).map((r) => generic(model, (fix[model] ?? ((x) => x))(r)));
    await insert(model, (prisma as any)[key], rows);
  }

  /* orders (+ lines) */
  const orders = await all("orders");
  const okOrders: Row[] = [];
  for (const o of orders) {
    if (!userIds.has(o.user)) { skipped.push(`Order ${o.orderNumber}: customer ${o.user} not found`); continue; }
    const items = (o.items ?? []).map((i: Row) => ({ ...i, product: i.product && productIds.has(i.product) ? i.product : undefined }));
    const data = orderData({ ...o, items });
    const cols = scalars("Order");
    for (const k of Object.keys(data)) if (k !== "items" && !cols.has(k)) delete data[k];
    okOrders.push(data);
  }
  await insert("Order", prisma.order, okOrders, "Order");
  const orderIds = new Set(okOrders.map((o) => o.id));

  await insert("Invoice", prisma.invoice, (await all("invoices")).filter((i) => (orderIds.has(i.order) ? true : (skipped.push(`Invoice ${i.number}: order not found`), false))).map((i) => generic("Invoice", { ...i, user: i.user && userIds.has(i.user) ? i.user : undefined })), "Invoice");

  const returns = (await all("returnrequests")).filter((r) => (orderIds.has(r.order) && userIds.has(r.user) ? true : (skipped.push(`Return ${r.number}: order or customer not found`), false)));
  await insert("ReturnRequest", prisma.returnRequest, returns.map((r) => { const d = returnData(r); const cols = scalars("ReturnRequest"); for (const k of Object.keys(d)) if (!cols.has(k)) delete d[k]; return d; }), "ReturnRequest");
  const returnIds = new Set(returns.map((r) => r._id));

  await insert("Review", prisma.review, (await all("reviews")).filter((r) => (productIds.has(r.product) && userIds.has(r.user) ? true : (skipped.push(`Review ${r._id}: product or customer not found`), false))).map((r) => generic("Review", r)), "Review");
  await insert("WalletTxn", prisma.walletTxn, (await all("wallettxns")).filter((t) => (userIds.has(t.user) ? true : (skipped.push(`WalletTxn ${t._id}: customer not found`), false))).map((t) => generic("WalletTxn", { ...t, order: t.order && orderIds.has(t.order) ? t.order : undefined, returnRequest: t.returnRequest && returnIds.has(t.returnRequest) ? t.returnRequest : undefined })), "WalletTxn");
  await insert("Cart", prisma.cart, (await all("carts")).filter((c) => userIds.has(c.user)).map((c) => generic("Cart", c)), "Cart");
  await insert("Consent", prisma.consent, (await all("consents")).map((c) => generic("Consent", { ...c, user: c.user && userIds.has(c.user) ? c.user : undefined })), "Consent");
  await insert("DeletionLog", prisma.deletionLog, (await all("deletionlogs")).map((c) => generic("DeletionLog", c)), "DeletionLog");
  await insert("PushSub", prisma.pushSub, (await all("pushsubs")).map((c) => generic("PushSub", c)), "PushSub");

  /* settings: one row per key (store, invoice, privacy, videos, review-request, invoice-seq-…). Old shape: { key, data } */
  await insert("Setting", prisma.setting, (await all("settings")).map((s) => generic("Setting", s)), "Setting");

  await client.close();
  if (skipped.length) {
    console.log(`\n${skipped.length} record(s) were NOT copied:`);
    for (const s of skipped.slice(0, 200)) console.log("  - " + s);
  } else console.log("\nEverything was copied.");
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
