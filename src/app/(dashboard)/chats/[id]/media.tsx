"use client";
// How photos, videos, voice notes and documents look inside a chat bubble.
import { useEffect, useRef, useState } from "react";
import { CloseIcon, DocIcon, DownloadIcon, MicIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { formatSize } from "@/lib/media/types";

export type MediaInfo = {
  id: string;
  kind: string;
  mimeType: string;
  fileName: string | null;
  size: number;
  voice: boolean;
};

const src = (id: string, download = false) => `/api/media/${id}${download ? "?download=1" : ""}`;

export function MediaContent({ media, out, avatar }: { media: MediaInfo; out: boolean; avatar: React.ReactNode }) {
  switch (media.kind) {
    case "image":
      return <ImageView media={media} />;
    case "sticker":
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={src(media.id)} alt="Sticker" className="h-32 w-32 object-contain" loading="lazy" />;
    case "video":
      return (
        <video
          src={src(media.id)}
          controls
          preload="metadata"
          className="max-h-80 w-full max-w-[330px] rounded-md bg-black"
          data-testid="media-video"
        />
      );
    case "audio":
      return <AudioPlayer media={media} out={out} avatar={avatar} />;
    default:
      return <DocumentCard media={media} out={out} />;
  }
}

function ImageView({ media }: { media: MediaInfo }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block overflow-hidden rounded-md" aria-label="Open photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src(media.id)}
          alt={media.fileName ?? "Photo"}
          className="max-h-80 w-full max-w-[330px] object-cover"
          loading="lazy"
          data-testid="media-image"
        />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0b141a]/95" role="dialog" aria-label="Photo">
          <div className="flex justify-end gap-1 p-3">
            <a href={src(media.id, true)} className="icon-btn" aria-label="Download photo" title="Download">
              <DownloadIcon />
            </a>
            <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close photo" title="Close">
              <CloseIcon />
            </button>
          </div>
          <button type="button" className="flex min-h-0 flex-1 items-center justify-center p-6" onClick={() => setOpen(false)} aria-label="Close photo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src(media.id)} alt={media.fileName ?? "Photo"} className="max-h-full max-w-full object-contain" />
          </button>
        </div>
      )}
    </>
  );
}

const mmss = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

/** WhatsApp-style voice note / audio player: play button, progress bar, time. */
function AudioPlayer({ media, out, avatar }: { media: MediaInfo; out: boolean; avatar: React.ReactNode }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setFailed(true));
    else a.pause();
  };
  const pct = duration ? (time / duration) * 100 : 0;

  return (
    <div className="flex w-[280px] max-w-full items-center gap-3 py-1" data-testid={media.voice ? "media-voice" : "media-audio"}>
      {media.voice ? (
        <div className="relative shrink-0">
          {avatar}
          <MicIcon className={`absolute -bottom-1 -right-1 h-4 w-4 ${out ? "text-tick-read" : "text-wa"}`} />
        </div>
      ) : (
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f59e0b] text-white" aria-hidden="true">🎵</div>
      )}
      <button type="button" onClick={toggle} className="shrink-0 text-ink-2 hover:text-ink" aria-label={playing ? "Pause" : "Play"}>
        {playing ? <PauseIcon className="h-7 w-7" /> : <PlayIcon className="h-7 w-7" />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={time}
          onChange={(e) => {
            const a = ref.current;
            if (a) a.currentTime = Number(e.target.value);
          }}
          className="h-1 w-full cursor-pointer accent-[#53bdeb]"
          aria-label="Position"
          style={{ background: `linear-gradient(to right, #53bdeb ${pct}%, #8696a0 ${pct}%)` }}
        />
        <div className="mt-1 text-tiny text-ink-2">
          {failed ? "Can't play here. Download it instead." : mmss(playing || time ? time : duration)}
          {!media.voice && media.fileName && <span> · {media.fileName}</span>}
        </div>
      </div>
      <audio
        ref={ref}
        src={src(media.id)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setTime(0);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
          else {
            // Recorded OGG/WebM files often don't state their length: seek to the end once to find it.
            const a = e.currentTarget;
            const fix = () => {
              a.removeEventListener("timeupdate", fix);
              setDuration(a.duration);
              a.currentTime = 0;
            };
            a.addEventListener("timeupdate", fix);
            a.currentTime = 1e7;
          }
        }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

const DOC_COLOR: Record<string, string> = { pdf: "#f15c6d", doc: "#53bdeb", docx: "#53bdeb", xls: "#00a884", xlsx: "#00a884", ppt: "#f59e0b", pptx: "#f59e0b" };

function DocumentCard({ media, out }: { media: MediaInfo; out: boolean }) {
  const name = media.fileName ?? "Document";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : media.mimeType.split("/").pop()!.slice(0, 4);
  return (
    <a
      href={src(media.id, true)}
      className={`flex w-[280px] max-w-full items-center gap-3 rounded-md p-2.5 ${out ? "bg-[#025144] hover:bg-[#03493d]" : "bg-[#1a252c] hover:bg-[#17212a]"}`}
      title={`Download ${name}`}
      data-testid="media-document"
    >
      <div className="relative shrink-0" style={{ color: DOC_COLOR[ext] ?? "#8696a0" }}>
        <DocIcon className="h-9 w-9" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-ink">{name}</div>
        <div className="text-tiny uppercase text-ink-2">
          {ext} · {formatSize(media.size)}
        </div>
      </div>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink-2/40 text-ink-2">
        <DownloadIcon className="h-4 w-4" />
      </span>
    </a>
  );
}
