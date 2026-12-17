// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const p: any = {
    product: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    productSize: { updateMany: vi.fn() },
    order: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    orderItem: { findMany: vi.fn() },
    cart: { updateMany: vi.fn() },
    user: { findUnique: vi.fn(), update: vi.fn() },
    walletTxn: { findFirst: vi.fn(), update: vi.fn() },
    $executeRawUnsafe: vi.fn(),
    $transaction: vi.fn(),
  };
  return p;
});
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: db }));
const box = vi.hoisted(() => ({ rules: null as any }));
vi.mock("@/lib/settings", () => ({ getRules: async () => box.rules }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/user-auth", () => ({ getUserSession: vi.fn() }));
vi.mock("@/lib/repo-shop", () => ({ getCartLines: vi.fn() }));
vi.mock("@/lib/invoice-store", () => ({ invoiceOnConfirm: vi.fn(), voidInvoiceForOrder: vi.fn() }));
const wl = vi.hoisted(() => ({ credit: vi.fn(async () => 0), debit: vi.fn(async () => true) }));
vi.mock("@/lib/wallet", () => ({ creditWallet: wl.credit, debitWallet: wl.debit }));
const rp = vi.hoisted(() => ({ ordersCreate: vi.fn(), refund: vi.fn(), configured: true }));
vi.mock("@/lib/razorpay", async (orig) => ({
  ...(await orig<typeof import("@/lib/razorpay")>()),
  razorpayConfigured: () => rp.configured,
  razorpay: () => ({ orders: { create: rp.ordersCreate }, payments: { refund: rp.refund } }),
}));

import { Prisma } from "@/generated/prisma/client";
import { getCartLines } from "@/lib/repo-shop";
import { cancelOrder, createOrderFromCart, markOrderPaid, releaseStock, reserveStock } from "@/lib/orders";
import { COD_MAX } from "@/lib/pricing";
import { mergeRules } from "@/lib/rules";

const Product = db.product, Size = db.productSize, Order = db.order, Cart = db.cart, User = db.user;
const user = { id: "64b7f0c2a1b2c3d4e5f60aaa", name: "Ravi Kumar", email: "ravi@x.com", phone: "9876543210" };
const address = { name: "Ravi Kumar", phone: "9876543210", line1: "12 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001" };

const line = (id: string, price: number, quantity: number, type: "jewellery" = "jewellery") => ({
  productId: id, quantity, addedAt: "", product: { id, slug: id, name: `Item ${id}`, brand: "", price, type, art: { kind: "gem", tone: "silver", hue: 200 }, images: undefined, available: 9 },
});

/** An order row as the database returns it (flat payment columns, items included). */
const ordRow = (over: Record<string, any> = {}) => ({
  id: "64b7f0c2a1b2c3d4e5f60ooo", orderNumber: "LC-250101-ABC123", total: 32999, userId: user.id, items: [{ position: 0, productId: "p1", quantity: 1, name: "Item p1" }], status: "confirmed",
  paymentMethod: "razorpay", paymentStatus: "paid", razorpayPaymentId: "pay_1", timeline: [] as any[], trackingEvents: [] as any[], walletUsed: 0, stockReleased: false, ...over,
});
/** Makes both lookups (findFirst for cancel, findUnique for the re-read) return this row. */
const found = (row: any) => { Order.findFirst.mockResolvedValue(row); Order.findUnique.mockResolvedValue(row); };
/** The data passed to prisma.order.create, and the number of units asked from product.updateMany / productSize.updateMany. */
const created = () => Order.create.mock.calls[0][0].data;
const stockTaken = (id: string, qty: number) => Product.updateMany.mock.calls.some((c: any[]) => c[0].where.id === id && c[0].where.quantity?.gte === qty && c[0].data.quantity?.decrement === qty);
const stockReturned = (id: string, qty: number) => Product.updateMany.mock.calls.some((c: any[]) => c[0].where.id === id && c[0].data.quantity?.increment === qty);
const noDbNull = (v: any) => (v === Prisma.DbNull ? null : v);

beforeEach(() => {
  wl.credit.mockClear(); wl.debit.mockClear(); wl.debit.mockResolvedValue(true);
  User.findUnique.mockResolvedValue({ walletBalance: 0 });
  User.update.mockResolvedValue({});
  box.rules = mergeRules(null);
  rp.configured = true;
  Product.findUnique.mockResolvedValue({ quantity: 5 });
  Product.findMany.mockResolvedValue([]);
  Product.updateMany.mockResolvedValue({ count: 1 });
  Size.updateMany.mockResolvedValue({ count: 1 });
  Order.create.mockImplementation(async ({ data }: any) => {
    const { items, userId, ...rest } = data;
    return { id: "64b7f0c2a1b2c3d4e5f60ooo", userId, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, noDbNull(v)])), items: items.create };
  });
  Order.update.mockImplementation(async ({ data }: any) => ({ ...(await Order.create.mock.results.at(-1)?.value), ...data }));
  Order.updateMany.mockResolvedValue({ count: 1 });
  Order.findMany.mockResolvedValue([]);
  Order.findUnique.mockResolvedValue(null);
  Order.findFirst.mockResolvedValue(null);
  db.orderItem.findMany.mockResolvedValue([]);
  Cart.updateMany.mockResolvedValue({ count: 1 });
  db.walletTxn.findFirst.mockResolvedValue(null);
  db.$executeRawUnsafe.mockResolvedValue(1);
  db.$transaction.mockImplementation(async (arg: any) => (typeof arg === "function" ? arg(db) : Promise.all(arg)));
  rp.ordersCreate.mockResolvedValue({ id: "order_RZP1" });
  rp.refund.mockResolvedValue({ id: "rfnd_1" });
});

