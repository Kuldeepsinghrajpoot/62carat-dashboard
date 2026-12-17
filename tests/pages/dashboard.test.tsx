import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeEnquiry, makeOrder, makeProduct } from "../fixtures";

vi.mock("@/lib/repo", () => ({ getDashboard: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));

import { getDashboard } from "@/lib/repo";
import { getSession } from "@/lib/auth";
import DashboardPage from "@/app/admin/(panel)/page";
import PanelLayout from "@/app/admin/(panel)/layout";
import LoginRedirect from "@/app/admin/login/page";

describe("Dashboard page (server component)", () => {
  it("shows live totals, most viewed product and recent enquiries", async () => {
    vi.mocked(getDashboard).mockResolvedValue({
      shop: { revenue: 125000, ordersThisMonth: 4, toProcess: 2, activeCarts: 3, customers: 9, lowStock: 1 },
      products: 20, thisMonth: 5, fresh: 2, weekly: [1, 0, 3, 2, 4, 1, 5],
      top: [makeProduct({ name: "Anarkali Suit", views: 1320 }), makeProduct({ id: "2", name: "Maroon Suit", views: 800 })],
      recent: [makeEnquiry({ name: "Priya Singh", message: "Bulk pricing for 10 suit sets?" })],
      recentOrders: [], recentCustomers: [], lowStockItems: [],
    });
    render(await DashboardPage());
    expect(screen.getByText("20")).toBeInTheDocument(); 
    expect(screen.getAllByText("listed on the website")[0]).toBeInTheDocument();
    expect(screen.getByText("2 waiting for a reply")).toBeInTheDocument();
    expect(screen.getAllByText("Anarkali Suit").length).toBeGreaterThan(0);
    expect(screen.getByText("1,320 views")).toBeInTheDocument();
    expect(screen.getByText("Priya Singh")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /1, 0, 3, 2, 4, 1, 5/ })).toBeInTheDocument();
  });

  it("shows shop numbers: revenue, orders to process, active carts and a low-stock warning", async () => {
    vi.mocked(getDashboard).mockResolvedValue({
      shop: { revenue: 125000, ordersThisMonth: 4, toProcess: 2, activeCarts: 3, customers: 9, lowStock: 2 },
      products: 2, thisMonth: 0, fresh: 0, weekly: [0, 0, 0, 0, 0, 0, 0], top: [], recent: [], recentOrders: [], recentCustomers: [], lowStockItems: [],
    });
    render(await DashboardPage());
    expect(screen.getByText("₹1,25,000")).toBeInTheDocument();
    expect(screen.getByText("4 orders")).toBeInTheDocument();
    expect(screen.getByText("Orders to process").closest("a")).toHaveAttribute("href", "/admin/orders");
    expect(screen.getByText("Active carts").closest("a")).toHaveAttribute("href", "/admin/carts");
    expect(screen.getByText("9 customers")).toBeInTheDocument();
    expect(screen.getByText(/2 products are running low/)).toBeInTheDocument();
  });

  it("handles a brand-new store with no data", async () => {
    vi.mocked(getDashboard).mockResolvedValue({ shop: { revenue: 0, ordersThisMonth: 0, toProcess: 0, activeCarts: 0, customers: 0, lowStock: 0 }, products: 0, thisMonth: 0, fresh: 0, weekly: [0, 0, 0, 0, 0, 0, 0], top: [], recent: [], recentOrders: [], recentCustomers: [], lowStockItems: [] });
    render(await DashboardPage());
    expect(screen.getByText("No views yet")).toBeInTheDocument();
    expect(screen.getByText(/No enquiries yet/)).toBeInTheDocument();
    expect(screen.getByText("Add products to see them here.")).toBeInTheDocument();
  });
});

describe("Dashboard tables", () => {
  it("lists recent orders, new customers and low-stock products", async () => {
    vi.mocked(getDashboard).mockResolvedValue({
      shop: { revenue: 0, ordersThisMonth: 1, toProcess: 1, activeCarts: 0, customers: 1, lowStock: 1 },
      products: 1, thisMonth: 0, fresh: 0, weekly: [0, 0, 0, 0, 0, 0, 0], top: [], recent: [],
      recentOrders: [makeOrder({ orderNumber: "LC-TABLE-1" })],
      recentCustomers: [{ id: "c1", name: "Meera Joshi", email: "meera@x.com", phone: "9000000001", createdAt: "2026-10-01T10:00:00.000Z" }],
      lowStockItems: [makeProduct({ id: "9", name: "Last Few Kurti", quantity: 2 })],
    });
    render(await DashboardPage());
    expect(screen.getAllByText("LC-TABLE-1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Meera Joshi").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Last Few Kurti").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Manage stock" })).toHaveAttribute("href", "/admin/jewellery");
  });
});

describe("Admin route protection (server side)", () => {
  it("panel layout redirects signed-out visitors to the dashboard login page", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(PanelLayout({ children: <p>secret</p> })).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("panel layout renders the dashboard shell for a signed-in admin", async () => {
    vi.mocked(getSession).mockResolvedValue({ id: "a1", email: "owner@shop.com", name: "Store owner" });
    render(await PanelLayout({ children: <p>Admin content</p> }));
    expect(screen.getByText("Admin content")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Account menu" }));
    expect(within(screen.getByRole("menu")).getByText("owner@shop.com")).toBeInTheDocument();
  });

  it("the old /admin/login URL sends visitors to /login", () => {
    expect(() => LoginRedirect()).toThrow("NEXT_REDIRECT:/login");
  });
});