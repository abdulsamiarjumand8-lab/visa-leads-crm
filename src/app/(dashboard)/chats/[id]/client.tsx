"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { CheckIcon, CloseIcon, DocIcon, InfoIcon, MicIcon, PaperclipIcon, PhotoIcon, SendIcon, TrashIcon } from "@/components/icons";
import { STATUS_LABEL, TIMELINE_LABEL, VISA_LABEL } from "@/lib/labels";
import { ACCEPT_FILES, formatSize } from "@/lib/media/types";
import { QUEUE_CHANGED } from "../queue-panel";
import {
  askBotStep,
  changeStatus,
  deleteLeadData,
  heartbeat,
  leaveChat,
  markQueueDone,
  sendMedia,
  sendReply,
  sendTemplate,
  translateReply,
  updateProfile,
  type ActionState,
} from "../../lead-actions";

/**
 * Keeps the open chat live: re-fetches the conversation every few seconds (typed text is kept),
 * and tells everyone else "I'm working on this chat" while it is open.
 */
export function LiveChat({ leadId, seconds = 4 }: { leadId: string; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);

  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === "visible") heartbeat(leadId).catch(() => {});
    };
    beat();
    const t = setInterval(beat, 20_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", beat);
      leaveChat(leadId).catch(() => {});
    };
  }, [leadId]);
  return null;
}

/** Scrolls the conversation to the newest message on open and when a new one arrives. */
export function ScrollToBottom({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const end = ref.current;
    if (!end) return;
    const box = end.parentElement;
    const toEnd = () => box && (box.scrollTop = box.scrollHeight);
    toEnd();
    if (!box) return;
    // Photos and videos load after this and make the chat taller. Keep following the bottom,
    // unless the agent has scrolled up to read older messages.
    let stick = true;
    const onScroll = () => (stick = box.scrollHeight - box.scrollTop - box.clientHeight < 120);
    const onLoad = () => stick && toEnd();
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("load", onLoad, true); // <img>/<video> load events, caught while they travel down
    box.addEventListener("loadedmetadata", onLoad, true);
    return () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("load", onLoad, true);
      box.removeEventListener("loadedmetadata", onLoad, true);
    };
  }, [count]);
  return <div ref={ref} />;
}

/** Status dropdown in the chat header: changes as soon as a new status is picked. */
export function StatusSelect({ leadId, status }: { leadId: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form>
      <select
        name="status"
        defaultValue={status}
        key={status}
        disabled={pending}
        onChange={(e) => {
          const fd = new FormData();
          fd.set("status", e.currentTarget.value);
          start(async () => {
            await changeStatus(leadId, fd);
            window.dispatchEvent(new Event(QUEUE_CHANGED)); // queue panel shows the new status at once
            router.refresh();
          });
        }}
        className="input w-auto cursor-pointer rounded-full py-1.5 pl-3.5 pr-8 text-xs font-medium"
        aria-label="Change status"
        aria-busy={pending}
      >
        {Object.entries(STATUS_LABEL)
          // "Transferred" is set by the Transfer button, not picked by hand
          .filter(([k]) => k !== "TRANSFERRED" || status === "TRANSFERRED")
          .map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
      </select>
    </form>
  );
}

/** "Done" for a lead in the agent's queue. The status must be changed from New first. */
export function QueueDoneButton({ leadId }: { leadId: string }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="relative">
      <button
        type="button"
        className="btn-primary btn-pill"
        aria-busy={pending}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await markQueueDone(leadId);
            setError(r.error ?? "");
            window.dispatchEvent(new Event(QUEUE_CHANGED));
            router.refresh();
          })
        }
      >
        <CheckIcon className="h-4 w-4" />
        Done
      </button>
      {error && (
        <p className="animate-pop-in absolute right-0 top-full z-30 mt-1 w-64 rounded-md bg-red-50 p-2 text-xs text-red-700 shadow" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Make the bot (re)ask one script step now, e.g. "ask for city again". Also hands the chat back to the bot. */
export function AskStepControl({ leadId, steps }: { leadId: string; steps: { key: string; label: string }[] }) {
  const [key, setKey] = useState(steps[0]?.key ?? "");
  const [msg, setMsg] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  if (steps.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <select className="input" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Bot step to ask">
          {steps.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn whitespace-nowrap"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMsg(await askBotStep(leadId, key));
              router.refresh();
            })
          }
        >
          🤖 Ask now
        </button>
      </div>
      <Status state={msg} />
    </div>
  );
}

