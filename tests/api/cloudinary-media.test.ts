// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";


vi.mock("@/lib/db", () => ({ connectDB: vi.fn(), prisma: { image: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() } } }));
const cl = vi.hoisted(() => ({ configured: true, upload: vi.fn(), destroy: vi.fn() }));
vi.mock("@/lib/cloudinary", () => ({ cloudinaryConfigured: () => cl.configured, uploadToCloudinary: cl.upload, deleteFromCloudinary: cl.destroy }));
const local = vi.hoisted(() => ({ write: vi.fn(), read: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/local-media", () => ({ writeLocalImage: local.write, readLocalImage: local.read, deleteLocalImage: local.remove }));

import { prisma } from "@/lib/db";
import { deleteImages, saveImage, saveVideo } from "@/lib/images";
import { GET as imageGet } from "@/app/api/images/[id]/route";
import { GET as videoGet } from "@/app/api/videos/[id]/route";

const Img = (prisma as any).image;
const ID = "64b7f0c2a1b2c3d4e5f60001";
const png = async () => new File([new Uint8Array(await sharp({ create: { width: 20, height: 20, channels: 3, background: "#f00" } }).png().toBuffer())], "a.png", { type: "image/png" });

beforeEach(() => {
  vi.clearAllMocks(); cl.configured = true;
  Img.create.mockResolvedValue({ id: ID }); cl.destroy.mockResolvedValue(undefined);
  local.read.mockResolvedValue(null); local.write.mockResolvedValue(undefined); local.remove.mockResolvedValue(undefined);
  cl.upload.mockResolvedValue({ secure_url: "https://res.cloudinary.com/x/image/upload/a.webp", public_id: "store/images/a", bytes: 123, width: 20, height: 20 });
});

describe("saving media", () => {
  it("stores image bytes on local media storage and saves a stable database id", async () => {
    const url = await saveImage(await png());
    const id = url.split("/").pop();
    expect(url).toMatch(/^\/api\/images\/[a-f0-9]{24}$/);
    expect(Img.create).toHaveBeenCalledWith({ data: expect.objectContaining({ id, contentType: "image/webp", resourceType: "image" }) });
    expect(local.write).toHaveBeenCalledWith(`${id}.webp`, expect.any(Buffer));
    expect(cl.upload).not.toHaveBeenCalled();
  });
  it("does not require Cloudinary for new image uploads", async () => {
    cl.configured = false;
    expect(await saveImage(await png())).toMatch(/^\/api\/images\/[a-f0-9]{24}$/);
    expect(cl.upload).not.toHaveBeenCalled();
  });
  it("cleans up the local file if saving the record fails", async () => {
    Img.create.mockRejectedValue(new Error("db down"));
    await expect(saveImage(await png())).rejects.toThrow("db down");
    expect(local.remove).toHaveBeenCalledWith(expect.stringMatching(/^[a-f0-9]{24}\.webp$/));
  });
  it("saves a video and returns a /api/videos address", async () => {
    cl.upload.mockResolvedValue({ secure_url: "https://res.cloudinary.com/x/video/upload/v.mp4", public_id: "store/videos/v", bytes: 9, duration: 4 });
    expect(await saveVideo(new File([new Uint8Array(10)], "v.mp4", { type: "video/mp4" }))).toBe(`/api/videos/${ID}`);
    expect(Img.create).toHaveBeenCalledWith({ data: expect.objectContaining({ resourceType: "video", duration: 4 }) });
  });
  it("rejects videos without Cloudinary, non-videos and oversized videos", async () => {
    const v = new File([new Uint8Array(10)], "v.mp4", { type: "video/mp4" });
    cl.configured = false;
    await expect(saveVideo(v)).rejects.toMatchObject({ status: 503 });
    cl.configured = true;
    await expect(saveVideo(new File(["x"], "a.txt", { type: "text/plain" }))).rejects.toMatchObject({ status: 400 });
    const big = new File([new Uint8Array(1)], "b.mp4", { type: "video/mp4" }); Object.defineProperty(big, "size", { value: 60 * 1024 * 1024 });
    await expect(saveVideo(big)).rejects.toMatchObject({ status: 413 });
  });
});

describe("showing media from the database", () => {
  const get = (h: typeof imageGet, id = ID) => h(new Request("http://x"), { params: Promise.resolve({ id }) });
  it("serves a legacy Cloudinary image URL until it is migrated", async () => {
    Img.findUnique.mockResolvedValue({ id: ID, url: "https://res.cloudinary.com/x/image/upload/v1/a.webp", resourceType: "image" });
    const r = await get(imageGet);
    expect(Img.findUnique).toHaveBeenCalledWith({ where: { id: ID } });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://res.cloudinary.com/x/image/upload/f_auto,q_auto/v1/a.webp");
  });
  it("serves images from local VPS storage without querying Cloudinary", async () => {
    local.read.mockResolvedValue(Buffer.from("local image"));
    const r = await get(imageGet);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/webp");
    expect(await r.text()).toBe("local image");
    expect(Img.findUnique).not.toHaveBeenCalled();
  });
  it("still serves older images stored as bytes", async () => {
    Img.findUnique.mockResolvedValue({ id: ID, url: null, resourceType: "image", data: Buffer.from("abc"), contentType: "image/webp" });
    const r = await get(imageGet);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("abc");
  });
  it("does not mix up images and videos, and 404s bad or unknown ids", async () => {
    Img.findUnique.mockResolvedValue({ id: ID, url: "https://x/v.mp4", resourceType: "video" });
    expect((await get(imageGet)).status).toBe(404);
    expect((await get(videoGet)).status).toBe(302);
    Img.findUnique.mockClear();
    expect((await get(imageGet, "nope")).status).toBe(404);
    expect(Img.findUnique).not.toHaveBeenCalled();
    Img.findUnique.mockResolvedValue(null);
    expect((await get(videoGet)).status).toBe(404);
  });
});

describe("deleteImages", () => {
  it("removes the Cloudinary files and the database records", async () => {
    Img.findMany.mockResolvedValue([{ id: ID, publicId: "store/images/a", resourceType: "image" }, { id: "64b7f0c2a1b2c3d4e5f60002", publicId: "store/videos/v", resourceType: "video" }]);
    await deleteImages([`/api/images/${ID}`, `/api/videos/64b7f0c2a1b2c3d4e5f60002`, "https://youtube.com/x", null]);
    expect(cl.destroy).toHaveBeenCalledWith("store/images/a", "image");
    expect(cl.destroy).toHaveBeenCalledWith("store/videos/v", "video");
    expect(Img.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { in: [ID, "64b7f0c2a1b2c3d4e5f60002"] } }) }));
    expect(Img.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [ID, "64b7f0c2a1b2c3d4e5f60002"] } } });
  });
});
