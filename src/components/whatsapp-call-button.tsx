"use client";
import { PhoneIcon } from "@/components/icons";
import { useState } from "react";
import { logWhatsAppOpened } from "@/app/(dashboard)/lead-actions";

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / non-HTTPS: fall back to a hidden textarea
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Links that open a chat with `digits` (country code, no +). */
export function whatsappLinks(digits: string) {
  const d = digits.replace(/\D/g, "");
  return {
    app: `whatsapp://send?phone=${d}`, // WhatsApp desktop app on Windows/Mac (and the phone app)
    web: `https://web.whatsapp.com/send?phone=${d}`, // WhatsApp Web in the browser
    mobile: `https://wa.me/${d}`, // phones: opens the WhatsApp app
  };
}

const isPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Opens a link the way a normal click would (works for whatsapp:// too). */
function open(href: string, newTab = false) {
  const a = document.createElement("a");
  a.href = href;
  if (newTab) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Opens the client's chat in the WhatsApp app on this computer (or phone) so the agent can call,
 * copies a short summary of the lead, and keeps the summary on screen while they talk.
 */
export function WhatsAppCallButton({
  leadId,
  phone,
  summary,
  callFrom,
  compact = false,
}: {
  leadId: string;
  /** The client's WhatsApp number, digits with country code */
  phone: string;
  summary: string;
  /** e.g. "Velvet Sky Immigration · +92 302 1449606": the brand WhatsApp the team should call from */
  callFrom?: string | null;
  compact?: boolean;
}) {
  const [open_, setOpen] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const links = whatsappLinks(phone);

  const go = async () => {
    // Copy first: once WhatsApp opens, this page loses focus and copying is no longer allowed.
    setCopied(await copy(summary));
    setOpen(true);
    open(isPhone() ? links.mobile : links.app);
    logWhatsAppOpened(leadId).catch(() => {});
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={go}
        className={`btn tone-wa ${compact ? "btn-sm" : "btn-pill"}`}
        title={`Open this chat in the WhatsApp app to call the client${callFrom ? ` (call from ${callFrom})` : ""}. A summary is copied for you.`}
      >
        <PhoneIcon className="h-4 w-4" />
        WhatsApp
      </button>
      {open_ && (
        <div
          className="animate-pop-in absolute right-0 top-full z-30 mt-1 w-80 rounded-lg border border-slate-200 bg-panel p-3 text-left shadow-xl"
          role="dialog"
          aria-label="Call summary"
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="text-sm font-semibold">Call summary</span>
            <button type="button" className="text-xs text-slate-500 hover:text-slate-800" onClick={() => setOpen(false)}>Close</button>
          </div>
          {callFrom && (
            <p className="mb-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900" data-testid="call-from">
              📱 Call from <b>{callFrom}</b>. Make sure the WhatsApp that opens is logged in to this business number, not your personal one.
            </p>
          )}
          <p className="mb-1 text-xs text-slate-600">
            WhatsApp should open on this computer with the client&apos;s chat. Tap the 📞 call icon there.
          </p>
          <p className={`mb-2 text-xs ${copied ? "text-emerald-700" : "text-amber-700"}`} role="status">
            {copied ? "Summary copied." : "Couldn't copy automatically: select the text below."}
          </p>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-xs text-slate-700" data-testid="call-summary">
            {summary}
          </pre>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={async () => setCopied(await copy(summary))}>Copy again</button>
            <a className="btn btn-sm" href={links.app} data-testid="open-whatsapp-app">Open WhatsApp app</a>
            <a className="btn btn-sm" href={links.web} target="_blank" rel="noopener noreferrer" data-testid="open-whatsapp-web">
              Use WhatsApp Web
            </a>
          </div>
          <p className="mt-2 text-tiny text-slate-400">
            Nothing opened? Install{" "}
            <a className="text-sky-700 hover:underline" href="https://www.whatsapp.com/download" target="_blank" rel="noopener noreferrer">
              WhatsApp for Windows/Mac
            </a>
            , or use WhatsApp Web.
          </p>
        </div>
      )}
    </div>
  );
}
