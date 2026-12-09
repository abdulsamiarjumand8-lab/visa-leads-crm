// Pretends to be a WhatsApp user: sends a correctly signed webhook to your local app,
// exactly like Meta would. Use it to test the bot without a real phone.
//
//   node scripts/simulate-whatsapp.mjs "Hi, I saw your student visa ad"
//   node scripts/simulate-whatsapp.mjs --reply visa:0 "Student visa"
//   node scripts/simulate-whatsapp.mjs --from 923001234567 --brand 100000000000002 "hello"
//
//   node scripts/simulate-whatsapp.mjs --file ./photo.jpg "my caption"     (photo, video, audio, PDF...)
//   node scripts/simulate-whatsapp.mjs --file ./note.ogg --voice           (a voice note)
// Files are copied to .sim-media/ and only work while DRY_RUN_SEND=true (no real WhatsApp needed).
//
// Button / list ids follow "<step id>:<option number>" from the brand's bot script (numbers start at 0).
// With the default script: visa:0 (Student) … visa:4 (Other), timeline:0 … timeline:3,
// book, question, human, booking:slot:0 (Morning) … booking:slot:2 (Evening)
import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const [v] = args.splice(i, 2).slice(1);
  return v;
};
const from = opt("from", "923009998877");
const phoneNumberId = opt("brand", "100000000000001"); // Velvet Sky in the seed data
const replyId = opt("reply", null);
const filePath = opt("file", null);
const voice = args.includes("--voice") ? (args.splice(args.indexOf("--voice"), 1), true) : false;
const url = opt("url", "http://localhost:3000/api/webhooks/whatsapp");
const text = args.join(" ") || (filePath ? "" : "hello");

const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".mp4": "video/mp4", ".3gp": "video/3gpp",
  ".ogg": "audio/ogg; codecs=opus", ".opus": "audio/ogg; codecs=opus", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac",
  ".pdf": "application/pdf", ".txt": "text/plain",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
function mediaMessage() {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] ?? "application/octet-stream";
  const kind = ext === ".webp" ? "sticker" : mime.split("/")[0] === "image" ? "image" : mime.split("/")[0] === "video" ? "video" : mime.startsWith("audio/") ? "audio" : "document";
  const name = `${crypto.randomUUID()}${ext}`;
  fs.mkdirSync(".sim-media", { recursive: true });
  fs.copyFileSync(filePath, path.join(".sim-media", name));
  const media = { id: `sim-${name}`, mime_type: mime, sha256: "sim" };
  if (kind === "document") media.filename = path.basename(filePath);
  if (kind === "audio") media.voice = voice;
  if (text && ["image", "video", "document"].includes(kind)) media.caption = text;
  return { type: kind, [kind]: media };
}

const id = `wamid.SIM${Date.now()}`;
const message = filePath
  ? { from, id, timestamp: String(Math.floor(Date.now() / 1000)), ...mediaMessage() }
  : replyId
  ? { from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive",
      // The bot treats list picks and button taps the same way, so a button reply covers both.
      interactive: { type: "button_reply", button_reply: { id: replyId, title: text } } }
  : { from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } };

const body = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "WABA", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { display_phone_number: "923000000001", phone_number_id: phoneNumberId },
    contacts: [{ profile: { name: "Simulated User" }, wa_id: from }],
    messages: [message],
  } }] }],
});
const sig = "sha256=" + crypto.createHmac("sha256", process.env.META_APP_SECRET).update(body).digest("hex");
const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig }, body });
console.log(res.status, await res.text());