describe("reserveStock / releaseStock", () => {
  it("takes the units out of stock with a guarded atomic update", async () => {
    await reserveStock([{ productId: "p1", quantity: 2, name: "A" }]);
    expect(Product.updateMany).toHaveBeenCalledWith({ where: { id: "p1", quantity: { gte: 2 } }, data: { quantity: { decrement: 2 } } });
  });

  it("puts everything back and refuses the order if one item is short (nobody can oversell)", async () => {
    Product.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await expect(reserveStock([{ productId: "p1", quantity: 1, name: "A" }, { productId: "p2", quantity: 1, name: "B" }])).rejects.toMatchObject({ status: 409, message: expect.stringContaining("B") });
    expect(Product.updateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { quantity: { increment: 1 } } }); // first item returned
  });

  it("releases stock only once per order, even if called twice", async () => {
    Order.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    db.orderItem.findMany.mockResolvedValue([{ productId: "p1", quantity: 2, size: null }]);
    await releaseStock("o1");
    await releaseStock("o1");
    expect(Order.updateMany).toHaveBeenCalledWith({ where: { id: "o1", stockReleased: false }, data: { stockReleased: true } });
    const returns = Product.updateMany.mock.calls.filter((c: any[]) => c[0].data.quantity?.increment === 2);
    expect(returns).toHaveLength(1);
  });
});

