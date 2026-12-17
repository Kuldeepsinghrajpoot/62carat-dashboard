// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn(), createSession: vi.fn(), destroySession: vi.fn() }));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: { announcement: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() } } }));

import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { POST } from "@/app/api/admin/announcements/route";
import { DELETE, PUT } from "@/app/api/admin/announcements/[id]/route";
import { ID, ctx, jsonReq } from "./utils";


const Model = (prisma as any).announcement;
beforeEach(() => vi.mocked(getSession).mockResolvedValue({ id: "a1", email: "o@shop.com", name: "Owner" }));

describe("POST /api/admin/announcements (create)", () => {
  it("creates a message and returns it", async () => {
    Model.create.mockImplementation(async ({ data }: { data: object }) => ({ id: ID, ...data, href: (data as any).href ?? null }));
    const res = await POST(jsonReq("/api/admin/announcements", "POST", { text: "Free delivery on suit sets", href: "/shop", active: true }), ctx());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: ID, text: "Free delivery on suit sets", href: "/shop", active: true });
    expect(Model.create).toHaveBeenCalledWith({ data: { text: "Free delivery on suit sets", href: "/shop", active: true } });
  });
  it("400 for text that is too short; nothing saved", async () => {
    const res = await POST(jsonReq("/api/admin/announcements", "POST", { text: "ab", active: true }), ctx());
    expect(res.status).toBe(400);
    expect(Model.create).not.toHaveBeenCalled();
  });
  it("400 for a javascript: link", async () => {
    const res = await POST(jsonReq("/api/admin/announcements", "POST", { text: "Click here now", href: "javascript:alert(1)", active: true }), ctx());
    expect(res.status).toBe(400);
    expect(Model.create).not.toHaveBeenCalled();
  });
});

describe("PUT /api/admin/announcements/:id (update)", () => {
  beforeEach(() => {
    Model.findUnique.mockResolvedValue({ id: ID, text: "Free delivery", active: true });
    Model.update.mockImplementation(async ({ data }: any) => ({ id: ID, text: "Free delivery", href: null, active: true, ...data }));
  });

  it("{ active } alone is a quick on/off toggle", async () => {
    const res = await PUT(jsonReq(`/api/admin/announcements/${ID}`, "PUT", { active: false }), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(Model.update).toHaveBeenCalledWith({ where: { id: ID }, data: { active: false } });
    expect(await res.json()).toMatchObject({ id: ID, active: false });
  });
  it("a full body edits the text", async () => {
    await PUT(jsonReq(`/api/admin/announcements/${ID}`, "PUT", { text: "New text for the bar", active: true }), ctx({ id: ID }));
    expect(Model.update).toHaveBeenCalledWith({ where: { id: ID }, data: { text: "New text for the bar", href: null, active: true } });
  });
  it("404 for a malformed id or a missing message", async () => {
    expect((await PUT(jsonReq("/x", "PUT", { active: true }), ctx({ id: "bad" }))).status).toBe(404);
    Model.findUnique.mockResolvedValue(null);
    expect((await PUT(jsonReq("/x", "PUT", { active: true }), ctx({ id: ID }))).status).toBe(404);
    expect(Model.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/announcements/:id", () => {
  it("deletes the message", async () => {
    Model.findUnique.mockResolvedValue({ id: ID });
    const res = await DELETE(jsonReq(`/api/admin/announcements/${ID}`, "DELETE"), ctx({ id: ID }));
    expect(res.status).toBe(200);
    expect(Model.delete).toHaveBeenCalledWith({ where: { id: ID } });
  });
});