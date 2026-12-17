// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const p: any = {
    returnRequest: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    order: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    product: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    productSize: { updateMany: vi.fn() },
    activityLog: { create: vi.fn() },
    $executeRawUnsafe: vi.fn(),
    $transaction: vi.fn(),
  };
  return p;
});
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: db }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn(), createSession: vi.fn(), destroySession: vi.fn() }));
const box = vi.hoisted(() => ({ rules: null as any, saved: null as any }));
vi.mock("@/lib/settings", () => ({ getRules: async () => box.rules, saveRules: async (r: any) => { box.saved = r; return r; } }));
vi.mock("@/lib/return-notify", () => ({ notifyReturn: vi.fn() }));
vi.mock("@/lib/order-notify", () => ({ notifyOrder: vi.fn() }));
vi.mock("@/lib/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/orders")>()), putBack: vi.fn(), markOrderPaid: vi.fn() }));
const rp = vi.hoisted(() => ({ refund: vi.fn() }));
vi.mock("@/lib/razorpay", async (orig) => ({ ...(await orig<typeof import("@/lib/razorpay")>()), razorpayConfigured: () => true, razorpay: () => ({ payments: { refund: rp.refund } }) }));
const sr = vi.hoisted(() => ({ ship: vi.fn(), pickup: vi.fn() }));
vi.mock("@/lib/shiprocket", async (orig) => ({ ...(await orig<typeof import("@/lib/shiprocket")>()), shipOrder: sr.ship, createReturnPickup: sr.pickup, shiprocketConfigured: () => true }));

import { getSession } from "@/lib/auth";
import { putBack } from "@/lib/orders";
import { notifyReturn } from "@/lib/return-notify";
import { notifyOrder } from "@/lib/order-notify";
import { mergeRules } from "@/lib/rules";
import { GET as rulesGet, PUT as rulesPut } from "@/app/api/admin/store-rules/route";
import { POST as returnAction } from "@/app/api/admin/returns/[id]/route";
import { POST as shipRoute } from "@/app/api/admin/orders/[id]/ship/route";
import { POST as webhook } from "@/app/api/shiprocket/webhook/route";
import { POST as bulk } from "@/app/api/admin/products/bulk/route";
import { ID, ctx, jsonReq } from "./utils";

const admin = { id: "a1", email: "o@s.com", name: "Owner" };

beforeEach(() => {
  vi.clearAllMocks();
  box.rules = mergeRules(null);
  vi.mocked(getSession).mockResolvedValue(admin);
  db.$executeRawUnsafe.mockResolvedValue(1);
  db.$transaction.mockImplementation(async (arg: any) => (typeof arg === "function" ? arg(db) : Promise.all(arg)));
  db.order.update.mockResolvedValue({});
  db.returnRequest.update.mockImplementation(async ({ data }: any) => ({ ...retRow(), ...data }));
});
/** Timeline entries appended with the raw `||` statement (what appendJson does). */
const appended = () => db.$executeRawUnsafe.mock.calls.map((c: any[]) => JSON.parse(c[1])[0]);

/* ------------------------------------------------------------ store rules */
const validRules = () => JSON.parse(JSON.stringify(mergeRules(null)));
describe("store rules API", () => {
  it("is admin-only", async () => {
    vi.mocked(getSession).mockResolvedValue(null as any);
    expect((await rulesGet(jsonReq("/x", "GET"), ctx())).status).toBe(401);
    expect((await rulesPut(jsonReq("/x", "PUT", validRules()), ctx())).status).toBe(401);
  });
  it("saves valid rules and fills in defaults", async () => {
    const body = validRules(); body.cod.advance = 150; body.cod.blockedPincodes = ["7941", "110001*"]; body.returns.returnDays = 10;
    const res = await rulesPut(jsonReq("/x", "PUT", body), ctx());
    expect(res.status).toBe(200);
    expect(box.saved.cod).toMatchObject({ advance: 150, blockedPincodes: ["7941", "110001*"] });
    expect(box.saved.returns.returnDays).toBe(10);
  });
  it("rejects bad pincodes, empty reason lists and impossible size ranges", async () => {
    let b = validRules(); b.cod.blockedPincodes = ["abc"];
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
    b = validRules(); b.returns.reasons = [];
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
    b = validRules(); b.sizeAdvisor.rows[0].minHeight = 170; b.sizeAdvisor.rows[0].maxHeight = 150;
    const r = await rulesPut(jsonReq("/x", "PUT", b), ctx());
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/minimum/);
  });
  it("a sale countdown needs a future end time", async () => {
    const b = validRules(); b.saleTimer = { ...b.saleTimer, active: true, endsAt: new Date(Date.now() - 1000).toISOString() };
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
    b.saleTimer.endsAt = new Date(Date.now() + 86_400_000).toISOString();
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(200);
  });
});

