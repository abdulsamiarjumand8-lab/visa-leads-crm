// Media rules shared by the server and the browser (no Node-only imports here).
// WhatsApp's own limits: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media#supported-media-types

export type MediaKind = "image" | "video" | "audio" | "document" | "sticker";

export const MEDIA_KINDS: MediaKind[] = ["image", "video", "audio", "document", "sticker"];

export const MB = 1024 * 1024;

/** Largest file the team can send, per kind (WhatsApp allows larger documents; we keep the database small). */
export const SEND_LIMIT: Record<Exclude<MediaKind, "sticker">, number> = {
  image: 5 * MB,
  video: 16 * MB,
  audio: 16 * MB,
  document: 16 * MB,
};

/** Largest received file we store. Bigger files are shown as "open WhatsApp to see it". */
export const RECEIVE_LIMIT = 25 * MB;

const WA_IMAGE = ["image/jpeg", "image/png"];
const WA_VIDEO = ["video/mp4", "video/3gpp"];
const WA_AUDIO = ["audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg"];

const WA_DOCUMENT = [
  "application/pdf",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

/** For the file picker: everything WhatsApp accepts. */
export const ACCEPT_FILES = [...WA_IMAGE, ...WA_VIDEO, ...WA_AUDIO, ...WA_DOCUMENT, ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt"].join(",");

/** What WhatsApp will accept this file as, or null if it can't be sent. */
export function sendKindFor(mimeType: string): Exclude<MediaKind, "sticker"> | null {
  const m = mimeType.toLowerCase().split(";")[0].trim();
  if (WA_IMAGE.includes(m)) return "image";
  if (WA_VIDEO.includes(m)) return "video";
  if (WA_AUDIO.includes(m)) return "audio";
  if (WA_DOCUMENT.includes(m)) return "document";
  return null;
}

/** Text shown in chat previews and stored as the message text when there's no caption. */
export const MEDIA_LABEL: Record<MediaKind, string> = {
  image: "📷 Photo",
  video: "🎥 Video",
  audio: "🎵 Audio",
  document: "📄 Document",
  sticker: "Sticker",
};
export const VOICE_LABEL = "🎤 Voice message";

export function mediaLabel(kind: string, voice = false): string {
  if (kind === "audio" && voice) return VOICE_LABEL;
  return MEDIA_LABEL[kind as MediaKind] ?? "Attachment";
}

/** Types the browser may show inline. Everything else is only offered as a download. */
const INLINE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp|webm)|audio\/(aac|amr|mpeg|mp4|ogg|webm|wav)|application\/pdf)$/;
export function canShowInline(mimeType: string): boolean {
  return INLINE.test(mimeType.toLowerCase().split(";")[0].trim());
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}
