import { LockIcon } from "@/components/icons";

export const metadata = { title: "Chats · Visa Leads CRM" };

// Shown on the right when no chat is open (desktop only; on phones the list fills the screen).
export default function ChatsHome() {
  return (
    <div className="hidden h-full flex-col items-center justify-center gap-3 border-b-[6px] border-wa bg-panel-2 text-center md:flex">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-panel-3 text-4xl" aria-hidden="true">💬</div>
      <h2 className="text-3xl font-light text-ink">Visa Leads CRM</h2>
      <p className="max-w-sm text-sm text-ink-2">
        Choose a chat from the list. New WhatsApp messages appear at the top automatically.
      </p>
      <p className="mt-8 flex items-center gap-1 text-xs text-ink-2">
        <LockIcon className="h-3.5 w-3.5" /> Only your team can see these chats.
      </p>
    </div>
  );
}