/* ------------------------------------------------------------ returns: admin actions */
/** A return request row as stored in the database (FK columns renamed, Json columns inline). */
const retRow = (over: any = {}) => ({
  id: ID, number: "RT-1", orderId: "o1", orderNumber: "OD-1", userId: "u1", customer: { name: "Ravi", email: "r@x.com", phone: "9876543210" }, type: "return", reason: "Size is too small", photos: [],
  items: [{ index: 0, product: "p1", slug: "suit", name: "Suit", size: "M", price: 1000, quantity: 2 }], status: "requested", timeline: [] as any[], restocked: false, createdAt: new Date(), ...over,
});
const found = (over: any = {}) => db.returnRequest.findUnique.mockResolvedValue(retRow(over));
const act = (body: any) => returnAction(jsonReq(`/api/admin/returns/${ID}`, "POST", body), ctx({ id: ID }));
/** What the action saved with prisma.returnRequest.update. */
const saved = () => { const c = db.returnRequest.update.mock.calls[0][0]; expect(c.where).toEqual({ id: ID }); return c.data; };

describe("return request actions", () => {
  it("approve → emails the customer and logs who did it", async () => {
    found();
    const res = await act({ action: "approve" });
    expect(res.status).toBe(200);
    expect(saved().status).toBe("approved");
    expect(saved().timeline.at(-1)).toMatchObject({ status: "approved", by: "Owner" });
    expect(notifyReturn).toHaveBeenCalledWith("approved", expect.anything());
  });
  it("reject needs a reason for the customer", async () => {
    found();
    expect((await act({ action: "reject" })).status).toBe(400);
    expect(db.returnRequest.update).not.toHaveBeenCalled();
    expect((await act({ action: "reject", note: "Item was worn" })).status).toBe(200);
    expect(saved()).toMatchObject({ status: "rejected", adminNote: "Item was worn" });
  });
  it("steps cannot be skipped (can't refund a request that is only 'requested')", async () => {
    found();
    const res = await act({ action: "refund", amount: 1000, method: "manual" });
    expect(res.status).toBe(409);
    expect(db.returnRequest.update).not.toHaveBeenCalled();
  });
  it("received puts the pieces back into the right size, unless the owner unticks it", async () => {
    found({ status: "approved" });
    await act({ action: "received", restock: true });
    expect(putBack).toHaveBeenCalledWith("p1", 2, "M");
    expect(saved()).toMatchObject({ status: "received", restocked: true });
    vi.mocked(putBack).mockClear();
    found({ status: "approved" });
    await act({ action: "received", restock: false });
    expect(putBack).not.toHaveBeenCalled();
  });
  describe("refund", () => {
    const setup = (order: any, prior: any[] = []) => {
      db.order.findUnique.mockResolvedValue(order);
      db.returnRequest.findMany.mockResolvedValue(prior);
    };
    const paid = { total: 2500, paymentMethod: "razorpay", paymentStatus: "paid", razorpayPaymentId: "pay_1" };
    it("online orders are refunded through Razorpay, in paise", async () => {
      setup(paid); found({ status: "received" });
      rp.refund.mockResolvedValue({ id: "rfnd_1" });
      expect((await act({ action: "refund", amount: 2000, method: "razorpay" })).status).toBe(200);
      expect(rp.refund).toHaveBeenCalledWith("pay_1", expect.objectContaining({ amount: 200000 }));
      expect(saved()).toMatchObject({ status: "refunded", refund: expect.objectContaining({ amount: 2000, method: "razorpay", refundId: "rfnd_1" }) });
    });
    it("cannot refund more than the order total minus earlier refunds", async () => {
      setup(paid, [{ refund: { amount: 1000 } }]); found({ status: "received" });
      const res = await act({ action: "refund", amount: 2000, method: "razorpay" });
      expect(res.status).toBe(400);
      expect(rp.refund).not.toHaveBeenCalled();
    });
    it("a COD order cannot be refunded online, but can be recorded as refunded manually", async () => {
      setup({ total: 2000, paymentMethod: "cod", paymentStatus: "paid" }); found({ status: "received" });
      expect((await act({ action: "refund", amount: 1000, method: "razorpay" })).status).toBe(400);
      expect((await act({ action: "refund", amount: 1000, method: "manual", note: "UPI ref 123" })).status).toBe(200);
      expect(saved().refund).toMatchObject({ method: "manual", note: "UPI ref 123" });
    });
    it("a failed Razorpay refund keeps the request open", async () => {
      setup(paid); found({ status: "received" });
      rp.refund.mockRejectedValue({ error: { description: "Insufficient balance" } });
      const res = await act({ action: "refund", amount: 1000, method: "razorpay" });
      expect(res.status).toBe(502);
      expect(db.returnRequest.update).not.toHaveBeenCalled(); // still "received"
    });
    it("exchanges are not refunded", async () => {
      setup(paid); found({ status: "received", type: "exchange" });
      expect((await act({ action: "refund", amount: 100, method: "manual" })).status).toBe(400);
    });
  });
  describe("exchange shipping", () => {
    it("takes the replacement size out of stock and records the shipment", async () => {
      found({ status: "received", type: "exchange", exchangeTo: { size: "L" } });
      db.productSize.updateMany.mockResolvedValue({ count: 1 }); db.product.updateMany.mockResolvedValue({ count: 1 });
      expect((await act({ action: "exchange_ship", carrier: "Delhivery", awb: "AWB9" })).status).toBe(200);
      expect(db.productSize.updateMany).toHaveBeenCalledWith({ where: { productId: "p1", label: "L", qty: { gte: 2 } }, data: { qty: { decrement: 2 } } });
      expect(db.product.updateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { quantity: { decrement: 2 } } });
      expect(saved()).toMatchObject({ status: "exchange_shipped", exchangeShipment: { carrier: "Delhivery", awb: "AWB9" } });
    });
    it("refuses when the new size sold out meanwhile", async () => {
      found({ status: "approved", type: "exchange", exchangeTo: { size: "L" } });
      db.productSize.updateMany.mockResolvedValue({ count: 0 });
      expect((await act({ action: "exchange_ship" })).status).toBe(409);
      expect(db.returnRequest.update).not.toHaveBeenCalled(); // stays "approved"
      expect(db.product.updateMany).not.toHaveBeenCalled();
    });
  });
  it("books a Shiprocket reverse pickup", async () => {
    found({ status: "approved" });
    db.order.findUnique.mockResolvedValue({ address: { name: "Ravi", phone: "9876543210", line1: "x", city: "Pune", state: "MH", pincode: "411001" } });
    sr.pickup.mockResolvedValue({ orderId: "1", shipmentId: "2", awb: "AWB77", courier: "Xpressbees" });
    expect((await act({ action: "shiprocket_pickup" })).status).toBe(200);
    expect(saved()).toMatchObject({ status: "pickup_scheduled", pickup: expect.objectContaining({ awb: "AWB77", carrier: "Xpressbees" }), pickupAwb: "AWB77" });
  });
});

