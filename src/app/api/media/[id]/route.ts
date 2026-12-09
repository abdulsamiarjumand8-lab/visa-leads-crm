// Serves a chat file (photo, video, voice note, document) to logged-in team members
// who can see the lead. Supports range requests so audio and video can be seeked.
// ?download=1 forces a download. Types the browser can't safely show are always downloaded.
import { NextResponse } from "next/server";
import { currentUser, leadScope } from "@/lib/auth";
import { db } from "@/lib/db";
import { canShowInline } from "@/lib/media/types";

export const runtime = "nodejs";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/3gpp": "3gp",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
  "application/pdf": "pdf",
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new NextResponse("Not signed in", { status: 401 });
  const { id } = await params;

  const file = await db.mediaFile.findFirst({
    where: { id, lead: leadScope(user) },
    select: { data: true, mimeType: true, fileName: true, kind: true },
  });
  if (!file) return new NextResponse("Not found", { status: 404 });

  const url = new URL(req.url);
  const inline = canShowInline(file.mimeType) && url.searchParams.get("download") !== "1";
  const name = (file.fileName ?? `${file.kind}.${EXT[file.mimeType] ?? "bin"}`).replace(/[^\w.\- ()]/g, "_");
  const headers: Record<string, string> = {
    "Content-Type": inline ? file.mimeType : "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    // A received file can never run scripts in our site
    "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
  };

  const data = Buffer.from(file.data);
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : data.length - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : data.length - 1;
    start = Math.max(0, start);
    end = Math.min(end, data.length - 1);
    if (start > end) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${data.length}` } });
    }
    return new NextResponse(new Uint8Array(data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new NextResponse(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
}
