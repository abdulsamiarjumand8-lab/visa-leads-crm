import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { LogoutIcon } from "@/components/icons";
import { Suspense } from "react";
import { OnlinePing } from "@/components/online-ping";
import { NavProgress } from "@/components/nav-progress";
import { logout } from "../login/actions";
import { NavLinks, type NavItem } from "./nav-links";

const initialsOf = (n: string) => n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const openTasks = await db.task.count({
    where: {
      completedAt: null,
      ...(user.role === "ADMIN"
        ? {}
        : { OR: [{ assignedToId: user.id }, { assignedToId: null, lead: { brandId: { in: user.brandIds } } }] }),
    },
  });

  const nav: NavItem[] = [
    { href: "/chats", label: "Chats", icon: "chats" },
    { href: "/tasks", label: "Tasks", icon: "tasks", badge: openTasks },
    { href: "/transfers", label: "Transfers", icon: "transfers" },
    ...(user.role === "ADMIN"
      ? ([
          { href: "/settings/users", label: "Team", icon: "team" },
          { href: "/settings/bot", label: "Bot", icon: "bot" },
          { href: "/settings/brands", label: "Brands", icon: "brands" },
          { href: "/settings/templates", label: "Templates", icon: "templates" },
          { href: "/settings/whatsapp-profile", label: "WhatsApp profile", icon: "profile" },
        ] as NavItem[])
      : []),
  ];

  return (
    <div className="flex h-dvh flex-col-reverse bg-app md:flex-row">
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <OnlinePing />
      {/* Icon rail like WhatsApp desktop (bottom bar on phones) */}
      <aside className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-panel-2 px-3 py-1.5 md:w-16 md:flex-col md:border-r md:border-t-0 md:px-0 md:py-3">
        <NavLinks items={nav} />
        <div className="flex items-center gap-2 md:flex-col">
          <form action={logout}>
            <button className="icon-btn" type="submit" title="Sign out" aria-label="Sign out">
              <LogoutIcon className="h-[22px] w-[22px]" />
            </button>
          </form>
          <div
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#6a7175] text-xs font-semibold text-ink"
            title={`${user.name} · ${user.role === "ADMIN" ? "Admin" : "Agent"}`}
            data-testid="current-user"
          >
            {initialsOf(user.name)}
          </div>
        </div>
      </aside>
      <main className="min-h-0 min-w-0 flex-1">{children}</main>
    </div>
  );
}