/* ------------------------------------------------------------ Shiprocket one-click ship */
/** An order row as the database returns it (flat payment / tracking columns, items included). */
const ordRow = (over: any = {}) => ({
  id: ID, orderNumber: "OD-1", status: "confirmed", createdAt: new Date(), userId: "u1", customer: { name: "Ravi", email: "r@x.com", phone: "9876543210" }, address: { name: "Ravi", phone: "9876543210", line1: "x", city: "Pune", state: "MH", pincode: "411001" },
  items: [{ position: 0, name: "Suit", slug: "suit", size: "M", quantity: 1, price: 1000 }], total: 1079, subtotal: 1000, shipping: 79,
  paymentMethod: "cod", paymentStatus: "pending", paymentAdvance: { amount: 100, status: "paid" }, timeline: [], trackingEvents: [], ...over,
});
describe("POST /api/admin/orders/:id/ship", () => {
  it("creates the shipment, saves AWB + label, marks shipped and emails the customer; COD advance is deducted", async () => {
    db.order.findUnique.mockResolvedValue(ordRow());
    sr.ship.mockResolvedValue({ orderId: "11", shipmentId: "22", awb: "AWB1", courier: "Delhivery", labelUrl: "https://l/1.pdf", warnings: [] });
    const res = await shipRoute(jsonReq("/x", "POST", {}), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(sr.ship.mock.calls[0][0]).toMatchObject({ paymentMethod: "cod", advancePaid: 100, total: 1079 });
    const { where, data } = db.order.update.mock.calls[0][0];
    expect(where).toEqual({ id: ID });
    expect(data).toMatchObject({ status: "shipped", trackingCarrier: "Delhivery", trackingNumber: "AWB1", trackingLabelUrl: "https://l/1.pdf", shiprocketOrderId: "11", shipmentId: "22" });
    expect(appended().map((e: any) => e.status)).toEqual(["shipped"]); // already confirmed: only the "shipped" entry
    expect(notifyOrder).toHaveBeenCalledWith("shipped", expect.objectContaining({ status: "shipped", tracking: expect.objectContaining({ number: "AWB1" }) }));
  });
  it("won't ship twice or ship cancelled / unpaid orders", async () => {
    db.order.findUnique.mockResolvedValue(ordRow({ shiprocketOrderId: "9" }));
    expect((await shipRoute(jsonReq("/x", "POST", {}), ctx({ id: ID }))).status).toBe(409);
    db.order.findUnique.mockResolvedValue(ordRow({ status: "pending_payment" }));
    expect((await shipRoute(jsonReq("/x", "POST", {}), ctx({ id: ID }))).status).toBe(400);
    expect(sr.ship).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ Shiprocket webhook */
describe("POST /api/shiprocket/webhook", () => {
  const hook = (body: any, key?: string) => webhook(jsonReq("/api/shiprocket/webhook", "POST", body, key ? { "x-api-key": key } : {}), ctx());
  /** Pretends the database keeps the order: later reads see what earlier updates wrote. */
  const stored = (over: any = {}) => {
    let row = ordRow({ status: "shipped", paymentAdvance: null, ...over });
    db.order.findFirst.mockResolvedValue({ id: ID });
    db.order.findUnique.mockImplementation(async () => structuredClone(row));
    db.order.update.mockImplementation(async ({ data }: any) => { row = JSON.parse(JSON.stringify({ ...row, ...data })); return row; });
  };
  const lastWrite = () => db.order.update.mock.calls.at(-1)![0].data;
  beforeEach(() => { vi.stubEnv("SHIPROCKET_WEBHOOK_TOKEN", "tok123"); });
  it("rejects calls without the secret token (and when none is configured)", async () => {
    expect((await hook({ awb: "A", current_status: "DELIVERED" })).status).toBe(401);
    expect((await hook({ awb: "A", current_status: "DELIVERED" }, "wrong")).status).toBe(401);
    vi.stubEnv("SHIPROCKET_WEBHOOK_TOKEN", "");
    expect((await hook({ awb: "A" }, "x")).status).toBe(503);
  });
  it("DELIVERED marks the order delivered, starts the return window and collects COD", async () => {
    stored();
    const res = await hook({ awb: "AWB1", current_status: "DELIVERED", current_timestamp: "23 05 2026 11:43:52", scans: [{ location: "Pune", activity: "Delivered" }] }, "tok123");
    expect(res.status).toBe(200);
    expect(db.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { trackingNumber: "AWB1" } }));
    expect(lastWrite()).toMatchObject({ status: "delivered", paymentStatus: "paid" });
    expect(new Date(lastWrite().deliveredAt)).toBeInstanceOf(Date);
    expect(lastWrite().trackingEvents[0]).toMatchObject({ status: "DELIVERED", location: "Pune" });
    expect(notifyOrder).toHaveBeenCalledWith("delivered", expect.objectContaining({ status: "delivered" }));
  });
  it("RTO / undelivered updates are logged but never mark the order delivered", async () => {
    stored();
    await hook({ awb: "AWB1", current_status: "RTO DELIVERED" }, "tok123");
    expect(lastWrite().status).toBe("shipped");
    expect(lastWrite().trackingEvents).toHaveLength(1);
  });
  it("repeated identical scans are not duplicated", async () => {
    stored();
    const body = { awb: "AWB1", current_status: "IN TRANSIT", current_timestamp: "23 05 2026 11:43:52" };
    await hook(body, "tok123"); await hook(body, "tok123");
    expect(lastWrite().trackingEvents).toHaveLength(1);
  });
  it("a delivered reverse-pickup marks the return as received", async () => {
    db.order.findFirst.mockResolvedValue(null);
    db.returnRequest.findFirst.mockResolvedValue(retRow({ status: "pickup_scheduled", pickupAwb: "AWB77" }));
    await hook({ awb: "AWB77", current_status: "DELIVERED" }, "tok123");
    expect(db.returnRequest.findFirst).toHaveBeenCalledWith({ where: { pickupAwb: "AWB77" } });
    expect(db.returnRequest.update).toHaveBeenCalledWith({ where: { id: ID }, data: { status: "received" } });
    expect(appended().map((e: any) => e.status)).toContain("received");
  });
});

/* ------------------------------------------------------------ bulk upload */
describe("POST /api/admin/products/bulk", () => {
  beforeEach(() => { db.product.findUnique.mockResolvedValue(null); db.product.create.mockResolvedValue({ id: "np1" }); });
  it("saves valid rows and reports the bad ones by spreadsheet row number", async () => {
    const rows = [
      { name: "Maroon Suit", category: "Suit Sets", price: "2499", mrp: "3499", sizes: "S:2,M:3", colors: "Maroon:#8c1d40,Green", description: "A nice soft suit set.", returnable: "no", badges: "New|Trending" },
      { name: "", category: "Kurtis", price: "999", sizes: "M", description: "No name here at all." },
      { name: "Cheap Kurti", category: "Kurtis", price: "abc", sizes: "M", description: "Price is not a number." },
    ];
    const res = await bulk(jsonReq("/api/admin/products/bulk", "POST", { rows }), ctx());
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created).toBe(1);
    expect(body.failed.map((f: any) => f.row)).toEqual([3, 4]);
    expect(db.product.create).toHaveBeenCalledTimes(1);
    const data = db.product.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ name: "Maroon Suit", slug: "maroon-suit", quantity: 5, returnable: false, exchangeable: true, badges: ["New", "Trending"], mrp: 3499 });
    expect(data.sizes).toEqual({ create: [{ label: "S", qty: 2, position: 0 }, { label: "M", qty: 3, position: 1 }] });
    expect(data.colors).toEqual([{ name: "Maroon", hex: "#8c1d40", images: [] }, { name: "Green", hex: undefined, images: [] }]);
  });
  it("is admin-only and limited in size", async () => {
    expect((await bulk(jsonReq("/x", "POST", { rows: [] }), ctx())).status).toBe(400);
    expect((await bulk(jsonReq("/x", "POST", { rows: Array.from({ length: 201 }, () => ({ name: "x" })) }), ctx())).status).toBe(400);
    vi.mocked(getSession).mockResolvedValue(null as any);
    expect((await bulk(jsonReq("/x", "POST", { rows: [{ name: "x" }] }), ctx())).status).toBe(401);
  });
});

