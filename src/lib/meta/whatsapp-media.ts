// Downloads and uploads WhatsApp media through the official Cloud API.
//  - Receiving: the webhook only carries a media id. We ask Meta for a short-lived URL
//    and download the file with our token straight away (the URL expires in minutes).
//  - Sending: the file is uploaded to Meta first; the message then refers to the returned id.
// With DRY_RUN_SEND=true nothing is uploaded, and media ids starting with "sim-" are read from
// the local .sim-media folder (written by scripts/simulate-whatsapp.mjs) so demos work offline.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { RECEIVE_LIMIT } from "@/lib/media/types";
import { WhatsAppSendError } from "./whatsapp-client";

const graph = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v23.0"}`;
const isDryRun = () => process.env.DRY_RUN_SEND === "true";
export const SIM_MEDIA_DIR = path.join(process.cwd(), ".sim-media");

export class MediaTooLargeError extends Error {}

export async function downloadWhatsAppMedia(mediaId: string): Promise<{ data: Buffer; mimeType: string | null }> {
  if (mediaId.startsWith("sim-")) {
    if (!isDryRun()) throw new Error("Simulated media only works with DRY_RUN_SEND=true");
    const name = path.basename(mediaId.slice(4)); // no folder tricks
    const data = await fs.readFile(path.join(SIM_MEDIA_DIR, name));
    if (data.length > RECEIVE_LIMIT) throw new MediaTooLargeError("File is too large to store");
    return { data, mimeType: null };
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) throw new Error("WHATSAPP_ACCESS_TOKEN is not set");
  const auth = { Authorization: `Bearer ${token}` };

  const metaRes = await fetch(`${graph()}/${encodeURIComponent(mediaId)}`, { headers: auth });
  const meta = (await metaRes.json().catch(() => ({}))) as { url?: string; mime_type?: string; file_size?: number; error?: { message: string } };
  if (!metaRes.ok || !meta.url) throw new Error(meta.error?.message ?? `Media lookup failed (HTTP ${metaRes.status})`);
  if (meta.file_size && meta.file_size > RECEIVE_LIMIT) throw new MediaTooLargeError("File is too large to store");

  const fileRes = await fetch(meta.url, { headers: auth });
  if (!fileRes.ok) throw new Error(`Media download failed (HTTP ${fileRes.status})`);
  const data = Buffer.from(await fileRes.arrayBuffer());
  if (data.length > RECEIVE_LIMIT) throw new MediaTooLargeError("File is too large to store");
  return { data, mimeType: meta.mime_type ?? null };
}

export async function uploadWhatsAppMedia(
  phoneNumberId: string,
  file: { data: Buffer; mimeType: string; fileName: string },
): Promise<string> {
  if (isDryRun()) return `dryrun-media.${crypto.randomUUID()}`;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) throw new WhatsAppSendError("WHATSAPP_ACCESS_TOKEN is not set");

  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", file.mimeType);
  form.append("file", new Blob([new Uint8Array(file.data)], { type: file.mimeType }), file.fileName);
  const res = await fetch(`${graph()}/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message: string; code: number } };
  if (!res.ok || !json.id) throw new WhatsAppSendError(json.error?.message ?? `Upload failed (HTTP ${res.status})`, json.error?.code);
  return json.id;
}
