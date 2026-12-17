// @vitest-environment node
import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn(), createSession: vi.fn(), destroySession: vi.fn() }));
vi.mock("@/lib/db", () => ({
  connectDB: vi.fn(),
  prisma: {
    banner: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    enquiry: { updateMany: vi.fn() },
    admin: { create: vi.fn(), findUnique: vi.fn(), count: vi.fn(), deleteMany: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/images", () => ({ saveImage: vi.fn(), deleteImages: vi.fn() }));

import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteImages } from "@/lib/images";
import * as banners from "@/app/api/admin/banners/route";
import * as bannerById from "@/app/api/admin/banners/[id]/route";
import * as enquiryById from "@/app/api/admin/enquiries/[id]/route";
import * as admins from "@/app/api/admin/admins/route";
import * as adminById from "@/app/api/admin/admins/[id]/route";
import * as password from "@/app/api/admin/password/route";
import { ID, ID2, URL_A, ctx, jsonReq } from "./utils";

const db = prisma as any;
const Banner = db.banner, Enquiry = db.enquiry, Admin = db.admin;
const me = { id: ID, email: "owner@shop.com", name: "Owner" };
beforeEach(() => vi.mocked(getSession).mockResolvedValue(me));

describe("banners", () => {
  const body = { title: "Festive sale", subtitle: "Up to 60% off", cta: "Shop", href: "/shop", theme: "blue", active: true };

  it("POST creates a banner", async () => {
    Banner.create.mockResolvedValue({ id: ID });
    const res = await banners.POST(jsonReq("/api/admin/banners", "POST", body), ctx());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: ID });
    expect(Banner.create).toHaveBeenCalledWith({ data: expect.objectContaining({ title: "Festive sale", active: true }) });
  });

  it("POST rejects javascript: links", async () => {
    const res = await banners.POST(jsonReq("/api/admin/banners", "POST", { ...body, href: "javascript:alert(1)" }), ctx());
    expect(res.status).toBe(400);
    expect(Banner.create).not.toHaveBeenCalled();
  });

  it("PUT with only { active } is a quick on/off toggle", async () => {
    Banner.findUnique.mockResolvedValue({ id: ID, active: true, image: null });
    const res = await bannerById.PUT(jsonReq(`/api/admin/banners/${ID}`, "PUT", { active: false }), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(Banner.update).toHaveBeenCalledWith({ where: { id: ID }, data: { active: false } });
  });

  it("PUT with a new image deletes the old one", async () => {
    Banner.findUnique.mockResolvedValue({ id: ID, image: URL_A });
    const res = await bannerById.PUT(jsonReq(`/api/admin/banners/${ID}`, "PUT", { ...body, image: null }), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(deleteImages).toHaveBeenCalledWith([URL_A]);
    expect(Banner.update).toHaveBeenCalledWith({ where: { id: ID }, data: expect.objectContaining({ title: "Festive sale", image: null }) });
  });

  it("DELETE removes the banner and its image", async () => {
    Banner.findUnique.mockResolvedValue({ id: ID, image: URL_A });
    const res = await bannerById.DELETE(jsonReq(`/api/admin/banners/${ID}`, "DELETE"), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(deleteImages).toHaveBeenCalledWith([URL_A]);
    expect(Banner.delete).toHaveBeenCalledWith({ where: { id: ID } });
  });
});

describe("enquiry status", () => {
  it("updates to a valid status", async () => {
    Enquiry.updateMany.mockResolvedValue({ count: 1 });
    const res = await enquiryById.PATCH(jsonReq(`/api/admin/enquiries/${ID}`, "PATCH", { status: "contacted" }), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(Enquiry.updateMany).toHaveBeenCalledWith({ where: { id: ID }, data: { status: "contacted" } });
  });
  it("rejects an unknown status", async () => {
    const res = await enquiryById.PATCH(jsonReq(`/api/admin/enquiries/${ID}`, "PATCH", { status: "deleted" }), ctx({ id: ID }));
    expect(res.status).toBe(400);
    expect(Enquiry.updateMany).not.toHaveBeenCalled();
  });
  it("404 when nothing matched", async () => {
    Enquiry.updateMany.mockResolvedValue({ count: 0 });
    const res = await enquiryById.PATCH(jsonReq(`/api/admin/enquiries/${ID}`, "PATCH", { status: "closed" }), ctx({ id: ID }));
    expect(res.status).toBe(404);
  });
});

describe("admin accounts", () => {
  it("POST stores a bcrypt hash, never the plain password", async () => {
    Admin.findUnique.mockResolvedValue(null);
    Admin.create.mockImplementation(async ({ data }: any) => ({ id: ID2, ...data }));
    const res = await admins.POST(jsonReq("/api/admin/admins", "POST", { name: "Sales", email: "Sales@Shop.com", password: "temporary123" }), ctx());
    expect(res.status).toBe(201);
    expect(Admin.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "sales@shop.com" } }));
    const saved = Admin.create.mock.calls[0][0].data;
    expect(saved.email).toBe("sales@shop.com");
    expect(saved.password).toBeUndefined();
    expect(saved.passwordHash).not.toContain("temporary123");
    expect(await bcrypt.compare("temporary123", saved.passwordHash)).toBe(true);
    expect(JSON.stringify(await res.json())).not.toContain("passwordHash");
  });

  it("POST returns 409 for a duplicate email", async () => {
    Admin.findUnique.mockResolvedValue({ id: ID2 });
    const res = await admins.POST(jsonReq("/api/admin/admins", "POST", { name: "Sales", email: "sales@shop.com", password: "temporary123" }), ctx());
    expect(res.status).toBe(409);
    expect(Admin.create).not.toHaveBeenCalled();
  });

  it("POST rejects a short password", async () => {
    const res = await admins.POST(jsonReq("/api/admin/admins", "POST", { name: "Sales", email: "sales@shop.com", password: "short" }), ctx());
    expect(res.status).toBe(400);
  });

  it("DELETE refuses to remove yourself", async () => {
    const res = await adminById.DELETE(jsonReq(`/api/admin/admins/${ID}`, "DELETE"), ctx({ id: ID }));
    expect(res.status).toBe(400);
    expect(Admin.deleteMany).not.toHaveBeenCalled();
  });

  it("DELETE refuses to remove the last admin", async () => {
    Admin.count.mockResolvedValue(1);
    const res = await adminById.DELETE(jsonReq(`/api/admin/admins/${ID2}`, "DELETE"), ctx({ id: ID2 }));
    expect(res.status).toBe(400);
    expect(Admin.deleteMany).not.toHaveBeenCalled();
  });

  it("DELETE removes another admin", async () => {
    Admin.count.mockResolvedValue(2);
    const res = await adminById.DELETE(jsonReq(`/api/admin/admins/${ID2}`, "DELETE"), ctx({ id: ID2 }));
    expect(res.status).toBe(200);
    expect(Admin.deleteMany).toHaveBeenCalledWith({ where: { id: ID2 } });
  });
});

describe("password change", () => {
  const admin = async () => ({ id: ID, passwordHash: await bcrypt.hash("oldpassword", 4) });

  it("rejects a wrong current password", async () => {
    const a = await admin();
    Admin.findUnique.mockResolvedValue(a);
    const res = await password.POST(jsonReq("/api/admin/password", "POST", { current: "wrongpass", next: "brandnewpass", confirm: "brandnewpass" }), ctx());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/current password is incorrect/i);
    expect(Admin.update).not.toHaveBeenCalled();
  });

  it("saves a new hash when the current password is right", async () => {
    const a = await admin();
    Admin.findUnique.mockResolvedValue(a);
    const res = await password.POST(jsonReq("/api/admin/password", "POST", { current: "oldpassword", next: "brandnewpass", confirm: "brandnewpass" }), ctx());
    expect(res.status).toBe(200);
    expect(Admin.findUnique).toHaveBeenCalledWith({ where: { id: ID } });
    const { where, data } = Admin.update.mock.calls[0][0];
    expect(where).toEqual({ id: ID });
    expect(await bcrypt.compare("brandnewpass", data.passwordHash)).toBe(true);
    expect(await bcrypt.compare("oldpassword", data.passwordHash)).toBe(false);
  });

  it("rejects mismatched confirmation", async () => {
    const res = await password.POST(jsonReq("/api/admin/password", "POST", { current: "oldpassword", next: "brandnewpass", confirm: "other12345" }), ctx());
    expect(res.status).toBe(400);
  });
});