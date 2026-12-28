"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePendingHref } from "@/components/nav-progress";
import { BotIcon, BrandIcon, ProfileIcon, ChatIcon, TasksIcon, TeamIcon, TemplateIcon, TransferIcon } from "@/components/icons";

const ICONS = { chats: ChatIcon, tasks: TasksIcon, transfers: TransferIcon, team: TeamIcon, bot: BotIcon, brands: BrandIcon, templates: TemplateIcon, profile: ProfileIcon };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number };

/** WhatsApp-style icon rail on the left (a bottom bar on phones). */
export function NavLinks({ items }: { items: NavItem[] }) {
  const current = usePathname();
  // While a page is loading, the clicked item is already shown as the open one
  const path = usePendingHref() ?? current;
  return (
    <nav className="flex min-w-0 gap-1 overflow-x-auto md:overflow-visible md:flex-col md:gap-2" aria-label="Main">
      {items.map((n) => {
        const active = path === n.href || path.startsWith(n.href + "/");
        const Icon = ICONS[n.icon];
        return (
          <Link
            key={n.href}
            href={n.href}
            title={n.label}
            aria-label={n.badge ? `${n.label} (${n.badge})` : n.label}
            aria-current={active ? "page" : undefined}
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-[background-color,color,transform] duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wa/70 ${
              active ? "bg-wa/15 text-wa" : "text-ink-2 hover:bg-panel-3/70 hover:text-ink"
            }`}
          >
            {/* Green marker beside the open page (above it on phones) */}
            {active && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 left-1/2 h-1 w-5 -translate-x-1/2 rounded-full bg-wa md:-left-3 md:top-1/2 md:h-5 md:w-1 md:-translate-y-1/2 md:translate-x-0"
              />
            )}
            <Icon className="h-[22px] w-[22px]" />
            <span className="sr-only">{n.label}</span>
            {!!n.badge && (
              <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-wa px-1 text-center text-tiny font-semibold leading-[18px] text-panel">
                {n.badge > 99 ? "99+" : n.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
