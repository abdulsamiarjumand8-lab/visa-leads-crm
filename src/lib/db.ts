import { PrismaClient } from "@prisma/client";

// One Prisma client per process (Next.js dev reloads would otherwise open many).
const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = g.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.prisma = db;
