"use client";
// Chat transfer UI: the "↗ Transfer" picker in the chat header, and the notice shown in the
// conversation after a transfer (reminder of the new number, open-in-WhatsApp button, QR code).
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import QRCode from "qrcode";
import { ArrowUpRightIcon, CloseIcon } from "@/components/icons";
import { whatsappLinks } from "@/components/whatsapp-call-button";
import { transferChat, type ActionState } from "../../lead-actions";
import { QUEUE_CHANGED } from "../queue-panel";

export type TransferOption = { id: string; number: string; display: string; label: string | null; owner: string; mine: boolean };

export function TransferButton({ leadId, options, current }: { leadId: string; options: TransferOption[]; current: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(options.find((o) => o.mine)?.id ?? options[0]?.id ?? "");
  const [msg, setMsg] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const owners = [...new Set(options.map((o) => o.owner))];

  return (
    <div className="relative">
      <button
        type="button"
        className="btn btn-pill tone-wa"
        onClick={() => {
          setOpen((o) => !o);
          setMsg({});
        }}
        aria-expanded={open}
        title="Move this chat to a team WhatsApp number"
      >
        <ArrowUpRightIcon className="h-4 w-4" />
        Transfer
      </button>
      {open && (
        <div className="animate-pop-in absolute right-0 top-full z-30 mt-1 w-80 rounded-xl border border-line bg-panel p-3 text-left shadow-2xl" role="dialog" aria-label="Transfer chat">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">Transfer this chat</span>
            <button type="button" className="text-ink-2 hover:text-ink" onClick={() => setOpen(false)} aria-label="Close"><CloseIcon className="h-4 w-4" /></button>
          </div>
          {options.length === 0 ? (
            <p className="text-sm text-ink-2">You have no transfer numbers yet. Ask an admin to add one on the Team page.</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-ink-2">
                The client gets a WhatsApp message with the new number and a tap-to-chat link. The bot stops and the lead is marked
                <b> Transferred</b>.
              </p>
              <div className="max-h-56 space-y-2 overflow-y-auto" role="radiogroup" aria-label="Transfer to">
                {owners.map((owner) => (
                  <div key={owner}>
                    {owners.length > 1 && <div className="label">{owner}</div>}
                    {options.filter((o) => o.owner === owner).map((o) => (
                      <label key={o.id} className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${picked === o.id ? "bg-panel-3" : "hover:bg-panel-2"}`}>
                        <input type="radio" name="transferTo" value={o.id} checked={picked === o.id} onChange={() => setPicked(o.id)} />
                        <span className="text-ink">{o.display}</span>
                        {o.label && <span className="text-xs text-ink-2">{o.label}</span>}
                        {current === o.number && <span className="ml-auto text-tiny text-emerald-700">current</span>}
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn-primary mt-3 w-full"
                disabled={pending || !picked}
                aria-busy={pending}
                onClick={() =>
                  start(async () => {
                    const r = await transferChat(leadId, picked);
                    setMsg(r);
                    if (r.ok) {
                      window.dispatchEvent(new Event(QUEUE_CHANGED));
                      router.refresh();
                    }
                  })
                }
              >
                {pending ? "Transferring…" : "Transfer chat"}
              </button>
            </>
          )}
          {msg.error && <p className="mt-2 text-sm text-red-700" role="alert">{msg.error}</p>}
          {msg.ok && <p className="mt-2 text-sm text-emerald-700" role="status">{msg.ok}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Shown in the conversation where the chat was transferred. The latest one also has the
 * "continue from this number" reminder, the open-in-WhatsApp button and the QR code.
 */
export function TransferNotice({
  to, by, when, clientPhone, latest, clientTold,
}: {
  to: string; by: string; when: string; clientPhone: string; latest: boolean; clientTold: boolean;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const links = whatsappLinks(clientPhone);
  useEffect(() => {
    if (!showQr || qr) return;
    // Scanning opens wa.me/<client> on the phone that has the transfer number
    QRCode.toDataURL(links.mobile, { margin: 1, width: 220, color: { dark: "#111b21", light: "#ffffff" } }).then(setQr).catch(() => setQr(null));
  }, [showQr, qr, links.mobile]);

  return (
    <div className="my-3 flex justify-center" data-testid="transfer-notice">
      <div className={`w-full max-w-md rounded-xl border px-4 py-3 text-center text-sm ${latest ? "border-emerald-300 bg-emerald-50" : "border-line bg-panel-2"}`}>
        <div className="font-medium text-ink">↗ Chat transferred to {to}</div>
        <div className="text-xs text-ink-2">{by} · {when}{clientTold ? " · client was sent the new number" : " · client was NOT told"}</div>
        {latest && (
          <>
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="note">
              ⚠️ Continue this chat from <b>{to}</b>. Make sure the WhatsApp you open is logged in to this number.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <a href={links.app} className="btn-primary btn-sm" data-testid="open-transfer-chat">Open chat in WhatsApp</a>
              <button type="button" className="btn btn-sm" onClick={() => setShowQr((s) => !s)} aria-expanded={showQr}>
                {showQr ? "Hide QR code" : "Show QR code"}
              </button>
            </div>
            {showQr && (
              <div className="mt-3 flex flex-col items-center gap-1">
                {qr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt={`QR code to open the chat with ${clientPhone}`} className="h-44 w-44 rounded-lg bg-white p-1" data-testid="transfer-qr" />
                ) : (
                  <span className="text-xs text-ink-2">Making QR code…</span>
                )}
                <span className="text-tiny text-ink-2">Scan with the phone that has {to}: the client&apos;s chat opens there.</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
