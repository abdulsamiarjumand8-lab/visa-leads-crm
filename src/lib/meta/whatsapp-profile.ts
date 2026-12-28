import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { categories, MAX_PHOTO_BYTES, profileLimits, type BusinessProfile, type ProfileChanges } from "./profile-fields";

export class ProfileError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}
const graphFields = "about,address,description,email,vertical,websites,profile_picture_url";
const categoryValues = new Set<string>(categories.map(([value]) => value));
const urlSchema = z.string().max(profileLimits.website).refine((value) => {
  try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password; }
  catch { return false; }
});
const changeSchema = z.object({
  about: z.string().min(1).max(profileLimits.about).optional(),
  description: z.string().max(profileLimits.description).optional(),
  address: z.string().max(profileLimits.address).optional(),
  email: z.union([z.literal(""), z.string().email().max(profileLimits.email)]).optional(),
  vertical: z.string().refine((v) => categoryValues.has(v)).optional(),
  websites: z.array(urlSchema).max(2).optional(),
}).strict();

export function parseChanges(input: unknown): ProfileChanges {
  const result = changeSchema.safeParse(input);
  if (!result.success) throw new ProfileError("Check the profile fields, category, email and website formats before saving.", 400);
  return result.data;
}

function configuration() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const version = process.env.META_GRAPH_VERSION || "v23.0";
  if (!token || !/^v\d+\.\d+$/.test(version)) throw new ProfileError("WhatsApp profile access is not configured on the CRM server.", 503);
  return { token, base: `https://graph.facebook.com/${version}` };
}
function phonePath(phoneId: string) {
  if (!/^\d+$/.test(phoneId)) throw new ProfileError("This brand has no valid WhatsApp phone number configured.", 409);
  return `/${phoneId}/whatsapp_business_profile`;
}
async function graph(path: string, init: RequestInit = {}, upload = false): Promise<Record<string, unknown>> {
  const { token, base } = configuration();
  let response: Response;
  try {
    response = await fetch(base + path, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `${upload ? "OAuth" : "Bearer"} ${token}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
    });
  } catch { throw new ProfileError("Unable to reach Meta. Please refresh the profile and try again."); }
  let data: Record<string, unknown>;
  try { data = await response.json(); } catch { throw new ProfileError("Meta returned an unexpected response."); }
  if (!response.ok || !data || typeof data !== "object" || data.error) {
    const code = (data?.error as { code?: unknown } | undefined)?.code;
    const suffix = typeof code === "number" && Number.isSafeInteger(code) ? ` (code ${code})` : "";
    throw new ProfileError(`Meta could not complete the profile request${suffix}. Check the account, app access and permissions.`);
  }
  return data;
}
function photoUrl(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}
export async function getBusinessProfile(phoneId: string): Promise<BusinessProfile> {
  const result = await graph(phonePath(phoneId) + "?fields=" + graphFields);
  const data = (result.data as unknown[] | undefined)?.[0];
  if (!data || typeof data !== "object") throw new ProfileError("Meta did not return a business profile.");
  const d = data as Record<string, unknown>;
  const str = (value: unknown) => typeof value === "string" ? value : "";
  const profile = {
    about: str(d.about), description: str(d.description), address: str(d.address),
    email: str(d.email), vertical: str(d.vertical),
    websites: Array.isArray(d.websites) ? d.websites.filter((v): v is string => typeof v === "string") : [],
    profile_picture_url: photoUrl(d.profile_picture_url),
  };
  // Signed CDN query parameters can rotate without an actual profile change.
  const photoIdentity = profile.profile_picture_url.split("?")[0];
  const revision = createHash("sha256").update(JSON.stringify({ phoneId, ...profile, profile_picture_url: photoIdentity })).digest("hex");
  return { ...profile, revision };
}
export async function validatePhoto(file: File): Promise<ArrayBuffer> {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size < 8 || file.size > MAX_PHOTO_BYTES)
    throw new ProfileError("Choose a JPEG or PNG photo no larger than 5 MB.", 400);
  const buffer = await file.arrayBuffer();
  const b = new Uint8Array(buffer);
  const valid = file.type === "image/png"
    ? [137,80,78,71,13,10,26,10].every((n,i) => b[i] === n)
    : b[0] === 255 && b[1] === 216 && b[2] === 255;
  if (!valid) throw new ProfileError("The selected file is not a valid JPEG or PNG image.", 400);
  return buffer;
}
export function photoConfigured() { return /^\d+$/.test(process.env.META_APP_ID || ""); }
async function uploadPhoto(type: string, bytes: ArrayBuffer) {
  if (!photoConfigured()) throw new ProfileError("Photo editing needs the Meta App ID configured on the CRM server.", 503);
  // Use a generic file name: local filenames may include private information.
  const params = new URLSearchParams({ file_name: type === "image/png" ? "profile.png" : "profile.jpg", file_length: String(bytes.byteLength), file_type: type });
  const session = await graph(`/${process.env.META_APP_ID}/uploads?${params}`, { method: "POST" });
  const id = session.id;
  // A session ID may contain a signed query parameter. Never send credentials to
  // a URL or host provided by a client or by an unexpected API response.
  if (typeof id !== "string" || !/^upload:[A-Za-z0-9_+=%/-]+(?:\?sig=[A-Za-z0-9_+=%/-]+)?$/.test(id) || id.includes(".."))
    throw new ProfileError("Meta did not return a valid upload session.");
  const uploaded = await graph("/" + id, {
    method: "POST", headers: { file_offset: "0", "Content-Type": "application/octet-stream" }, body: bytes,
  }, true);
  if (typeof uploaded.h !== "string" || !uploaded.h) throw new ProfileError("Meta did not return a profile photo handle.");
  return uploaded.h;
}
export async function updateBusinessProfile(phoneId: string, changes: ProfileChanges, revision: string, photo?: File) {
  if (process.env.DRY_RUN_SEND === "true") throw new ProfileError("Profile changes are disabled while CRM dry-run mode is enabled.", 503);
  const validated = parseChanges(changes);
  if (!Object.keys(validated).length && !photo) throw new ProfileError("There are no changes to save.", 400);
  const bytes = photo ? await validatePhoto(photo) : null;
  const current = await getBusinessProfile(phoneId);
  if (revision !== current.revision) throw new ProfileError("The WhatsApp profile changed since it was loaded. Refresh before editing.", 409);
  const payload: Record<string, unknown> = { messaging_product: "whatsapp", ...validated };
  if (photo && bytes) payload.profile_picture_handle = await uploadPhoto(photo.type, bytes);
  const response = await graph(phonePath(phoneId), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (response.success !== true) throw new ProfileError("Meta did not confirm the profile update. Refresh to check the current profile.");
  // Do not tell the user to retry a successful mutation just because readback failed.
  try { return { saved: true, profile: await getBusinessProfile(phoneId) }; }
  catch { return { saved: true, profile: null, warning: "Meta accepted the changes. Refresh to confirm the latest profile." }; }
}
