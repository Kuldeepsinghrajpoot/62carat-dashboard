import { connectDB } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { loadOrderDoc, saveOrderDoc } from "@/lib/orders";
import { HttpError, adminRoute, ok } from "@/lib/api-helpers";
import { getRules } from "@/lib/settings";
import { shipOrder } from "@/lib/shiprocket";
import { notifyOrder } from "@/lib/order-notify";
import { toOrder } from "@/lib/repo-shop";
import { logActivity } from "@/lib/activity";

/** One click: create the shipment in Shiprocket, assign a courier + AWB, schedule pickup, save the label and tracking, mark the order shipped. */
export const POST = adminRoute(async (_req, { params }, session) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Order not found.", 404);
  await connectDB();
  const order = await loadOrderDoc(id);
  if (!order) throw new HttpError("Order not found.", 404);
  const before = structuredClone(order);
  if (!["placed", "confirmed"].includes(order.status)) throw new HttpError(`A "${order.status.replace("_", " ")}" order cannot be shipped.`, 400);
  if (order.tracking?.shiprocketOrderId) throw new HttpError("This order already has a Shiprocket shipment.", 409);

  const rules = await getRules();
  const r = await shipOrder({
    orderNumber: order.orderNumber, createdAt: order.createdAt,
    customer: { name: order.customer.name, email: order.customer.email, phone: order.customer.phone },
    address: order.address,
    items: order.items.map((i: any) => ({ name: i.name, slug: i.slug, size: i.size, quantity: i.quantity, price: i.price })),
    total: order.total, subtotal: order.subtotal, shipping: order.shipping,
    paymentMethod: order.payment.method, advancePaid: order.payment.advance?.status === "paid" ? order.payment.advance.amount : 0,
  }, rules.shipment);

  order.tracking = { carrier: r.courier, number: r.awb, url: `https://shiprocket.co/tracking/${encodeURIComponent(r.awb)}`, labelUrl: r.labelUrl, shiprocketOrderId: r.orderId, shipmentId: r.shipmentId };
  if (order.status === "placed") order.timeline.push({ status: "confirmed", at: new Date(), note: "Confirmed" });
  order.status = "shipped";
  order.timeline.push({ status: "shipped", at: new Date(), note: `Shipped with ${r.courier || "courier"} (AWB ${r.awb})` });
  await saveOrderDoc(before, order);
  notifyOrder("shipped", order);
  await logActivity(session, { action: "order.ship", kind: "order", entityId: id, label: order.orderNumber, summary: `Shipped with ${r.courier || "courier"} (AWB ${r.awb})` });
  return ok({ order: toOrder(order), warnings: r.warnings });
});