/** "Details" button + slide-in side panel with lead info, notes, tasks, delete. */
export function DetailsPanel({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <InfoIcon className="h-4 w-4" />
        Details
      </button>
      {open && (
        <div className="animate-panel-in absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-slate-200 bg-panel shadow-xl" role="dialog" aria-label="Lead details">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <span className="text-base font-semibold">Lead details</span>
            <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Close</button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
        </div>
      )}
    </>
  );
}

function Status({ state }: { state: ActionState }) {
  if (state.error) return <p className="text-sm text-red-600" role="alert">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-emerald-700" role="status">{state.ok}</p>;
  return null;
}

/**
 * WhatsApp-style message bar: 📎 attach (photo, video, document) with a preview and caption,
 * text box (Enter sends, Shift+Enter new line), and 🎤 voice recording when the box is empty.
 */
export function ReplyBox({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(sendReply.bind(null, leadId), {});
  const ref = useRef<HTMLFormElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [hasText, setHasText] = useState(false);
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [mediaError, setMediaError] = useState("");
  const [sendingMedia, startMedia] = useTransition();
  const photoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  // 🌐 Translate: the agent's own words before translating, so Undo can put them back
  const [original, setOriginal] = useState<string | null>(null);
  const [translateError, setTranslateError] = useState("");
  const [translating, startTranslate] = useTransition();

  /** Puts text in the box the same way typing would (resizes it, shows send/mic correctly). */
  const setBoxText = (value: string) => {
    const ta = textRef.current;
    if (!ta) return;
    ta.value = value;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
  };

  const translate = () => {
    const draft = textRef.current?.value ?? "";
    if (!draft.trim() || translating) return;
    setTranslateError("");
    startTranslate(async () => {
      const r = await translateReply(leadId, draft);
      if (r.error || !r.text) {
        setTranslateError(r.error ?? "Translation failed. Please try again.");
        return;
      }
      setBoxText(r.text);
      setOriginal(draft);
    });
  };

  useEffect(() => {
    if (state.ok) {
      ref.current?.reset();
      setHasText(false);
      setOriginal(null);
      setTranslateError("");
      if (textRef.current) textRef.current.style.height = "auto";
    }
  }, [state]);
  useEffect(() => () => {
    if (picked) URL.revokeObjectURL(picked.url);
  }, [picked]);

  const pick = (f: File | undefined) => {
    setMenu(false);
    setMediaError("");
    if (f) setPicked({ file: f, url: URL.createObjectURL(f) });
  };

  const upload = (fd: FormData, after?: () => void) =>
    startMedia(async () => {
      const r = await sendMedia(leadId, {}, fd);
      if (r.error) setMediaError(r.error);
      else {
        setMediaError("");
        after?.();
        router.refresh();
      }
    });

  const error = mediaError || translateError || state.error;

  return (
    <div className="relative">
      {picked && (
        <FilePreview
          file={picked.file}
          url={picked.url}
          sending={sendingMedia}
          error={mediaError}
          onCancel={() => {
            setPicked(null);
            setMediaError("");
          }}
          onSend={(caption) => {
            const fd = new FormData();
            fd.set("file", picked.file);
            fd.set("caption", caption);
            upload(fd, () => setPicked(null));
          }}
        />
      )}

      {error && !picked && (
        <p className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>
      )}

      <form ref={ref} action={action} className="flex items-end gap-1.5">
        <div className="relative">
          <button
            type="button"
            className={`icon-btn ${menu ? "rotate-45 bg-panel-3 text-ink" : ""} transition-transform`}
            onClick={() => setMenu((m) => !m)}
            aria-label="Attach"
            aria-expanded={menu}
            title="Attach a photo, video or document"
          >
            <PaperclipIcon className="h-6 w-6" />
          </button>
          {menu && (
            <div className="animate-pop-in absolute bottom-12 left-0 z-30 w-56 rounded-xl bg-[#233138] py-2 shadow-2xl" role="menu">
              <button type="button" role="menuitem" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-ink hover:bg-panel-3" onClick={() => docInput.current?.click()}>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7f66ff] text-white"><DocIcon className="h-4 w-4" /></span>
                Document
              </button>
              <button type="button" role="menuitem" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-ink hover:bg-panel-3" onClick={() => photoInput.current?.click()}>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#007bfc] text-white"><PhotoIcon className="h-4 w-4" /></span>
                Photos and videos
              </button>
            </div>
          )}
          <input ref={photoInput} type="file" hidden accept="image/jpeg,image/png,video/mp4,video/3gpp" aria-label="Choose photo or video" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={docInput} type="file" hidden accept={ACCEPT_FILES} aria-label="Choose document" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>

        <VoiceRecorder
          busy={sendingMedia}
          onSend={(blob, ext) => {
            const fd = new FormData();
            fd.set("file", new File([blob], `voice.${ext}`, { type: blob.type }));
            fd.set("voice", "1");
            upload(fd);
          }}
        >
          <textarea
            ref={textRef}
            name="text"
            rows={1}
            className="input max-h-40 min-h-[42px] flex-1 resize-none py-2.5"
            placeholder="Type a message"
            aria-label="Reply"
            maxLength={4096}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (e.currentTarget.value.trim()) ref.current?.requestSubmit();
              }
            }}
            onInput={(e) => {
              const t = e.currentTarget;
              setHasText(t.value.trim().length > 0);
              if (translateError) setTranslateError("");
              t.style.height = "auto";
              t.style.height = `${t.scrollHeight}px`;
            }}
          />
          {hasText ? (
            <button
              type="button"
              className="icon-btn text-ink-2 hover:text-wa disabled:opacity-50"
              onClick={translate}
              disabled={translating || pending}
              aria-label="Translate to English"
              title="Translate to English (Roman Urdu / Hindi → English). Nothing is sent."
              data-testid="translate-reply"
            >
              <span className={`text-xl leading-none ${translating ? "animate-pulse" : ""}`} aria-hidden>🌐</span>
            </button>
          ) : null}
          {hasText ? (
            <button className="icon-btn text-ink-2 hover:text-wa" type="submit" disabled={pending} aria-label="Send reply" title="Send">
              <SendIcon className="h-6 w-6" />
            </button>
          ) : null}
        </VoiceRecorder>
      </form>
      <p className="mt-1 flex items-center gap-2 px-1 text-tiny text-ink-2">
        <span>
          {sendingMedia
            ? "Sending…"
            : translating
              ? "Translating…"
              : original !== null
                ? "Translated. Check it, then send."
                : "Your reply pauses the bot for this chat. Never promise a visa."}
        </span>
        {original !== null && !translating && (
          <button
            type="button"
            className="font-medium text-wa hover:underline"
            onClick={() => {
              setBoxText(original);
              setOriginal(null);
            }}
            data-testid="translate-undo"
          >
            Undo
          </button>
        )}
      </p>
    </div>
  );
}

