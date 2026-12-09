import "server-only";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma, Role } from "@prisma/client";
import { db } from "@/lib/db";

export interface SessionData {
  userId?: string;
}

export const SESSION_COOKIE = "vcrm_session";

function sessionOptions(): SessionOptions {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters (see .env.example)");
  return {
    password,
    cookieName: SESSION_COOKIE,
    ttl: 60 * 60 * 12, // 12 hours
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  brandIds: string[];
}

export async function currentUser(): Promise<CurrentUser | null> {
  const session = await getSession();
  if (!session.userId) return null;
  const user = await db.user.findUnique({
    where: { id: session.userId },
    include: { brands: { select: { brandId: true } } },
  });
  if (!user || !user.active) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role, brandIds: user.brands.map((b) => b.brandId) };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/chats");
  return user;
}

/** Leads this user may see: admins see all; agents see their brands' leads and leads assigned to them. */
export function leadScope(user: CurrentUser): Prisma.LeadWhereInput {
  if (user.role === "ADMIN") return {};
  return { OR: [{ brandId: { in: user.brandIds } }, { assignedAgentId: user.id }] };
}

export function brandScope(user: CurrentUser): Prisma.BrandWhereInput {
  return user.role === "ADMIN" ? {} : { id: { in: user.brandIds } };
}

/** Loads a lead only if the user is allowed to see it. */
export async function getLeadForUser(user: CurrentUser, leadId: string) {
  return db.lead.findFirst({ where: { AND: [{ id: leadId }, leadScope(user)] }, include: { brand: true } });
}