describe("createOrderFromCart", () => {
  it("Cash on Delivery: price comes from the database, stock is reserved, order is 'placed', cart is emptied", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 32999, 1), line("p2", 599, 2)] as any);
    const { order, razorpay } = await createOrderFromCart(user, address, "cod");

    expect(razorpay).toBeUndefined();
    const saved = created();
    expect(saved).toMatchObject({ subtotal: 34197, shipping: 0, total: 34197, status: "placed", paymentMethod: "cod", paymentStatus: "pending" });
    expect(saved.items.create).toHaveLength(2);
    expect(saved.items.create[0]).toMatchObject({ productId: "p1", name: "Item p1", price: 32999, quantity: 1 });
    expect(stockTaken("p2", 2)).toBe(true);
    expect(Cart.updateMany).toHaveBeenCalledWith({ where: { userId: user.id }, data: { items: [] } });
    expect(order.orderNumber).toMatch(/^OD-\d{6}-[0-9A-F]{6}$/);
  });

  it("COD with an advance: only the advance is collected online; the order waits for it", async () => {
    box.rules = mergeRules({ cod: { advance: 150 } } as any);
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 2)] as any);
    const { order, razorpay } = await createOrderFromCart(user, address, "cod");
    expect(rp.ordersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 15000 })); // ₹150 in paise, not the full total
    expect(created()).toMatchObject({ status: "pending_payment", total: 3000, paymentMethod: "cod", paymentStatus: "pending", paymentAdvance: { amount: 150, status: "pending" } });
    expect(razorpay).toMatchObject({ orderId: "order_RZP1", amount: 15000 });
    expect(order.orderNumber).toBeTruthy();
  });

  it("COD advance is skipped when online payments are not configured", async () => {
    box.rules = mergeRules({ cod: { advance: 150 } } as any);
    rp.configured = false;
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
    const { razorpay } = await createOrderFromCart(user, address, "cod");
    expect(razorpay).toBeUndefined();
    expect(created().status).toBe("placed");
  });

  it("COD is refused for blocked pincodes (prefix match), and so is delivery to fully blocked pincodes", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
    box.rules = mergeRules({ cod: { blockedPincodes: ["4110"] } } as any);
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 400 });
    await expect(createOrderFromCart(user, address, "razorpay")).resolves.toBeTruthy(); // online is still fine
    box.rules = mergeRules({ blockedPincodes: ["411001"] } as any);
    await expect(createOrderFromCart(user, address, "razorpay")).rejects.toMatchObject({ status: 400 });
  });

  it("COD can be switched off completely", async () => {
    box.rules = mergeRules({ cod: { enabled: false } } as any);
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 400 });
  });

  it("the advance of a cancelled COD order is refunded", async () => {
    found(ordRow({ status: "placed", paymentMethod: "cod", paymentStatus: "pending", razorpayPaymentId: null, paymentAdvance: { amount: 150, status: "paid", razorpayPaymentId: "pay_adv" } }));
    await cancelOrder("64b7f0c2a1b2c3d4e5f60ooo", { by: "customer", userId: user.id } as any);
    expect(rp.refund).toHaveBeenCalledWith("pay_adv", expect.objectContaining({ amount: 15000 }));
    const cancelWrite = Order.updateMany.mock.calls.find((c: any[]) => c[0].data.status === "cancelled")![0];
    expect(cancelWrite.data.paymentAdvance).toMatchObject({ status: "refunded", refundId: "rfnd_1" });
  });

  describe("store wallet at checkout", () => {
    const withBalance = (n: number) => User.findUnique.mockResolvedValue({ walletBalance: n });
    it("a partly-paying wallet reduces what Razorpay collects", async () => {
      withBalance(500);
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 2)] as any); // ₹3,000
      const { razorpay } = await createOrderFromCart(user, address, "razorpay", { useWallet: true });
      expect(wl.debit).toHaveBeenCalledWith(user.id, 500, expect.objectContaining({ type: "order" }));
      expect(rp.ordersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 250000 })); // ₹2,500 in paise
      expect(created()).toMatchObject({ total: 3000, walletUsed: 500, status: "pending_payment", paymentMethod: "razorpay" });
      expect(razorpay).toMatchObject({ amount: 250000 });
    });
    it("a wallet that covers everything places the order straight away as paid", async () => {
      withBalance(5000);
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
      const { razorpay } = await createOrderFromCart(user, address, "razorpay", { useWallet: true });
      expect(razorpay).toBeUndefined();
      expect(rp.ordersCreate).not.toHaveBeenCalled();
      expect(wl.debit).toHaveBeenCalledWith(user.id, 1500, expect.anything());
      expect(created()).toMatchObject({ status: "placed", walletUsed: 1500, paymentMethod: "wallet", paymentStatus: "paid" });
    });
    it("COD with wallet: the advance is worked out on what is left", async () => {
      box.rules = mergeRules({ cod: { advance: 100 } } as any);
      withBalance(1000);
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 2)] as any);
      await createOrderFromCart(user, address, "cod", { useWallet: true });
      expect(rp.ordersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 10000 }));
      expect(created()).toMatchObject({ walletUsed: 1000, paymentMethod: "cod", paymentAdvance: { amount: 100 } });
    });
    it("is not used unless the customer asks, and never for guests or when switched off", async () => {
      withBalance(900);
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
      await createOrderFromCart(user, address, "cod");
      expect(wl.debit).not.toHaveBeenCalled();
      await createOrderFromCart({ ...user, guest: true } as any, address, "cod", { useWallet: true });
      expect(wl.debit).not.toHaveBeenCalled();
      box.rules = mergeRules({ wallet: { enabled: false } } as any);
      await createOrderFromCart(user, address, "cod", { useWallet: true });
      expect(wl.debit).not.toHaveBeenCalled();
    });
    it("if the balance changed meanwhile, the order is refused and the stock goes back", async () => {
      withBalance(500); wl.debit.mockResolvedValue(false);
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
      await expect(createOrderFromCart(user, address, "razorpay", { useWallet: true })).rejects.toMatchObject({ status: 409 });
      expect(Order.create).not.toHaveBeenCalled();
      expect(stockReturned("p1", 1)).toBe(true); // reserved stock released
    });
    it("remembers when the customer was promised the order (delivery date)", async () => {
      vi.mocked(getCartLines).mockResolvedValue([line("p1", 1500, 1)] as any);
      await createOrderFromCart(user, address, "cod");
      const by = created().expectedBy as Date;
      expect(by).toBeInstanceOf(Date);
      expect(by.getTime()).toBeGreaterThan(Date.now());
    });
    it("cancelling returns the wallet part to the wallet, and refunds only the online part to Razorpay", async () => {
      found(ordRow({ status: "placed", total: 3000, walletUsed: 500 }));
      await cancelOrder("64b7f0c2a1b2c3d4e5f60ooo", { by: "customer", userId: user.id } as any);
      expect(rp.refund).toHaveBeenCalledWith("pay_1", expect.objectContaining({ amount: 250000 }));
      expect(Order.updateMany).toHaveBeenCalledWith({ where: { id: "64b7f0c2a1b2c3d4e5f60ooo", walletUsed: { gt: 0 }, walletRefunded: false }, data: { walletRefunded: true } });
      expect(wl.credit).toHaveBeenCalledWith(user.id, 500, expect.objectContaining({ type: "order_cancelled" }));
    });
  });

  it("clothing: stock is taken from the exact size and the size is kept on the order", async () => {
    vi.mocked(getCartLines).mockResolvedValue([{ ...line("p1", 1500, 2), size: "M", color: "Maroon" }] as any);
    await createOrderFromCart(user, address, "cod");
    expect(Size.updateMany).toHaveBeenCalledWith({ where: { productId: "p1", label: "M", qty: { gte: 2 } }, data: { qty: { decrement: 2 } } });
    expect(Product.updateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { quantity: { decrement: 2 } } }); // product total moves with it
    expect(created().items.create[0]).toMatchObject({ size: "M", color: "Maroon", quantity: 2 });
  });

  it("clothing: a sold-out size stops the order and puts earlier items back", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p2", 599, 1), { ...line("p1", 1500, 3), size: "S" }] as any);
    Size.updateMany.mockResolvedValue({ count: 0 });
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 409 });
    expect(stockReturned("p2", 1)).toBe(true);
    expect(Order.create).not.toHaveBeenCalled();
  });

  it("remembers the delivery address for next time", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1000, 1)] as any);
    await createOrderFromCart(user, address, "cod");
    expect(User.update).toHaveBeenCalledWith({ where: { id: user.id }, data: { lastAddress: address } });
  });

  it("Razorpay: creates a Razorpay order for the exact amount in paise and waits for payment", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 32999, 1)] as any);
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    const { order, razorpay } = await createOrderFromCart(user, address, "razorpay");

    expect(rp.ordersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 3299900, currency: "INR", receipt: order.orderNumber }));
    const saved = created();
    expect(saved.status).toBe("pending_payment");
    expect(saved.expiresAt.getTime()).toBeGreaterThan(Date.now() + 25 * 60_000);
    expect(Order.update).toHaveBeenCalledWith(expect.objectContaining({ data: { razorpayOrderId: "order_RZP1" } }));
    expect(order.payment.razorpayOrderId).toBe("order_RZP1");
    expect(razorpay).toMatchObject({ orderId: "order_RZP1", amount: 3299900, currency: "INR" });
    expect(Cart.updateMany).not.toHaveBeenCalled(); // cart stays until the payment succeeds
    vi.unstubAllEnvs();
  });

  it("rejects an empty cart", async () => {
    vi.mocked(getCartLines).mockResolvedValue([]);
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 400 });
    expect(Order.create).not.toHaveBeenCalled();
  });

  it("rejects Cash on Delivery above the limit", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", COD_MAX + 1, 1)] as any);
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 400, message: expect.stringContaining("Cash on Delivery") });
    expect(Product.updateMany).not.toHaveBeenCalled();
  });

  it("explains clearly when online payment is not set up (and reserves nothing)", async () => {
    rp.configured = false;
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1000, 1)] as any);
    await expect(createOrderFromCart(user, address, "razorpay")).rejects.toMatchObject({ status: 503 });
    expect(Product.updateMany).not.toHaveBeenCalled();
  });

  it("if Razorpay is down: cancels the order and gives the stock back", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1000, 1)] as any);
    rp.ordersCreate.mockRejectedValue(new Error("network"));
    db.orderItem.findMany.mockResolvedValue([{ productId: "p1", quantity: 1, size: null }]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(createOrderFromCart(user, address, "razorpay")).rejects.toMatchObject({ status: 502 });
    expect(Order.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "cancelled", paymentStatus: "failed" } }));
    expect(stockReturned("p1", 1)).toBe(true);
  });

  it("does not create an order when an item sold out meanwhile", async () => {
    vi.mocked(getCartLines).mockResolvedValue([line("p1", 1000, 1)] as any);
    Product.updateMany.mockResolvedValue({ count: 0 });
    await expect(createOrderFromCart(user, address, "cod")).rejects.toMatchObject({ status: 409 });
    expect(Order.create).not.toHaveBeenCalled();
  });
});

