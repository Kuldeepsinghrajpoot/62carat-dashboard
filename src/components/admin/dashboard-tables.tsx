import Link from "next/link";
import { Avatar, PhoneText, PersonCell, HeadLabel, TitleIcon } from "@/components/ui/contact";
import type { Order, Product } from "@/lib/types";
import { formatPrice, timeAgo } from "@/lib/utils";
import { OrderStatusBadge, PaymentBadge } from "@/components/shared/order-ui";
import { StockBadge } from "@/components/ui/badge";

export type RecentCustomer = { id: string; name: string; email: string; phone: string; createdAt: string };

/* Same pattern as the full admin pages: a table from md up, stacked cards on phones. */
const wrap = "hidden overflow-x-auto rounded-sm border border-line bg-card shadow-card md:block";
const head = "bg-surface text-left text-xs font-semibold text-body";
const th = "px-4 py-3";
const cardCls = "rounded-sm border border-line bg-card p-4 shadow-card";
const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function Section({ title, href, linkLabel = "View all", children }: { title: string; href: string; linkLabel?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold"><TitleIcon title={title} />{title}</h2>
        <Link href={href} className="text-sm font-medium text-primary hover:underline">{linkLabel}</Link>
      </div>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="rounded-sm border border-dashed border-line bg-card px-4 py-8 text-center text-sm">{text}</p>;

export function RecentOrdersTable({ orders }: { orders: Order[] }) {
  return (
    <Section title="Recent orders" href="/admin/orders">
      {orders.length === 0 ? <Empty text="No orders yet. They appear here as soon as customers buy." /> : (
        <>
          <div className={wrap}>
            <table className="w-full min-w-[560px] text-sm">
              <thead className={head}><tr><th className={th}><HeadLabel>Order</HeadLabel></th><th className={th}><HeadLabel>Customer</HeadLabel></th><th className={th}><HeadLabel>Total</HeadLabel></th><th className={th}><HeadLabel>Payment</HeadLabel></th><th className={th}><HeadLabel>Status</HeadLabel></th><th className={th}><HeadLabel>Placed</HeadLabel></th></tr></thead>
              <tbody className="divide-y divide-line">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3 font-semibold text-ink"><Link href="/admin/orders" className="hover:underline">{o.orderNumber}</Link></td>
                    <td className="px-4 py-3"><div className="flex items-center gap-3"><Avatar name={o.customer.name} /><div className="min-w-0"><p className="font-medium text-ink">{o.customer.name}</p><PhoneText value={o.customer.phone} className="text-xs" /></div></div></td>
                    <td className="px-4 py-3 font-semibold text-ink">{formatPrice(o.total)}</td>
                    <td className="px-4 py-3"><PaymentBadge order={o} /></td>
                    <td className="px-4 py-3"><OrderStatusBadge status={o.status} /></td>
                    <td className="whitespace-nowrap px-4 py-3">{timeAgo(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 md:hidden">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href="/admin/orders" className={`block ${cardCls}`}>
                  <div className="flex items-start justify-between gap-3"><p className="font-semibold text-ink">{o.orderNumber}</p><OrderStatusBadge status={o.status} /></div>
                  <div className="mt-2 flex items-center gap-2"><Avatar name={o.customer.name} className="h-8 w-8" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-ink">{o.customer.name}</p><PhoneText value={o.customer.phone} className="text-xs" /></div><p className="text-sm font-bold text-ink">{formatPrice(o.total)}</p></div>
                  <p className="mt-1 line-clamp-1 text-xs">{o.items.map((i) => i.name).join(", ")}</p>
                  <p className="mt-2 text-xs">{timeAgo(o.createdAt)}</p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

export function RecentCustomersTable({ customers }: { customers: RecentCustomer[] }) {
  return (
    <Section title="New customers" href="/admin/customers">
      {customers.length === 0 ? <Empty text="Customers appear here after they create an account." /> : (
        <>
          <div className={wrap}>
            <table className="w-full min-w-[420px] text-sm">
              <thead className={head}><tr><th className={th}><HeadLabel>Customer</HeadLabel></th><th className={th}><HeadLabel>Phone</HeadLabel></th><th className={th}><HeadLabel>Joined</HeadLabel></th></tr></thead>
              <tbody className="divide-y divide-line">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3"><PersonCell name={c.name} email={c.email} /></td>
                    <td className="px-4 py-3"><PhoneText value={c.phone} empty="—" /></td>
                    <td className="whitespace-nowrap px-4 py-3">{date(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 md:hidden">
            {customers.map((c) => (
              <li key={c.id} className={cardCls}>
                <PersonCell name={c.name} email={c.email} phone={c.phone} />
                <p className="mt-2 text-xs">Joined {date(c.createdAt)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

export function LowStockTable({ products }: { products: Product[] }) {
  if (products.length === 0) return null; // nothing to restock: don't take up space
  return (
    <Section title="Running low" href="/admin/jewellery" linkLabel="Manage stock">
      <div className={wrap}>
        <table className="w-full min-w-[420px] text-sm">
          <thead className={head}><tr><th className={th}><HeadLabel>Product</HeadLabel></th><th className={th}><HeadLabel>Price</HeadLabel></th><th className={th}><HeadLabel>Stock</HeadLabel></th></tr></thead>
          <tbody className="divide-y divide-line">
            {products.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3"><p className="font-semibold text-ink">{p.name}</p><p className="text-xs">{p.category}</p></td>
                <td className="px-4 py-3 font-semibold text-ink">{formatPrice(p.price)}</td>
                <td className="px-4 py-3"><StockBadge stock="low" count={p.quantity} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-3 md:hidden">
        {products.map((p) => (
          <li key={p.id} className={`${cardCls} flex items-center justify-between gap-3`}>
            <div className="min-w-0"><p className="truncate font-semibold text-ink">{p.name}</p><p className="text-xs">{formatPrice(p.price)} · {p.category}</p></div>
            <StockBadge stock="low" count={p.quantity} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
