// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const p: any = {
    order: { findUnique: vi.fn(), update: vi.fn() },
    activityLog: { create: vi.fn() },
    $executeRawUnsafe: vi.fn(),
    $transaction: vi.fn(),
  };
  return p;
});
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: db }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/user-auth", () => ({ getUserSession: vi.fn() }));
vi.mock("@/lib/order-notify", () => ({ notifyOrder: vi.fn() }));
vi.mock("@/lib/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/orders")>()), cancelOrder: vi.fn() }));

import { getSession } from "@/lib/auth";
import { notifyOrder } from "@/lib/order-notify";
import { cancelOrder } from "@/lib/orders";
import { orderDoc } from "@/lib/db-map";
import { PATCH } from "@/app/api/admin/orders/[id]/route";
import { ID, ctx, jsonReq } from "./utils";

/** A database row for an order (flat payment / tracking columns, items included). */
const row = (over: any = {}) => ({
  id: ID, orderNumber: "LC-1", status: "confirmed", total: 5000, userId: "u1", customer: {}, address: {}, items: [],
  paymentMethod: "razorpay", paymentStatus: "paid", timeline: [], trackingEvents: [], ...over,
});
const patch = (body: unknown, id = ID) => PATCH(jsonReq(`/api/admin/orders/${id}`, "PATCH", body), ctx({ id }));
/** What the route wrote with prisma.order.update (data) and which timeline entries it appended. */
const written = () => db.order.update.mock.calls[0][0] as { where: any; data: any };
const appended = () => db.$executeRawUnsafe.mock.calls.map((c: any[]) => JSON.parse(c[1])[0]);

beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue({ id: "a1", email: "o@shop.com", name: "Owner" });
  db.order.update.mockResolvedValue({});
  db.$executeRawUnsafe.mockResolvedValue(1);
  db.$transaction.mockImplementation(async (arg: any) => (typeof arg === "function" ? arg(db) : Promise.all(arg)));
});

describe("PATCH /api/admin/orders/:id", () => {
  it("moves an order forward and writes the timeline", async () => {
    db.order.findUnique.mockResolvedValue(row({ status: "placed", paymentMethod: "cod", paymentStatus: "pending" }));
    const res = await patch({ status: "confirmed", note: "Called the customer" });
    expect(res.status).toBe(200);
    expect(written().where).toEqual({ id: ID });
    expect(written().data.status).toBe("confirmed");
    expect(appended()[0]).toMatchObject({ status: "confirmed", note: "Called the customer" });
    expect((await res.json()).order.status).toBe("confirmed");
  });

  it("shipping needs a tracking number, which is saved and emailed to the customer", async () => {
    db.order.findUnique.mockResolvedValue(row());
    expect((await patch({ status: "shipped" })).status).toBe(400);
    expect(db.order.update).not.toHaveBeenCalled();
    const res = await patch({ status: "shipped", carrier: "Delhivery", trackingNumber: "DLV123" });
    expect(res.status).toBe(200);
    expect(written().data).toMatchObject({ status: "shipped", trackingCarrier: "Delhivery", trackingNumber: "DLV123" });
    expect(notifyOrder).toHaveBeenCalledWith("shipped", expect.objectContaining({ status: "shipped", tracking: expect.objectContaining({ carrier: "Delhivery", number: "DLV123" }) }));
  });

  it("delivering a Cash on Delivery order records that the cash was collected", async () => {
    db.order.findUnique.mockResolvedValue(row({ status: "shipped", paymentMethod: "cod", paymentStatus: "pending" }));
    await patch({ status: "delivered" });
    expect(written().data).toMatchObject({ status: "delivered", paymentStatus: "paid" });
    expect(written().data.paidAt).toBeInstanceOf(Date);
    expect(written().data.deliveredAt).toBeInstanceOf(Date);
    expect(notifyOrder).toHaveBeenCalledWith("delivered", expect.objectContaining({ status: "delivered", payment: expect.objectContaining({ status: "paid" }) }));
  });

  it("does not allow impossible jumps", async () => {
    db.order.findUnique.mockResolvedValue(row({ status: "placed" }));
    expect((await patch({ status: "delivered" })).status).toBe(400);
    db.order.findUnique.mockResolvedValue(row({ status: "delivered" }));
    expect((await patch({ status: "shipped", trackingNumber: "X" })).status).toBe(400);
    expect(db.order.update).not.toHaveBeenCalled();
  });

  it("cancelling goes through the refund + restock logic", async () => {
    vi.mocked(cancelOrder).mockResolvedValue(orderDoc(row({ status: "cancelled", paymentStatus: "refunded" })));
    const res = await patch({ status: "cancelled", note: "Out of stock" });
    expect(cancelOrder).toHaveBeenCalledWith(ID, { by: "admin", note: "Out of stock" });
    expect((await res.json()).order.status).toBe("cancelled");
    expect(notifyOrder).toHaveBeenCalledWith("cancelled", expect.anything());
  });

  it("rejects unknown statuses, bad ids and missing orders", async () => {
    expect((await patch({ status: "pending_payment" })).status).toBe(400);
    expect((await patch({ status: "confirmed" }, "bad")).status).toBe(404);
    db.order.findUnique.mockResolvedValue(null);
    expect((await patch({ status: "confirmed" })).status).toBe(404);
  });
});
