"use server";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Simple in-memory brute-force protection: 10 failed attempts per IP+email per 15 minutes.
const attempts = new Map<string, { count: number; until: number }>();

export async function login(_prev: { error: string }, form: FormData): Promise<{ error: string }> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  const key = `${ip}|${email}`;
  const a = attempts.get(key);
  if (a && a.count >= 10 && a.until > Date.now()) return { error: "Too many attempts. Try again in 15 minutes." };

  const user = await db.user.findUnique({ where: { email } });
  const ok = !!user && user.active && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) {
    attempts.set(key, { count: (a && a.until > Date.now() ? a.count : 0) + 1, until: Date.now() + 15 * 60_000 });
    return { error: "Wrong email or password." };
  }
  attempts.delete(key);

  const session = await getSession();
  session.userId = user.id;
  await session.save();
  await db.auditLog.create({ data: { actorId: user.id, action: "user.login", entity: "User", entityId: user.id } });
  redirect("/chats");
}

export async function logout() {
  const session = await getSession();
  // Offline straight away, so no more leads are shared to them
  if (session.userId) await db.user.updateMany({ where: { id: session.userId }, data: { lastSeenAt: null } });
  session.destroy();
  redirect("/login");
}
