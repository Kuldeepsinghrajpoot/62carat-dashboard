import { connectDB } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { adminOrderUpdateSchema } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { cancelOrder, loadOrderDoc, saveOrderDoc } from "@/lib/orders";
import { canTransition } from "@/lib/order-flow";
import { notifyOrder } from "@/lib/order-notify";
import { toOrder } from "@/lib/repo-shop";
import { logActivity } from "@/lib/activity";

export const PATCH = adminRoute(async (req, { params }, session) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Order not found.", 404);
  const v = adminOrderUpdateSchema.parse(await readJson(req));
  await connectDB();

  if (v.status === "cancelled") {
    const cancelled = await cancelOrder(id, { by: "admin", note: v.note });
    notifyOrder("cancelled", cancelled);
    await logActivity(session, { action: "order.cancel", kind: "order", entityId: id, label: cancelled.orderNumber, summary: `Cancelled order${v.note ? `: ${v.note}` : ""}` });
    return ok({ order: toOrder(cancelled) });
  }

  const order = await loadOrderDoc(id);
  if (!order) throw new HttpError("Order not found.", 404);
  const before = structuredClone(order);
  const was = order.status as string;
  if (!canTransition(order.status, v.status)) throw new HttpError(`An order that is "${order.status.replace("_", " ")}" cannot be changed to "${v.status}".`, 400);

  if (v.status === "shipped") {
    if (!v.trackingNumber) throw new HttpError("Enter the tracking number before marking the order as shipped.", 400);
    order.tracking = { ...(order.tracking ?? {}), carrier: v.carrier ?? "", number: v.trackingNumber, url: v.trackingUrl || undefined };
  }
  if (v.status === "delivered" && order.payment.method === "cod") {
    order.payment.status = "paid"; // cash collected on delivery
    order.payment.paidAt = new Date();
  }
  if (v.status === "delivered") order.deliveredAt = new Date(); // starts the return / exchange window
  order.status = v.status;
  order.timeline.push({ status: v.status, at: new Date(), note: v.note });
  await saveOrderDoc(before, order);
  await logActivity(session, { action: "order.status", kind: "order", entityId: id, label: order.orderNumber, summary: `Order marked ${v.status}`, changes: [{ field: "Status", from: was.replace("_", " "), to: v.status }, ...(v.status === "shipped" ? [{ field: "Tracking", from: "—", to: `${v.carrier ?? ""} ${v.trackingNumber ?? ""}`.trim() }] : [])] });

  if (v.status === "shipped" || v.status === "delivered") notifyOrder(v.status, order);
  return ok({ order: toOrder(order) });
});