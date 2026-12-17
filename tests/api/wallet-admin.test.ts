// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";


vi.mock("@/lib/auth", () => ({ getSession: vi.fn(), createSession: vi.fn(), destroySession: vi.fn() }));
const db = vi.hoisted(() => ({
  returnRequest: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  order: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  activityLog: { create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: db }));
const box = vi.hoisted(() => ({ rules: null as any }));
vi.mock("@/lib/settings", () => ({ getRules: async () => box.rules, saveRules: async (r: any) => r }));
vi.mock("@/lib/return-notify", () => ({ notifyReturn: vi.fn() }));
vi.mock("@/lib/orders", () => ({ putBack: vi.fn() }));
const w = vi.hoisted(() => ({ credit: vi.fn(async () => 1000), debit: vi.fn(async () => true) }));
vi.mock("@/lib/wallet", () => ({ creditWallet: w.credit, debitWallet: w.debit }));
vi.mock("@/lib/razorpay", () => ({ razorpayConfigured: () => true, razorpay: () => ({ payments: { refund: vi.fn() } }) }));

import { getSession } from "@/lib/auth";
import { mergeRules } from "@/lib/rules";
import { POST as returnAction } from "@/app/api/admin/returns/[id]/route";
import { POST as walletAdjust } from "@/app/api/admin/customers/[id]/wallet/route";
import { PUT as rulesPut } from "@/app/api/admin/store-rules/route";
import { ID, ctx, jsonReq } from "./utils";

const admin = { id: "a1", email: "o@s.com", name: "Owner" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(admin);
  box.rules = mergeRules({ wallet: { enabled: true, bonusPercent: 5 } } as any);
  w.credit.mockResolvedValue(1000); w.debit.mockResolvedValue(true);
  db.returnRequest.update.mockImplementation(async ({ data }: any) => ({ ...retRow(), ...data }));
});

/** A return request row as stored in the database (FK columns renamed, Json columns inline). */
const retRow = (over: any = {}) => ({ id: ID, number: "RT-1", orderId: "o1", orderNumber: "OD-1", userId: "u1", customer: { name: "Ravi", email: "r@x.com", phone: "9876543210" }, type: "return", reason: "x", photos: [], items: [{ index: 0, product: "p1", name: "Suit", size: "M", price: 1000, quantity: 2 }], status: "received", timeline: [], createdAt: new Date(), ...over });
const refund = (body: any) => returnAction(jsonReq(`/api/admin/returns/${ID}`, "POST", { action: "refund", ...body }), ctx({ id: ID }));
/** The order being refunded (flat payment columns) and no earlier refunds. */
const order = (o: any = {}) => { db.order.findUnique.mockResolvedValue({ total: 2500, paymentMethod: "cod", paymentStatus: "paid", ...o }); db.returnRequest.findMany.mockResolvedValue([]); };
const customer = (u: any) => db.user.findUnique.mockResolvedValue(u);
const savedData = () => db.returnRequest.update.mock.calls[0][0].data;

describe("refund to the wallet", () => {
  it("credits the amount plus the owner's bonus % as two history entries", async () => {
    order(); db.returnRequest.findUnique.mockResolvedValue(retRow()); customer({ guest: false });
    const res = await refund({ amount: 2000, method: "wallet" });
    expect(res.status).toBe(200);
    expect(w.credit).toHaveBeenNthCalledWith(1, "u1", 2000, expect.objectContaining({ type: "refund", by: "Owner" }));
    expect(w.credit).toHaveBeenNthCalledWith(2, "u1", 100, expect.objectContaining({ type: "bonus" })); // 5% of 2000
    expect(db.returnRequest.update.mock.calls[0][0].where).toEqual({ id: ID });
    expect(savedData()).toMatchObject({ status: "refunded", refund: { amount: 2000, bonus: 100, method: "wallet" } });
  });
  it("no bonus entry when the bonus is 0%", async () => {
    box.rules = mergeRules({ wallet: { enabled: true, bonusPercent: 0 } } as any);
    order(); db.returnRequest.findUnique.mockResolvedValue(retRow()); customer({ guest: false });
    await refund({ amount: 500, method: "wallet" });
    expect(w.credit).toHaveBeenCalledTimes(1);
  });
  it("is refused for guests and when the wallet is switched off", async () => {
    order(); db.returnRequest.findUnique.mockResolvedValue(retRow()); customer({ guest: true });
    expect((await refund({ amount: 500, method: "wallet" })).status).toBe(400);
    box.rules = mergeRules({ wallet: { enabled: false } } as any);
    expect((await refund({ amount: 500, method: "wallet" })).status).toBe(400);
    expect(w.credit).not.toHaveBeenCalled();
  });
  it("still cannot refund more than the order total", async () => {
    order({ total: 1000 }); db.returnRequest.findUnique.mockResolvedValue(retRow()); customer({ guest: false });
    expect((await refund({ amount: 1500, method: "wallet" })).status).toBe(400);
  });
});

describe("POST /api/admin/customers/:id/wallet", () => {
  const adj = (body: any) => walletAdjust(jsonReq("/x", "POST", body), ctx({ id: ID }));
  beforeEach(() => { customer({ guest: false, walletBalance: 300 }); });
  it("adds credit with a reason", async () => {
    const res = await adj({ amount: 200, note: "Festival gift" });
    expect(res.status).toBe(200);
    expect(w.credit).toHaveBeenCalledWith(ID, 200, expect.objectContaining({ type: "adjustment", note: "Festival gift", by: "Owner" }));
  });
  it("removes credit, but never below zero", async () => {
    expect((await adj({ amount: -100, note: "Correction" })).status).toBe(200);
    expect(w.debit).toHaveBeenCalledWith(ID, 100, expect.anything());
    w.debit.mockResolvedValue(false);
    expect((await adj({ amount: -900, note: "Too much" })).status).toBe(400);
  });
  it("needs a reason, a non-zero amount and a real (non-guest) customer", async () => {
    expect((await adj({ amount: 100, note: "" })).status).toBe(400);
    expect((await adj({ amount: 0, note: "nothing" })).status).toBe(400);
    customer({ guest: true });
    expect((await adj({ amount: 100, note: "gift" })).status).toBe(400);
  });
  it("is admin-only", async () => {
    vi.mocked(getSession).mockResolvedValue(null as any);
    expect((await adj({ amount: 100, note: "gift" })).status).toBe(401);
  });
});

describe("store rules: delivery + wallet", () => {
  const rules = () => JSON.parse(JSON.stringify(mergeRules(null)));
  it("accepts delivery time rules with area overrides", async () => {
    const b = rules(); b.delivery = { handlingDays: 0, cutoffHour: 17, transitMin: 2, transitMax: 5, sundayOff: false, overrides: [{ prefix: "11", min: 1, max: 2 }] }; b.wallet.bonusPercent = 5;
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(200);
  });
  it("rejects a bad cut-off hour, a bad area prefix and a huge bonus", async () => {
    let b = rules(); b.delivery.cutoffHour = 30;
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
    b = rules(); b.delivery.overrides = [{ prefix: "abc", min: 1, max: 2 }];
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
    b = rules(); b.wallet.bonusPercent = 80;
    expect((await rulesPut(jsonReq("/x", "PUT", b), ctx())).status).toBe(400);
  });
});
