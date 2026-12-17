import { randomBytes } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";

/* Glue between the database rows (Prisma) and the plain objects the rest of the app has always worked with.
   The old MongoDB documents looked like { _id, user, payment: { status … }, items: [...] }. These helpers return the same shapes,
   so pages, mappers (toOrder, toProduct …) and the website-facing types did not need to change.
   Convention: `_id` is the row id (a 24-character hex string), `null` columns become `undefined`, references are plain id strings. */

 
type Row = Record<string, any>;

/** A new 24-character hex id (same shape as the database default), for when an id is needed before the row is saved. */
export const newId = () => randomBytes(12).toString("hex");

/** Writes `null`/`undefined` into a nullable Json column. */
export const json = (v: unknown) => (v === undefined || v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));
/** For a Json column that is NOT nullable (it has a default): `undefined` leaves it alone. */
export const jsonOr = (v: unknown, dflt: unknown) => (v === undefined || v === null ? (dflt as Prisma.InputJsonValue) : (v as Prisma.InputJsonValue));

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** Json columns hold dates as text. This turns the named keys (anywhere inside the value) back into Date objects. */
export function reviveDates<T>(v: T, keys: string[] = ["at", "paidAt", "addedAt", "boardNotifiedAt", "peopleNotifiedAt"]): T {
  if (Array.isArray(v)) return v.map((x) => reviveDates(x, keys)) as T;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v as Row).map(([k, x]) => [k, keys.includes(k) && typeof x === "string" && ISO.test(x) ? new Date(x) : reviveDates(x, keys)])) as T;
  }
  return v;
}

/** Row → plain object: adds `_id`, turns `null` into `undefined`, optionally renames columns (e.g. { userId: "user" }). */
export function doc<T = any>(row: Row | null | undefined, rename: Record<string, string> = {}): T {
  if (!row) return row as T;
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[rename[k] ?? k] = v === null ? undefined : v;
  out._id = row.id;
  return out as T;
}
export const docs = <T = any>(rows: Row[], rename: Record<string, string> = {}): T[] => rows.map((r) => doc<T>(r, rename));

/* ---------- Product (sizes live in the ProductSize table) ---------- */
export const productInclude = { sizes: { orderBy: { position: "asc" } } } satisfies Prisma.ProductInclude;
export function productDoc(row: Row | null | undefined): any {
  if (!row) return row;
  const { sizes, ...rest } = row;
  const d = doc(rest);
  d.sizes = (sizes ?? []).map((s: Row) => ({ label: s.label, qty: s.qty }));
  return d;
}
/** Product fields (as produced by fieldsFromInput) → Prisma data. `sizes` replaces all sizes of the product. */
export function productData(f: Row, mode: "create" | "update" = "create"): any {
  const { sizes, specs, art, colors, kidSizes, ...rest } = f;
  const data: Row = { ...rest };
  if (specs !== undefined) data.specs = jsonOr(specs, {});
  if (art !== undefined) data.art = json(art);
  if (colors !== undefined) data.colors = jsonOr(colors, []);
  if (kidSizes !== undefined) data.kidSizes = jsonOr(kidSizes, []);
  if (sizes !== undefined) {
    const create = (sizes as Row[]).map((s, i) => ({ label: s.label, qty: s.qty ?? 0, position: i }));
    data.sizes = mode === "create" ? { create } : { deleteMany: {}, create };
  }
  return data;
}

/* ---------- Order (lines live in OrderItem; payment and tracking are flat columns) ---------- */
export const orderInclude = { items: { orderBy: { position: "asc" } } } satisfies Prisma.OrderInclude;
const PAYMENT_COLS: Record<string, string> = { method: "paymentMethod", status: "paymentStatus", razorpayOrderId: "razorpayOrderId", razorpayPaymentId: "razorpayPaymentId", paidAt: "paidAt", refundId: "refundId", advance: "paymentAdvance" };
const TRACKING_COLS: Record<string, string> = { carrier: "trackingCarrier", number: "trackingNumber", url: "trackingUrl", labelUrl: "trackingLabelUrl", shiprocketOrderId: "shiprocketOrderId", shipmentId: "shipmentId" };
const pick = (row: Row, cols: Record<string, string>) => {
  const o: Row = {};
  for (const [k, c] of Object.entries(cols)) if (row[c] !== null && row[c] !== undefined) o[k] = row[c];
  return Object.keys(o).length ? o : undefined;
};
export function orderDoc(row: Row | null | undefined): any {
  if (!row) return row;
  const { items, user, ...rest } = row;
  const d = doc(rest, { userId: "user" });
  d.items = (items ?? []).map((i: Row) => ({
    product: i.productId ?? undefined, slug: i.slug ?? undefined, name: i.name ?? undefined, brand: i.brand ?? undefined, size: i.size ?? undefined, color: i.color ?? undefined,
    price: i.price ?? undefined, quantity: i.quantity ?? undefined, image: i.image ?? undefined, art: i.art ?? undefined, stitch: i.stitch ?? undefined, returnable: i.returnable, exchangeable: i.exchangeable,
  }));
  const payment = pick(row, PAYMENT_COLS) ?? {};
  if (payment.advance) payment.advance = reviveDates(payment.advance);
  d.payment = payment;
  d.tracking = pick(row, TRACKING_COLS);
  for (const c of [...Object.values(PAYMENT_COLS), ...Object.values(TRACKING_COLS)]) delete d[c];
  d.timeline = reviveDates(row.timeline ?? []);
  d.trackingEvents = reviveDates(row.trackingEvents ?? []);
  d.reviewRequest = reviveDates(row.reviewRequest ?? undefined);
  return d;
}
/** Flat order columns from a partial `payment` / `tracking` object, e.g. orderPatch({ payment: { status: "paid" } }). */
export function flatten(prefix: "payment" | "tracking", obj: Row | undefined | null): Row {
  if (!obj) return {};
  const cols = prefix === "payment" ? PAYMENT_COLS : TRACKING_COLS;
  const out: Row = {};
  for (const [k, v] of Object.entries(obj)) if (cols[k]) out[cols[k]] = cols[k] === "paymentAdvance" ? json(v) : v;
  return out;
}
export const orderLines = (items: Row[] | undefined) =>
  (items ?? []).map((i, position) => ({
    position, productId: i.product ? String(i.product) : null, slug: i.slug, name: i.name, brand: i.brand, size: i.size, color: i.color, price: i.price, quantity: i.quantity, image: i.image,
    art: json(i.art), stitch: json(i.stitch), returnable: i.returnable ?? true, exchangeable: i.exchangeable ?? true,
  }));