/* ------------------------------------------------------------ Razorpay webhook */
describe("POST /api/razorpay/webhook", async () => {
  const crypto = await import("node:crypto");
  const { POST: rzpHook } = await import("@/app/api/razorpay/webhook/route");
  const { markOrderPaid } = await import("@/lib/orders");
  const sign = (b: string) => crypto.createHmac("sha256", "whsec").update(b).digest("hex");
  const call = (body: any, sig?: string) => { const raw = JSON.stringify(body); return rzpHook(jsonReq("/api/razorpay/webhook", "POST", raw, { "x-razorpay-signature": sig ?? sign(raw) }), ctx()); };
  const captured = (amount = 100000) => ({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount } } } });
  const row = { id: "o1", orderNumber: "OD-1", total: 1000, walletUsed: 0, paymentMethod: "razorpay", razorpayOrderId: "order_1", items: [] };
  beforeEach(() => { vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "whsec"); (markOrderPaid as any).mockReset?.(); });
  it("rejects a bad signature", async () => { expect((await call(captured(), "bad")).status).toBe(401); });
  it("rejects when no secret is configured", async () => { vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", ""); expect((await call(captured())).status).toBe(503); });
  it("ignores unrelated events", async () => { expect(await (await call({ event: "payment.failed" })).json()).toMatchObject({ ignored: true }); });
  it("ignores a payment whose amount does not match the order", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.order.findFirst.mockResolvedValue(row);
    expect(await (await call(captured(5))).json()).toMatchObject({ reason: "amount-mismatch" });
    expect(markOrderPaid).not.toHaveBeenCalled();
  });
  it("marks a matching order paid and emails the customer", async () => {
    db.order.findFirst.mockResolvedValue(row); db.order.findUnique.mockResolvedValue(row);
    (markOrderPaid as any).mockResolvedValue(true);
    expect(await (await call(captured())).json()).toMatchObject({ updated: true });
    expect(db.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { razorpayOrderId: "order_1" } }));
    expect(markOrderPaid).toHaveBeenCalledWith("o1", "pay_1");
    expect(notifyOrder).toHaveBeenCalledWith("paid", expect.objectContaining({ _id: "o1" }));
  });
});