describe("markOrderPaid", () => {
  const pendingRow = () => ({ paymentMethod: "razorpay", paymentAdvance: null, status: "pending_payment", userId: user.id });

  it("confirms the order, saves the payment id and removes the purchase from the customer's cart", async () => {
    Order.findUnique.mockResolvedValue(pendingRow());
    expect(await markOrderPaid("o1", "pay_1")).toBe(true);
    const { where, data } = Order.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: "o1", status: "pending_payment" });
    expect(data).toMatchObject({ status: "confirmed", paymentStatus: "paid", razorpayPaymentId: "pay_1" });
    expect(Cart.updateMany).toHaveBeenCalledWith({ where: { userId: user.id }, data: { items: [] } });
  });

  it("is idempotent: the webhook arriving after the browser confirmation changes nothing", async () => {
    Order.findUnique.mockResolvedValue(pendingRow());
    Order.updateMany.mockResolvedValue({ count: 0 });
    Order.findFirst.mockResolvedValue(null);
    expect(await markOrderPaid("o1", "pay_1")).toBe(false);
    expect(Cart.updateMany).not.toHaveBeenCalled();
  });

  it("a payment that arrives after the window re-reserves the stock when it is still there", async () => {
    Order.findUnique.mockResolvedValue(pendingRow());
    Order.updateMany.mockResolvedValue({ count: 0 });
    Order.findFirst.mockResolvedValue(ordRow({ status: "cancelled", paymentStatus: "failed", razorpayPaymentId: null, stockReleased: true }));
    expect(await markOrderPaid("o1", "pay_LATE")).toBe(true);
    expect(stockTaken("p1", 1)).toBe(true);
    expect(Order.update).toHaveBeenCalledWith({ where: { id: "o1" }, data: expect.objectContaining({ status: "confirmed", stockReleased: false, paymentStatus: "paid", razorpayPaymentId: "pay_LATE" }) });
    expect(rp.refund).not.toHaveBeenCalled();
  });

  it("…and refunds automatically when the item is gone", async () => {
    Order.findUnique.mockResolvedValue(pendingRow());
    Order.updateMany.mockResolvedValue({ count: 0 });
    Order.findFirst.mockResolvedValue(ordRow({ status: "cancelled", paymentStatus: "failed", razorpayPaymentId: null, total: 1000 }));
    Product.updateMany.mockResolvedValue({ count: 0 }); // sold out meanwhile
    expect(await markOrderPaid("o1", "pay_LATE")).toBe(false);
    expect(rp.refund).toHaveBeenCalledWith("pay_LATE", { amount: 100000 });
    expect(Order.update).toHaveBeenCalledWith({ where: { id: "o1" }, data: expect.objectContaining({ paymentStatus: "refunded" }) });
  });
});

