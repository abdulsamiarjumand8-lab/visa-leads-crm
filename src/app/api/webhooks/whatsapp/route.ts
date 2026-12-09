// WhatsApp Cloud API webhook.
//  GET  = Meta's one-time verification (hub.challenge)
//  POST = incoming messages and delivery statuses. Signature is checked on every request.

import { NextResponse, type NextRequest } from "next/server";
import { verifyMetaSignature } from "@/lib/meta/signature";
import { recordWhatsAppWebhook } from "@/lib/events";
import { enqueueWebhookEvent } from "@/lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === process.env.META_VERIFY_TOKEN) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  const ids = await recordWhatsAppWebhook(body);
  for (const id of ids) {
    // If the queue is briefly unavailable, the worker's sweep job picks the event up later.
    await enqueueWebhookEvent(id).catch((e) => console.error("[webhook] enqueue failed", e));
  }
  // Answer quickly; Meta retries if it doesn't get a 200 within a few seconds.
  return NextResponse.json({ ok: true, received: ids.length });
}
