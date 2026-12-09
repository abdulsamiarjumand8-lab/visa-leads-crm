// Chat list data for the left side of the chat screen. Polled every few seconds,
// so new messages and "who is working on this" markers appear live.
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { loadChatList } from "@/lib/leads/chat-list";

export type { ChatListItem } from "@/lib/leads/chat-list";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await loadChatList(user, Object.fromEntries(req.nextUrl.searchParams)));
}
