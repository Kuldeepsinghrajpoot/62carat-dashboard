import { connectDB, prisma } from "@/lib/db";
import { appendJson, returnDoc } from "@/lib/db-map";
import { loadOrderDoc, saveOrderDoc } from "@/lib/orders";
import { fail, ok, publicRoute, readJson } from "@/lib/api-helpers";
import { parseCourierDate } from "@/lib/shiprocket";
import { applyTrackingEvents } from "@/lib/tracking-sync";
import { notifyOrder } from "@/lib/order-notify";


/**
 * Shiprocket → Settings → API → Webhooks: URL = https://YOUR-DASHBOARD/api/shiprocket/webhook, and a token of your choice
 * (the same value as SHIPROCKET_WEBHOOK_TOKEN). Every courier scan then updates the order and the customer's tracking page.
 */
export const POST = publicRoute(async (req) => {
  const token = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!token) return fail("Webhook is not configured.", 503);
  if (req.headers.get("x-api-key") !== token) return fail("Unauthorized", 401);
  const b: any = await readJson(req);
  const awb = String(b.awb ?? "").trim();
  const statusText = String(b.current_status ?? b.shipment_status ?? "").trim();
  if (!awb || !statusText) return ok({ ok: true, ignored: true });

  await connectDB();
  const at = parseCourierDate(b.current_timestamp);
  const events = [{ status: statusText, at, location: b.scans?.[0]?.location || undefined, note: b.scans?.[0]?.activity || undefined }];

  const found = await prisma.order.findFirst({ where: { trackingNumber: awb }, select: { id: true } });
  const order = found ? await loadOrderDoc(found.id) : null;
  if (order) {
    const before = structuredClone(order);
    const send = applyTrackingEvents(order, events, statusText);
    await saveOrderDoc(before, order);
    if (send) notifyOrder(send, order);
    return ok({ ok: true, order: order.orderNumber });
  }

  // a reverse pickup (customer → you): note it on the return request, and mark it received when the courier delivers it to the warehouse
  const retRow = await prisma.returnRequest.findFirst({ where: { pickupAwb: awb } });
  if (retRow) {
    const ret = returnDoc(retRow);
    const when = at.toISOString();
    const entries: any[] = [{ status: ret.status, at: when, note: `Courier: ${statusText}`, by: "Shiprocket" }];
    let status: string = ret.status;
    if (/\bDELIVERED\b/i.test(statusText) && ["approved", "pickup_scheduled"].includes(ret.status)) { status = "received"; entries.push({ status: "received", at: when, note: "Item reached the warehouse (courier update)", by: "Shiprocket" }); }
    // timeline entries are appended atomically so simultaneous courier scans never overwrite each other
    await prisma.$transaction(async (tx) => {
      if (status !== ret.status) await tx.returnRequest.update({ where: { id: retRow.id }, data: { status } });
      for (const e of entries) await appendJson(tx, "ReturnRequest", retRow.id, "timeline", e);
    });
  }
  return ok({ ok: true });
});