describe("cancelOrder", () => {
  beforeEach(() => {
    db.orderItem.findMany.mockResolvedValue([{ productId: "p1", quantity: 1, size: null }]);
  });
  const cancelWrite = () => Order.updateMany.mock.calls.find((c: any[]) => c[0].data.status === "cancelled")?.[0];

  it("refunds a paid online order in full, cancels it and restocks", async () => {
    found(ordRow({ total: 32999 }));
    await cancelOrder("o1", { by: "customer", userId: user.id });
    expect(rp.refund).toHaveBeenCalledWith("pay_1", expect.objectContaining({ amount: 3299900 }));
    expect(cancelWrite().where).toMatchObject({ id: "o1" });
    expect(cancelWrite().data).toMatchObject({ status: "cancelled", paymentStatus: "refunded", refundId: "rfnd_1" });
    expect(stockReturned("p1", 1)).toBe(true);
  });

  it("does NOT cancel when the refund fails (so the customer is never left unrefunded)", async () => {
    found(ordRow());
    rp.refund.mockRejectedValue({ error: { description: "Insufficient balance" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(cancelOrder("o1", { by: "admin" })).rejects.toMatchObject({ status: 502, message: expect.stringContaining("Insufficient balance") });
    expect(cancelWrite()).toBeUndefined();
    expect(Product.updateMany).not.toHaveBeenCalled();
  });

  it("cancels a Cash on Delivery order without any refund", async () => {
    found(ordRow({ status: "placed", paymentMethod: "cod", paymentStatus: "pending", razorpayPaymentId: null }));
    await cancelOrder("o1", { by: "customer", userId: user.id });
    expect(rp.refund).not.toHaveBeenCalled();
    expect(cancelWrite().data.status).toBe("cancelled");
  });

  it("customers cannot cancel after shipping; the admin can", async () => {
    found(ordRow({ status: "shipped" }));
    await expect(cancelOrder("o1", { by: "customer", userId: user.id })).rejects.toMatchObject({ status: 400, message: expect.stringContaining("shipped") });
    await expect(cancelOrder("o1", { by: "admin" })).resolves.toBeDefined();
  });

  it("refuses delivered and already-cancelled orders", async () => {
    found(ordRow({ status: "delivered" }));
    await expect(cancelOrder("o1", { by: "admin" })).rejects.toMatchObject({ status: 400 });
    found(ordRow({ status: "cancelled" }));
    await expect(cancelOrder("o1", { by: "admin" })).rejects.toMatchObject({ status: 400 });
  });

  it("a customer can only cancel their own order (lookup is scoped to the user)", async () => {
    Order.findFirst.mockResolvedValue(null);
    await expect(cancelOrder("o1", { by: "customer", userId: "someone-else" })).rejects.toMatchObject({ status: 404 });
    expect(Order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "o1", userId: "someone-else" } }));
  });
});
