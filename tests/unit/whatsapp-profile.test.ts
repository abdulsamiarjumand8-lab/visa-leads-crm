import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { brand: { findUnique: vi.fn() } } }));
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBusinessProfile, updateBusinessProfile, parseChanges } from "@/lib/meta/whatsapp-profile";
import { changedFields } from "@/lib/meta/profile-fields";
import { GET, POST } from "@/app/api/settings/whatsapp-profile/[brandId]/route";

const phone = "1234567";
const profile = { about: "Original", description: "Consulting", address: "Address", email: "a@example.com", vertical: "PROF_SERVICES", websites: ["https://example.com"], profile_picture_url: "https://example.com/photo?sig=a" };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fetchMock = vi.fn();
const ctx = { params: Promise.resolve({ brandId: "brand" }) };
const url = "http://localhost/api/settings/whatsapp-profile/brand";
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-secret-never-shared");
  vi.stubEnv("META_GRAPH_VERSION", "v23.0");
  vi.stubEnv("META_APP_ID", "123");
  vi.stubEnv("DRY_RUN_SEND", "false");
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(currentUser).mockResolvedValue({ id: "1", name: "Admin", email: "a@example.com", role: "ADMIN", brandIds: [] });
  vi.mocked(db.brand.findUnique).mockResolvedValue({ active: true, waPhoneNumberId: phone } as never);
  fetchMock.mockImplementation(() => Promise.resolve(response({ data: [profile] })));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("WhatsApp profile settings", () => {
  it("returns profile from configured phone and no credentials", async () => {
    const res = await GET(new Request(url), ctx);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Consulting"); expect(body).not.toContain("test-secret");
    expect(fetchMock.mock.calls[0][0]).toContain("/1234567/whatsapp_business_profile?fields=");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer test-secret-never-shared");
  });
  it("does not reach Meta for unauthenticated or agent sessions", async () => {
    vi.mocked(currentUser).mockResolvedValueOnce(null);
    expect((await GET(new Request(url), ctx)).status).toBe(401);
    vi.mocked(currentUser).mockResolvedValueOnce({ id: "2", name: "Agent", email: "b@example.com", role: "AGENT", brandIds: ["brand"] });
    expect((await POST(new Request(url, { method: "POST" }), ctx)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("requires same-origin custom edit header and active configured brand", async () => {
    expect((await POST(new Request(url, { method: "POST" }), ctx)).status).toBe(403);
    vi.mocked(db.brand.findUnique).mockResolvedValueOnce(null);
    expect((await GET(new Request(url), ctx)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("posts only changed fields to server-resolved phone and reads back", async () => {
    const current = await getBusinessProfile(phone);
    const form = new FormData();
    form.set("revision", current.revision);
    form.set("changes", JSON.stringify({ description: "New description" }));
    fetchMock.mockResolvedValueOnce(response({ data: [profile] }))
      .mockResolvedValueOnce(response({ success: true }))
      .mockResolvedValueOnce(response({ data: [{ ...profile, description: "New description" }] }));
    const res = await POST(new Request(url, { method: "POST", headers: { "X-CRM-Profile-Edit": "1" }, body: form }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).profile.description).toBe("New description");
    const mutation = fetchMock.mock.calls.find((call) => call[1].method === "POST");
    expect(JSON.parse(mutation![1].body)).toEqual({ messaging_product: "whatsapp", description: "New description" });
    expect(mutation![0]).toContain("/1234567/whatsapp_business_profile");
  });
  it("rejects stale revisions, invalid fields, and dry-run writes", async () => {
    expect(() => parseChanges({ profile_picture_handle: "untrusted" })).toThrow();
    expect(() => parseChanges({ websites: ["javascript:alert(1)"] })).toThrow();
    expect(() => parseChanges({ vertical: "FAKE" })).toThrow();
    await expect(updateBusinessProfile(phone, { about: "New" }, "stale")).rejects.toThrow("changed since");
    expect(fetchMock.mock.calls.every((call) => call[1].method !== "POST")).toBe(true);
    vi.stubEnv("DRY_RUN_SEND", "true");
    await expect(updateBusinessProfile(phone, { about: "New" }, "stale")).rejects.toThrow("dry-run");
  });
  it("uploads bytes via configured app then uses only returned handle", async () => {
    const current = await getBusinessProfile(phone);
    const photo = new File([new Uint8Array([137,80,78,71,13,10,26,10,0])], "private.png", { type: "image/png" });
    fetchMock.mockResolvedValueOnce(response({ data: [profile] }))
      .mockResolvedValueOnce(response({ id: "upload:session?sig=abc" }))
      .mockResolvedValueOnce(response({ h: "actual-meta-handle" }))
      .mockResolvedValueOnce(response({ success: true }))
      .mockResolvedValueOnce(response({ data: [profile] }));
    await updateBusinessProfile(phone, {}, current.revision, photo);
    expect(fetchMock.mock.calls[2][0]).toContain("/123/uploads?file_name=profile.png");
    expect(fetchMock.mock.calls[2][0]).not.toContain("private.png");
    expect(fetchMock.mock.calls[3][0]).toBe("https://graph.facebook.com/v23.0/upload:session?sig=abc");
    expect(fetchMock.mock.calls[3][1].headers.file_offset).toBe("0");
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe("OAuth test-secret-never-shared");
    expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toEqual({ messaging_product: "whatsapp", profile_picture_handle: "actual-meta-handle" });
  });
  it("does not leak the upstream error body", async () => {
    fetchMock.mockResolvedValueOnce(response({ error: { code: 190, message: "test-secret-never-shared" } }, 400));
    const res = await GET(new Request(url), ctx);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("test-secret-never-shared");
  });
  it("filters placeholder websites and leaves unchanged values alone", () => {
    expect(changedFields(profile, { ...profile, websites: ["https://example.com", ""] })).toEqual({});
  });
});
