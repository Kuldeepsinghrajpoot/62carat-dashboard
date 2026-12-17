import crypto from "node:crypto";
import { connectDB, prisma } from "./db";
import { Prisma } from "@/generated/prisma/client";
import { appendJson, orderData, orderDoc, orderInclude } from "./db-map";
import { HttpError } from "./api-helpers";
import { codStatus, computeTotals, estimateDelivery, pincodeListed } from "./rules";
import { creditWallet, debitWallet } from "./wallet";
import { getRules } from "./settings";
import { checkoutParams, razorpay, razorpayConfigured } from "./razorpay";
import { unitsOf } from "./repo";
import { getCartLines } from "./repo-shop";
import { customerCanCancel } from "./order-flow";
import { invoiceOnConfirm, voidInvoiceForOrder } from "./invoice-store";
import type { Address, CustomerUser, OrderStatus, PaymentMethod } from "./types";

const PAYMENT_WINDOW_MS = 30 * 60_000;


type Item = { productId: string; quantity: number; name: string; size?: string };

const makeOrderNumber = () => {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `${process.env.ORDER_PREFIX || "OD"}-${ymd}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
};

/** Marker thrown inside a transaction to roll everything back when a stock guard fails. */
class StockShort extends Error {}

/** Returns units to stock — to the exact size when the line has one. */
export async function putBack(productId: string, quantity: number, size?: string) {
  await prisma.$transaction(async (tx) => {
    if (size) await tx.productSize.updateMany({ where: { productId, label: size }, data: { qty: { increment: quantity } } });
    await tx.product.updateMany({ where: { id: productId }, data: { quantity: { increment: quantity } } });
    // Mongo's $inc created a missing quantity; a NULL stays NULL under increment, so set it
    await tx.product.updateMany({ where: { id: productId, quantity: null }, data: { quantity } });
  });
}

/** Takes units out of stock atomically. If any item cannot be fully reserved, everything taken so far is put back. */
export async function reserveStock(items: Item[]) {
  const taken: Item[] = [];
  for (const it of items) {
    if (it.size) {
      // clothing: take the units out of that exact size (and out of the product total), both or neither
      try {
        await prisma.$transaction(async (tx) => {
          const r = await tx.productSize.updateMany({ where: { productId: it.productId, label: it.size, qty: { gte: it.quantity } }, data: { qty: { decrement: it.quantity } } });
          if (r.count !== 1) throw new StockShort();
          await tx.product.updateMany({ where: { id: it.productId }, data: { quantity: { decrement: it.quantity } } });
        });
      } catch (e) {
        if (!(e instanceof StockShort)) throw e;
        for (const t of taken) await putBack(t.productId, t.quantity, t.size);
        throw new HttpError(`Sorry, "${it.name}" (${it.size}) is no longer available in the quantity you chose. Please update your cart.`, 409);
      }
      taken.push(it);
      continue;
    }
    // older products may not have a numeric quantity yet
    const row = await prisma.product.findUnique({ where: { id: it.productId }, select: { quantity: true, stock: true, stockCount: true } });
    if (row && typeof row.quantity !== "number") await prisma.product.updateMany({ where: { id: it.productId, quantity: null }, data: { quantity: unitsOf(row) } });
    const res = await prisma.product.updateMany({ where: { id: it.productId, quantity: { gte: it.quantity } }, data: { quantity: { decrement: it.quantity } } });
    if (res.count !== 1) {
      for (const t of taken) await putBack(t.productId, t.quantity, t.size);
      throw new HttpError(`Sorry, "${it.name}" is no longer available in the quantity you chose. Please update your cart.`, 409);
    }
    taken.push(it);
  }
}

/** Puts the reserved units back — exactly once per order, even if called twice. */
export async function releaseStock(orderId: string) {
  const flagged = await prisma.order.updateMany({ where: { id: orderId, stockReleased: false }, data: { stockReleased: true } });
  if (flagged.count !== 1) return;
  const items = await prisma.orderItem.findMany({ where: { orderId }, select: { productId: true, quantity: true, size: true } });
  for (const i of items) if (i.productId) await putBack(i.productId, i.quantity ?? 0, i.size || undefined);
}

/** Unpaid online orders give their stock back after 30 minutes. Runs lazily whenever someone checks out or the admin opens Orders. */
export async function releaseExpiredOrders() {
  await connectDB();
  const stale = await prisma.order.findMany({ where: { status: "pending_payment", expiresAt: { lt: new Date() } }, select: { id: true } });
  for (const o of stale) {
    const cancelled = await prisma.$transaction(async (tx) => {
      const res = await tx.order.updateMany({ where: { id: o.id, status: "pending_payment" }, data: { status: "cancelled", paymentStatus: "failed" } });
      if (res.count === 1) await appendJson(tx, "Order", o.id, "timeline", { status: "cancelled", at: new Date().toISOString(), note: "Payment was not completed in time" });
      return res.count === 1;
    });
    if (cancelled) { await releaseStock(o.id); await refundWalletPart(o.id); }
  }
}

/** Gives the wallet part of an order back to the customer — exactly once per order. */
export async function refundWalletPart(orderId: string, note = "Order was not completed", known?: number) {
  if (known === 0) return; // no wallet money was used on this order
  try {
  const flaggedRes = await prisma.order.updateMany({ where: { id: orderId, walletUsed: { gt: 0 }, walletRefunded: false }, data: { walletRefunded: true } });
  if (flaggedRes.count !== 1) return;
  const flagged = await prisma.order.findUnique({ where: { id: orderId }, select: { userId: true, walletUsed: true, orderNumber: true } });
  if (!flagged) return;
  await creditWallet(flagged.userId, flagged.walletUsed, { type: "order_cancelled", note: `${note} (${flagged.orderNumber})`, order: orderId });
  } catch (e) { console.error("[wallet] could not return credit:", e); }
}

/** Puts reserved cart stock back when the wallet turned out to be short (race between two checkouts). */
async function reserveStockRollback(lines: { productId: string; quantity: number; size?: string }[]) {
  for (const l of lines) await putBack(l.productId, l.quantity, l.size);
}
/** Attaches the order id to the wallet transaction that paid for it (best effort, for the history screen). */
async function WalletTxnLink(orderId: string, userId: string, orderNumber: string) {
  try {
    const t = await prisma.walletTxn.findFirst({ where: { userId, type: "order", orderId: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (t) await prisma.walletTxn.update({ where: { id: t.id }, data: { orderId, note: `Order ${orderNumber}` } });
  } catch { /* history only */ }
}

export async function createOrderFromCart(user: CustomerUser, address: Address, method: PaymentMethod, opts: { email?: string; useWallet?: boolean } = {}) {
  await releaseExpiredOrders();
  const rules = await getRules();
  if (pincodeListed(address.pincode, rules.blockedPincodes)) throw new HttpError("Sorry, we do not deliver to this pincode yet.", 400);
  const lines = await getCartLines(user.id);
  if (!lines.length) throw new HttpError("Your cart is empty.", 400);

  // Prices always come from the database, never from the browser.
  const totals = computeTotals(lines.map((l) => ({ price: l.product.price, quantity: l.quantity })), rules);
  if (method === "cod") {
    const cod = codStatus(totals.total, address.pincode, rules);
    if (!cod.ok) throw new HttpError(cod.reason === "pincode" ? "Cash on Delivery is not available for your pincode. Please pay online." : cod.reason === "disabled" ? "Cash on Delivery is not available right now. Please pay online." : "Cash on Delivery is not available for this order value. Please pay online.", 400);
  }
  // store credit: used first; whatever is left is paid by the chosen method
  let walletUsed = 0;
  if (opts.useWallet && rules.wallet.enabled && !user.guest) {
    const u = await prisma.user.findUnique({ where: { id: user.id }, select: { walletBalance: true } });
    walletUsed = Math.min(Math.max(0, Math.floor(u?.walletBalance ?? 0)), totals.total);
  }
  const remaining = totals.total - walletUsed;
  const walletOnly = walletUsed > 0 && remaining === 0;
  if (walletOnly) method = "wallet";
  // COD with an advance: the customer pays a small amount online first (cuts fake orders); the rest is paid on delivery.
  const advance = method === "cod" && rules.cod.advance > 0 && rules.cod.advance < remaining && razorpayConfigured() ? rules.cod.advance : 0;
  const payNow = method === "razorpay" ? remaining : advance;
  if (method === "razorpay" && !razorpayConfigured()) throw new HttpError("Online payment is not set up yet. Please choose Cash on Delivery or contact us.", 503);

  await reserveStock(lines.map((l) => ({ productId: l.productId, quantity: l.quantity, name: l.product.name, size: l.size })));

  const online = method === "razorpay" || advance > 0;
  if (walletUsed > 0 && !(await debitWallet(user.id, walletUsed, { type: "order", note: "Used at checkout" }))) {
    await reserveStockRollback(lines);
    throw new HttpError("Your wallet balance changed. Please review your order and try again.", 409);
  }

  // remember at purchase time whether each product allowed returns / exchanges (the owner can change it later)
  let flags = new Map<string, { returnable: boolean; exchangeable: boolean }>();
  try {
    const rows = await prisma.product.findMany({ where: { id: { in: lines.map((l) => l.productId) } }, select: { id: true, returnable: true, exchangeable: true } });
    flags = new Map(rows.map((d) => [d.id, { returnable: d.returnable !== false, exchangeable: d.exchangeable !== false }]));
  } catch { /* defaults to allowed */ }

  const now = new Date();
  const created = await prisma.order.create({
    data: orderData({
      orderNumber: makeOrderNumber(),
      user: user.id,
      customer: { name: user.guest ? address.name : user.name, email: opts.email || user.email, phone: user.phone || address.phone }, // Google sign-ups may not have a saved number
      items: lines.map((l) => ({ product: l.productId, size: l.size, color: l.color, slug: l.product.slug, name: l.product.name, brand: l.product.brand, price: l.product.price, quantity: l.quantity, image: l.product.images?.[0], art: l.product.art, returnable: flags.get(l.productId)?.returnable ?? true, exchangeable: flags.get(l.productId)?.exchangeable ?? true })),
      ...totals,
      address,
      walletUsed, expectedBy: estimateDelivery(address.pincode, rules).to,
      payment: { method, status: walletOnly ? "paid" : "pending", paidAt: walletOnly ? now : undefined, advance: advance > 0 ? { amount: advance, status: "pending" } : undefined },
      status: online ? "pending_payment" : "placed",
      expiresAt: online ? new Date(Date.now() + PAYMENT_WINDOW_MS) : undefined,
      timeline: [{ status: online ? "pending_payment" : "placed", at: now.toISOString(), note: advance > 0 ? "Waiting for the advance payment" : online ? "Waiting for payment" : walletOnly ? "Paid with store credit" : "Cash on Delivery order placed" }],
    }),
    include: orderInclude,
  });
  let order = orderDoc(created);

  let razorpayParams: ReturnType<typeof checkoutParams> | undefined;
  if (online) {
    try {
      const rp: any = await razorpay().orders.create({ amount: payNow * 100, currency: "INR", receipt: order.orderNumber, notes: { orderId: String(order._id) } });
      order = orderDoc(await prisma.order.update({ where: { id: order._id }, data: { razorpayOrderId: rp.id }, include: orderInclude }));
      razorpayParams = checkoutParams({ razorpayOrderId: rp.id, total: payNow, orderNumber: order.orderNumber }, { name: order.customer.name, email: order.customer.email, phone: order.customer.phone });
    } catch (e) {
      await prisma.$transaction(async (tx) => {
        await tx.order.update({ where: { id: order._id }, data: { status: "cancelled", paymentStatus: "failed" } });
        await appendJson(tx, "Order", order._id, "timeline", { status: "cancelled", at: new Date().toISOString(), note: "Could not start payment" });
      });
      await releaseStock(String(order._id));
      await refundWalletPart(String(order._id), "Payment could not be started", walletUsed);
      console.error("[checkout] razorpay order failed:", e);
      throw new HttpError("We could not start the payment. Please try again in a moment.", 502);
    }
  } else {
    await prisma.cart.updateMany({ where: { userId: user.id }, data: { items: [] } });
  }
  if (walletUsed > 0) await WalletTxnLink(String(order._id), user.id, order.orderNumber);

  await prisma.user.update({ where: { id: user.id }, data: { lastAddress: address as unknown as Prisma.InputJsonValue } });
  return { order, razorpay: razorpayParams };
}

/** Marks an online order as paid. Safe to call twice (browser verify + webhook). Returns true only the first time. */
export async function markOrderPaid(orderId: string, paymentId: string) {
  const now = new Date();
  const iso = now.toISOString();
  const clearCart = async (userId: string) => { await prisma.cart.updateMany({ where: { userId }, data: { items: [] } }); };

  // Cash-on-delivery order whose small advance was just paid: the order is now placed; the balance is paid on delivery.
  const cod = await prisma.order.findUnique({ where: { id: orderId }, select: { paymentMethod: true, paymentAdvance: true, status: true, userId: true } });
  const adv = cod?.paymentAdvance as { amount?: number; status?: string } | null | undefined;
  if (cod?.paymentMethod === "cod" && adv?.amount) {
    // the status guard is what makes this once-only: pending_payment flips to placed in the same statement that marks the advance paid
    const done = await prisma.$transaction(async (tx) => {
      const r = await tx.order.updateMany({
        where: { id: orderId, status: "pending_payment" },
        data: { status: "placed", expiresAt: null, paymentAdvance: { ...adv, status: "paid", razorpayPaymentId: paymentId, paidAt: iso } },
      });
      if (r.count === 1) await appendJson(tx, "Order", orderId, "timeline", { status: "placed", at: iso, note: `Advance of ₹${adv.amount} received; the rest is paid on delivery` });
      return r.count === 1;
    });
    if (done) {
      await clearCart(cod.userId);
      await invoiceOnConfirm(orderId); return true;
    }
    return false;
  }
  const paid = await prisma.$transaction(async (tx) => {
    const r = await tx.order.updateMany({
      where: { id: orderId, status: "pending_payment", paymentStatus: { not: "paid" } },
      data: { status: "confirmed", paymentStatus: "paid", razorpayPaymentId: paymentId, paidAt: now, expiresAt: null },
    });
    if (r.count === 1) await appendJson(tx, "Order", orderId, "timeline", { status: "confirmed", at: iso, note: "Payment received" });
    return r.count === 1;
  });
  if (paid) {
    const o = await prisma.order.findUnique({ where: { id: orderId }, select: { userId: true } });
    if (o) await clearCart(o.userId); // bought → leaves the cart (and the admin's Carts view)
    await invoiceOnConfirm(orderId); return true;
  }

  // Paid after the order had already expired and its stock was released: try to take the stock again, else refund.
  const lateRow = await prisma.order.findFirst({ where: { id: orderId, status: "cancelled", paymentStatus: { in: ["failed", "pending"] } }, include: orderInclude });
  if (!lateRow) return false;
  const late = orderDoc(lateRow);
  try {
    await reserveStock(late.items.map((i: any) => ({ productId: String(i.product), quantity: i.quantity, name: i.name, size: i.size || undefined })));
    await prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id: orderId }, data: { stockReleased: false, status: "confirmed", paymentStatus: "paid", razorpayPaymentId: paymentId, paidAt: now } });
      await appendJson(tx, "Order", orderId, "timeline", { status: "confirmed", at: iso, note: "Payment received after the payment window; stock was still available" });
    });
    await clearCart(late.user);
    await invoiceOnConfirm(orderId); return true;
  } catch {
    await razorpay().payments.refund(paymentId, { amount: late.total * 100 }).catch((e: unknown) => console.error("[payment] late refund failed:", e));
    await prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id: orderId }, data: { paymentStatus: "refunded", razorpayPaymentId: paymentId } });
      await appendJson(tx, "Order", orderId, "timeline", { status: "cancelled", at: iso, note: "Paid after the window and the item was gone; refunded" });
    });
    return false;
  }
}

/** Cancels an order: refunds a paid online order, puts the stock back, records it on the timeline. */
export async function cancelOrder(orderId: string, opts: { by: "customer" | "admin"; note?: string; userId?: string }) {
  await connectDB();
  const row = await prisma.order.findFirst({ where: opts.userId ? { id: orderId, userId: opts.userId } : { id: orderId }, include: orderInclude });
  const order: any = orderDoc(row);
  if (!order) throw new HttpError("Order not found.", 404);
  if (order.status === "cancelled") throw new HttpError("This order is already cancelled.", 400);
  if (order.status === "delivered") throw new HttpError("A delivered order cannot be cancelled.", 400);
  if (opts.by === "customer" && !customerCanCancel(order.status as OrderStatus)) {
    throw new HttpError("This order has already been shipped, so it can no longer be cancelled here. Please contact us.", 400);
  }

  const patch: Prisma.OrderUpdateManyMutationInput = {};
  let payStatus: string = order.payment.status;
  if (order.payment.method === "razorpay" && order.payment.status === "paid" && order.payment.razorpayPaymentId) {
    try {
      const refund: any = await razorpay().payments.refund(order.payment.razorpayPaymentId, { amount: (order.total - (order.walletUsed ?? 0)) * 100, speed: "normal", notes: { order: order.orderNumber } });
      patch.refundId = refund.id;
      payStatus = "refunded";
    } catch (e: any) {
      console.error("[cancel] refund failed:", e);
      throw new HttpError(`The refund could not be processed (${e?.error?.description ?? "payment provider error"}). The order was not cancelled.`, 502);
    }
  } else if (order.payment.method === "cod" && order.payment.advance?.status === "paid" && order.payment.advance.razorpayPaymentId) {
    // the customer's advance is returned when the order is cancelled before it ships
    try {
      const refund: any = await razorpay().payments.refund(order.payment.advance.razorpayPaymentId, { amount: order.payment.advance.amount * 100, speed: "normal", notes: { order: order.orderNumber, kind: "advance" } });
      patch.paymentAdvance = { ...order.payment.advance, refundId: refund.id, status: "refunded" };
    } catch (e: any) {
      console.error("[cancel] advance refund failed:", e);
      throw new HttpError(`The advance refund could not be processed (${e?.error?.description ?? "payment provider error"}). The order was not cancelled.`, 502);
    }
  } else if (order.payment.status === "pending") {
    payStatus = "failed";
  }

  if (order.payment.method === "wallet" && payStatus === "paid") payStatus = "refunded";
  await prisma.$transaction(async (tx) => {
    // guarded so two simultaneous cancels cannot both go through
    const r = await tx.order.updateMany({ where: { id: orderId, status: { not: "cancelled" } }, data: { ...patch, status: "cancelled", paymentStatus: payStatus } });
    if (r.count !== 1) throw new HttpError("This order is already cancelled.", 400);
    await appendJson(tx, "Order", orderId, "timeline", { status: "cancelled", at: new Date().toISOString(), note: opts.note ?? (opts.by === "customer" ? "Cancelled by customer" : "Cancelled by store") });
  });
  await releaseStock(orderId);
  await refundWalletPart(orderId, "Order cancelled", order.walletUsed ?? 0);
  await voidInvoiceForOrder(orderId);
  return orderDoc(await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude }));
}

const plain = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/**
 * Saves an order document (the old-shape object from orderDoc) that a route or helper mutated in memory — the Prisma stand-in for `order.save()`.
 * `before` is a snapshot taken before the changes (`structuredClone(order)`); only the timeline entries added since are appended (atomically),
 * so a concurrent timeline write is never overwritten. Covers status, deliveredAt, payment, tracking, address, trackingEvents and timeline.
 */
export async function saveOrderDoc(before: any, order: any) {
  const p = order.payment ?? {};
  const t = order.tracking ?? {};
  const added = (order.timeline ?? []).slice((before.timeline ?? []).length);
  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: String(order._id) },
      data: {
        status: order.status,
        deliveredAt: order.deliveredAt ? new Date(order.deliveredAt) : null,
        address: order.address ? plain(order.address) : Prisma.DbNull,
        paymentMethod: p.method, paymentStatus: p.status ?? "pending",
        razorpayOrderId: p.razorpayOrderId ?? null, razorpayPaymentId: p.razorpayPaymentId ?? null, paidAt: p.paidAt ? new Date(p.paidAt) : null, refundId: p.refundId ?? null,
        paymentAdvance: p.advance ? plain(p.advance) : Prisma.DbNull,
        trackingCarrier: t.carrier ?? null, trackingNumber: t.number ?? null, trackingUrl: t.url ?? null, trackingLabelUrl: t.labelUrl ?? null, shiprocketOrderId: t.shiprocketOrderId ?? null, shipmentId: t.shipmentId ?? null,
        trackingEvents: plain(order.trackingEvents ?? []),
      },
    });
    for (const e of added) await appendJson(tx, "Order", String(order._id), "timeline", plain(e));
  });
}

/** Loads one order in the old document shape (null when missing). */
export async function loadOrderDoc(id: string): Promise<any> {
  return orderDoc(await prisma.order.findUnique({ where: { id }, include: orderInclude }));
}
