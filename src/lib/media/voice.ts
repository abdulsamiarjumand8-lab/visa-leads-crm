// WhatsApp only shows audio as a voice note when it's OGG with the Opus codec (mono).
// Chrome and Edge record WebM, Safari records MP4, so recordings are converted here with ffmpeg.

import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

export async function toVoiceNote(input: Buffer): Promise<Buffer> {
  if (!ffmpegPath) throw new Error("ffmpeg is not available on this server");
  return new Promise((resolve, reject) => {
    const ff = spawn(ffmpegPath as string, [
      "-hide_banner", "-loglevel", "error",
      "-i", "pipe:0",
      "-vn", "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "32k", "-application", "voip",
      "-f", "ogg", "pipe:1",
    ]);
    const out: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => ff.kill("SIGKILL"), 60_000);
    ff.stdout.on("data", (c: Buffer) => out.push(c));
    ff.stderr.on("data", (c: Buffer) => (err += c.toString()));
    ff.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    ff.on("close", (code) => {
      clearTimeout(timer);
      const data = Buffer.concat(out);
      if (code === 0 && data.length > 0) resolve(data);
      else reject(new Error(`Could not convert the recording${err ? `: ${err.trim().split("\n").pop()}` : ""}`));
    });
    ff.stdin.on("error", () => {}); // ffmpeg may close stdin early on bad input; reported via "close"
    ff.stdin.end(input);
  });
}