/** Full-width preview of a chosen file with a caption box, like WhatsApp's send screen. */
function FilePreview({
  file, url, sending, error, onCancel, onSend,
}: {
  file: File; url: string; sending: boolean; error: string; onCancel: () => void; onSend: (caption: string) => void;
}) {
  const [caption, setCaption] = useState("");
  const isImage = /^image\/(jpeg|png)$/.test(file.type);
  const isVideo = /^video\//.test(file.type);
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-panel md:absolute md:inset-auto md:bottom-full md:left-0 md:right-0 md:mb-2 md:h-[min(70vh,560px)] md:rounded-xl md:shadow-2xl" role="dialog" aria-label="Send file">
      <div className="flex items-center gap-2 bg-panel-2 px-3 py-2 md:rounded-t-xl">
        <button type="button" className="icon-btn" onClick={onCancel} aria-label="Cancel" title="Cancel"><CloseIcon /></button>
        <span className="truncate text-sm text-ink">{file.name}</span>
        <span className="ml-auto shrink-0 text-xs text-ink-2">{formatSize(file.size)}</span>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-canvas p-4">
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Preview" className="max-h-full max-w-full rounded object-contain" />
        ) : isVideo ? (
          <video src={url} controls className="max-h-full max-w-full rounded" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-ink-2">
            <DocIcon className="h-16 w-16" />
            <span className="text-sm">{file.name}</span>
            <span className="text-xs">{file.type || "Unknown type"} · {formatSize(file.size)}</span>
          </div>
        )}
      </div>
      {error && <p className="bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <form
        className="flex items-center gap-2 bg-panel-2 p-3 md:rounded-b-xl"
        onSubmit={(e) => {
          e.preventDefault();
          onSend(caption.trim());
        }}
      >
        <input
          autoFocus
          className="input flex-1"
          placeholder={/^audio\//.test(file.type) ? "Audio files can't have a caption" : "Add a caption"}
          disabled={/^audio\//.test(file.type)}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          maxLength={1024}
          aria-label="Caption"
        />
        <button type="submit" disabled={sending} className="flex h-12 w-12 items-center justify-center rounded-full bg-wa text-panel hover:bg-wa-hover disabled:opacity-60" aria-label="Send file" title="Send">
          {sending ? "…" : <SendIcon className="h-6 w-6" />}
        </button>
      </form>
    </div>
  );
}

/**
 * Shows its children (text box + send button) normally; when the text box is empty a 🎤 button
 * appears. While recording, the bar turns into: 🗑 cancel · ● timer · ➤ send.
 */
function VoiceRecorder({
  busy, onSend, children,
}: {
  busy: boolean; onSend: (blob: Blob, ext: string) => void; children: React.ReactNode;
}) {
  const [rec, setRec] = useState<{ recorder: MediaRecorder; stream: MediaStream; started: number } | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const chunks = useRef<Blob[]>([]);
  const keep = useRef(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(true);

  // Watch the text box so the mic shows only when there is nothing to send
  useEffect(() => {
    const ta = hostRef.current?.querySelector("textarea");
    if (!ta) return;
    const update = () => setEmpty(!ta.value.trim());
    update();
    ta.addEventListener("input", update);
    const form = ta.form;
    const onReset = () => setTimeout(update);
    form?.addEventListener("reset", onReset);
    return () => {
      ta.removeEventListener("input", update);
      form?.removeEventListener("reset", onReset);
    };
  }, [rec]);

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - rec.started) / 1000)), 250);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => () => rec?.stream.getTracks().forEach((t) => t.stop()), [rec]);

  const start = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser can't record audio. Use Chrome or Edge.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      keep.current = false;
      recorder.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (keep.current && chunks.current.length) {
          const blob = new Blob(chunks.current, { type: recorder.mimeType || "audio/webm" });
          const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
          onSend(blob, ext);
        }
      };
      recorder.start();
      setSeconds(0);
      setRec({ recorder, stream, started: Date.now() });
    } catch {
      setError("Microphone access was blocked. Allow the microphone for this site in the browser's address bar.");
    }
  };
  const stop = (send: boolean) => {
    if (!rec) return;
    keep.current = send;
    rec.recorder.stop();
    setRec(null);
  };

  if (rec) {
    return (
      <div className="flex flex-1 items-center justify-end gap-3 py-1" data-testid="recording-bar">
        <button type="button" className="icon-btn" onClick={() => stop(false)} aria-label="Delete recording" title="Delete">
          <TrashIcon />
        </button>
        <span className="flex items-center gap-2 text-sm text-ink" aria-live="polite">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
        <button type="button" onClick={() => stop(true)} className="flex h-11 w-11 items-center justify-center rounded-full bg-wa text-panel hover:bg-wa-hover" aria-label="Send voice message" title="Send">
          <SendIcon className="h-5 w-5" />
        </button>
      </div>
    );
  }
  return (
    <div ref={hostRef} className="flex flex-1 flex-col">
      {error && <p className="mb-1 text-xs text-red-700" role="alert">{error}</p>}
      <div className="flex items-end gap-1.5">
        {children}
        {empty && (
          <button type="button" className="icon-btn" onClick={start} disabled={busy} aria-label="Record voice message" title="Record a voice message">
            <MicIcon className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}

type Tpl = { id: string; name: string; preview: string; paramCount: number };

export function TemplateBox({ leadId, templates }: { leadId: string; templates: Tpl[] }) {
  const [state, action, pending] = useActionState(sendTemplate.bind(null, leadId), {});
  const [selected, setSelected] = useState<Tpl | undefined>(templates[0]);
  if (templates.length === 0) {
    return <p className="text-sm text-slate-500">The 24-hour window is closed and no templates are set up. An admin can add approved templates under Templates.</p>;
  }
  return (
    <form action={action} className="space-y-2">
      <p className="text-sm text-slate-600">The customer hasn&apos;t messaged in 24 hours, so only a Meta-approved template can be sent.</p>
      <select
        name="templateId"
        className="input"
        aria-label="Template"
        value={selected?.id}
        onChange={(e) => setSelected(templates.find((t) => t.id === e.target.value))}
      >
        {templates.map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      {selected && <p className="rounded-md bg-slate-50 p-2 text-sm text-slate-600">{selected.preview}</p>}
      {selected &&
        Array.from({ length: selected.paramCount }, (_, i) => (
          <input key={`${selected.id}-${i}`} name={`p${i + 1}`} className="input" placeholder={`Value for {{${i + 1}}}`} aria-label={`Template value ${i + 1}`} />
        ))}
      <div className="flex items-center justify-between">
        <Status state={state} />
        <button className="btn-primary ml-auto" type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send template"}
        </button>
      </div>
    </form>
  );
}

export function ProfileForm({
  leadId,
  initial,
}: {
  leadId: string;
  initial: { name: string; city: string; visaType: string; timeline: string; tags: string; nextFollowUpAt: string };
}) {
  const [state, action, pending] = useActionState(updateProfile.bind(null, leadId), {});
  return (
    <form action={action} className="space-y-2 text-sm">
      <input name="name" defaultValue={initial.name} className="input" placeholder="Name" aria-label="Name" />
      <input name="city" defaultValue={initial.city} className="input" placeholder="City" aria-label="City" />
      <select name="visaType" defaultValue={initial.visaType} className="input" aria-label="Visa type">
        <option value="">Visa type…</option>
        {Object.entries(VISA_LABEL).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </select>
      <select name="timeline" defaultValue={initial.timeline} className="input" aria-label="Timeline">
        <option value="">Timeline…</option>
        {Object.entries(TIMELINE_LABEL).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </select>
      <input name="tags" defaultValue={initial.tags} className="input" placeholder="Tags, comma separated" aria-label="Tags" />
      <label className="block">
        <span className="label">Next follow-up (Pakistan time)</span>
        <input type="datetime-local" name="nextFollowUpAt" defaultValue={initial.nextFollowUpAt} className="input" />
      </label>
      <div className="flex items-center justify-between">
        <Status state={state} />
        <button className="btn ml-auto" type="submit" disabled={pending} aria-busy={pending}>Save details</button>
      </div>
    </form>
  );
}

export function DeleteLeadForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(deleteLeadData.bind(null, leadId), {});
  return (
    <form action={action} className="space-y-2">
      <input name="confirm" className="input" placeholder="Type DELETE to confirm" aria-label="Confirm delete" autoComplete="off" />
      <Status state={state} />
      <button className="btn-danger w-full" type="submit" disabled={pending} aria-busy={pending}>Delete permanently</button>
    </form>
  );
}
