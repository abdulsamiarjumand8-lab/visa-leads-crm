// Serves a brand's checklist PDF. WhatsApp downloads it from this public URL
// when the bot sends the document. The checklist is public marketing material.
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const brand = await db.brand.findUnique({
    where: { slug },
    select: { checklistFile: true, checklistFileName: true, active: true },
  });
  if (!brand?.active || !brand.checklistFile) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(Buffer.from(brand.checklistFile), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${(brand.checklistFileName ?? "checklist.pdf").replace(/"/g, "")}"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
