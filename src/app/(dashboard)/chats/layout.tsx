import { Suspense } from "react";
import { brandScope, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { loadChatList } from "@/lib/leads/chat-list";
import { ChatList } from "./chat-list";

// WhatsApp-style screen: chat list on the left, the open conversation on the right.
export default async function ChatsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [brands, agents, initial] = await Promise.all([
    db.brand.findMany({ where: brandScope(user), orderBy: { name: "asc" }, select: { id: true, name: true } }),
    user.role === "ADMIN"
      ? db.user.findMany({ where: { active: true, role: "AGENT" }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : Promise.resolve([]),
    // First page of chats (no filters) comes with the page, so the list shows and is clickable at once
    loadChatList(user, {}),
  ]);
  return (
    <div className="flex h-full">
      <Suspense fallback={<aside className="hidden w-[24rem] border-r xl:w-[26rem] border-line bg-panel md:block" />}>
        <ChatList brands={brands} agents={agents} isAdmin={user.role === "ADMIN"} initial={initial} />
      </Suspense>
      <section className="min-w-0 flex-1">{children}</section>
    </div>
  );
}
