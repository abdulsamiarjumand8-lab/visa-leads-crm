import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBusinessProfile, parseChanges, photoConfigured, ProfileError, updateBusinessProfile } from "@/lib/meta/whatsapp-profile";
import { MAX_PHOTO_BYTES } from "@/lib/meta/profile-fields";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY = MAX_PHOTO_BYTES + 64 * 1024;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function getPhoneId(brandId: string) {
  const user = await currentUser();
  if (!user) throw new ProfileError("Please sign in.", 401);
  if (user.role !== "ADMIN") throw new ProfileError("Only administrators can manage the WhatsApp profile.", 403);
  const brand = await db.brand.findUnique({ where: { id: brandId }, select: { active: true, waPhoneNumberId: true } });
  if (!brand?.active || !brand.waPhoneNumberId) throw new ProfileError("This active brand has no WhatsApp profile configured.", 404);
  return brand.waPhoneNumberId;
}
function errorResponse(error: unknown) {
  return error instanceof ProfileError ? json({ error: error.message }, error.status) : json({ error: "Could not complete the profile request." }, 500);
}
type Context = { params: Promise<{ brandId: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const phoneId = await getPhoneId((await context.params).brandId);
    return json({ profile: await getBusinessProfile(phoneId), photoConfigured: photoConfigured(), editingEnabled: process.env.DRY_RUN_SEND !== "true" });
  } catch (error) { return errorResponse(error); }
}
async function limitedForm(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("multipart/form-data;")) throw new ProfileError("Invalid profile form.", 400);
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) throw new ProfileError("Profile request is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ProfileError("Invalid profile form.", 400);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) { await reader.cancel(); throw new ProfileError("Profile request is too large.", 413); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let position = 0;
  for (const chunk of chunks) { bytes.set(chunk, position); position += chunk.byteLength; }
  try {
    return await new Request(request.url, { method: "POST", headers: { "Content-Type": contentType }, body: bytes }).formData();
  } catch { throw new ProfileError("Invalid profile form.", 400); }
}
export async function POST(request: Request, context: Context) {
  try {
    const phoneId = await getPhoneId((await context.params).brandId);
    // A credentialed cross-origin browser request cannot supply this header without a CORS preflight.
    if (request.headers.get("x-crm-profile-edit") !== "1") throw new ProfileError("Invalid profile edit request.", 403);
    const form = await limitedForm(request);
    if ([...form.keys()].some((key) => !["changes", "revision", "photo"].includes(key) || form.getAll(key).length !== 1))
      throw new ProfileError("Invalid profile form.", 400);
    const revision = form.get("revision");
    const changes = form.get("changes");
    const photo = form.get("photo");
    if (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision) || typeof changes !== "string" || typeof photo === "string")
      throw new ProfileError("Refresh the profile before saving.", 400);
    let data: unknown;
    try { data = JSON.parse(changes); } catch { throw new ProfileError("Invalid profile fields.", 400); }
    return json(await updateBusinessProfile(phoneId, parseChanges(data), revision, photo || undefined));
  } catch (error) { return errorResponse(error); }
}