/** A whole order in the old shape → Prisma create data. */
export function orderData(o: Row): any {
  const { items, payment, tracking, user, customer, coupon, address, gift, reviewRequest, timeline, trackingEvents, _id, id, ...rest } = o;
  return {
    ...rest,
    ...(id || _id ? { id: String(id ?? _id) } : {}),
    userId: String(user),
    customer: json(customer), coupon: json(coupon), address: json(address), gift: json(gift), reviewRequest: json(reviewRequest),
    timeline: jsonOr(timeline, []), trackingEvents: jsonOr(trackingEvents, []),
    ...flatten("payment", payment), ...flatten("tracking", tracking),
    items: { create: orderLines(items) },
  };
}
/** Appends one entry to a Json array column atomically (several webhooks can fire at once). Optional extra WHERE sql, e.g. `AND "status" = 'pending_payment'`. */
export const appendJson = (prisma: { $executeRawUnsafe: (q: string, ...v: any[]) => Promise<number> }, table: "Order" | "ReturnRequest", id: string, column: "timeline" | "trackingEvents", entry: unknown, extraWhere = "") =>
  prisma.$executeRawUnsafe(`UPDATE "${table}" SET "${column}" = COALESCE("${column}", '[]'::jsonb) || $1::jsonb WHERE "id" = $2 ${extraWhere}`, JSON.stringify([entry]), id);

/* ---------- Return request ---------- */
export function returnDoc(row: Row | null | undefined): any {
  if (!row) return row;
  const d = doc(row, { orderId: "order", userId: "user" });
  delete d.pickupAwb;
  d.timeline = reviveDates(row.timeline ?? []);
  d.refund = reviveDates(row.refund ?? undefined);
  return d;
}
/** Old-shape return fields → Prisma data (keeps the pickupAwb lookup column in step with pickup.awb). */
export function returnData(r: Row): any {
  const { order, user, customer, items, exchangeTo, pickup, refund, exchangeShipment, timeline, _id, id, ...rest } = r;
  const d: Row = { ...rest, ...(id || _id ? { id: String(id ?? _id) } : {}) };
  if (order !== undefined) d.orderId = String(order);
  if (user !== undefined) d.userId = String(user);
  if (customer !== undefined) d.customer = json(customer);
  if (items !== undefined) d.items = jsonOr(items, []);
  if (exchangeTo !== undefined) d.exchangeTo = json(exchangeTo);
  if (pickup !== undefined) { d.pickup = json(pickup); d.pickupAwb = pickup?.awb ?? null; }
  if (refund !== undefined) d.refund = json(refund);
  if (exchangeShipment !== undefined) d.exchangeShipment = json(exchangeShipment);
  if (timeline !== undefined) d.timeline = jsonOr(timeline, []);
  return d;
}

/* ---------- User (addresses live in the Address table) ---------- */
export const userInclude = { addresses: { orderBy: { position: "asc" } } } satisfies Prisma.UserInclude;
const USER_SECRETS = ["otpHash", "otpExpires", "otpAttempts", "otpSentAt", "resetTokenHash", "resetExpires"];
/** Like the old default: the one-time-code and reset-token fields are left out unless `withSecrets` is true. */
export function userDoc(row: Row | null | undefined, opts: { withSecrets?: boolean } = {}): any {
  if (!row) return row;
  const { addresses, ...rest } = row;
  const d = doc(rest);
  if (!opts.withSecrets) for (const k of USER_SECRETS) delete d[k];
  d.addresses = (addresses ?? []).map((a: Row) => doc(a, {}));
  d.addresses.forEach((a: Row) => { delete a.userId; delete a.position; });
  return d;
}
export const addressRows = (list: Row[] | undefined) =>
  (list ?? []).map((a, position) => ({ ...(a._id || a.id ? { id: String(a._id ?? a.id) } : {}), position, label: a.label ?? "Home", name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode, isDefault: !!a.isDefault }));

/* ---------- Cart (items are a Json array) ---------- */
export const cartDoc = (row: Row | null | undefined): any => {
  if (!row) return row;
  const d = doc(row, { userId: "user" });
  d.items = reviveDates(row.items ?? []);
  return d;
};

/** True for a 24-character hex id (what `mongoose.isValidObjectId` was used for). */
export const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{24}$/.test(v);
