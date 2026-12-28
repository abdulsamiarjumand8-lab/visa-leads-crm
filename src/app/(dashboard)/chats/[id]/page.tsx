import Link from "next/link";
import { notFound } from "next/navigation";
import { getLeadForUser, requireUser } from "@/lib/auth";
import { BackIcon, BotIcon, Ticks } from "@/components/icons";
import { mediaLabel } from "@/lib/media/types";
import { avatarColor } from "@/lib/avatar";
import { WhatsAppCallButton } from "@/components/whatsapp-call-button";
import { loadScript } from "@/lib/bot/load-script";
import { buildCallSummary, formatNumber } from "@/lib/leads/summary";
import { db } from "@/lib/db";
import { CHANNEL_LABEL, TIMELINE_LABEL, VISA_LABEL, fmtDateTime } from "@/lib/labels";
import { PRESENCE_WINDOW_MS } from "@/lib/leads/filters";
import { isQueueOn } from "@/lib/settings";
import { isWindowOpen, windowClosesAt } from "@/lib/leads/window";
import { addNote, assignAgent, completeTask, setBotPaused } from "../../lead-actions";
import {
  AskStepControl, DeleteLeadForm, DetailsPanel, LiveChat, ProfileForm, QueueDoneButton, ReplyBox, ScrollToBottom, StatusSelect, TemplateBox,
} from "./client";
import { MediaContent } from "./media";
import { countryOfNumber } from "@/lib/phone-country";
import { TransferButton, TransferNotice, type TransferOption } from "./transfer";

export const metadata = { title: "Chat · Visa Leads CRM" };

const TZ = "Asia/Karachi";
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const dayLabel = (d: Date) => {
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000));
  const k = dayKey(d);
  if (k === today) return "Today";
  if (k === yesterday) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" }).format(d);
};
const clock = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/** "Question?\n[Yes] [No]" (how buttons are stored) → the text and the button labels. */
function splitButtons(body: string): { text: string; buttons: string[] } {
  const lines = body.split("\n");
  const last = lines.at(-1)?.trim() ?? "";
  if (lines.length > 1 && /^(\[[^\]]+\]\s*)+$/.test(last)) {
    return { text: lines.slice(0, -1).join("\n"), buttons: [...last.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]) };
  }
  return { text: body, buttons: [] };
}
export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const lead = await getLeadForUser(user, id);
  if (!lead) notFound();

  const queueOn = await isQueueOn();
  const [messages, notes, tasks, agents, templates, touchpoints, workingBy, myQueueItem, script, transferNumbers, transfers] = await Promise.all([
    db.message.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: "asc" },
      include: {
        sentBy: { select: { name: true } },
        // Never load the file bytes here: the browser fetches them from /api/media/<id>
        media: { select: { id: true, kind: true, mimeType: true, fileName: true, size: true, voice: true } },
      },
      take: 1000,
    }),
    db.note.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } } } }),
    db.task.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" }, include: { assignedTo: { select: { name: true } } } }),
    db.user.findMany({
      where: { active: true, OR: [{ role: "ADMIN" }, { brands: { some: { brandId: lead.brandId } } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.messageTemplate.findMany({ where: { active: true, OR: [{ brandId: null }, { brandId: lead.brandId }] }, orderBy: { name: "asc" } }),
    db.touchpoint.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "asc" } }),
    lead.workingById && lead.workingById !== user.id && lead.workingAt && lead.workingAt.getTime() > Date.now() - PRESENCE_WINDOW_MS
      ? db.user.findUnique({ where: { id: lead.workingById }, select: { name: true } })
      : null,
    db.queueItem.findFirst({
      where: { leadId: lead.id, userId: user.id, doneAt: null, releasedAt: null },
      select: { id: true, user: { select: { queueAuto: true } } },
    }),
    loadScript(lead.brandId),
    // Agents transfer to the numbers given to them; admins can pick anyone's
    db.userTransferNumber.findMany({
      where: { user: { active: true }, ...(user.role === "ADMIN" ? {} : { userId: user.id }) },
      include: { user: { select: { name: true } }, number: true },
      orderBy: [{ user: { name: "asc" } }, { number: { createdAt: "asc" } }],
    }),
    db.chatTransfer.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: "asc" },
      include: { byUser: { select: { name: true } }, owner: { select: { name: true } } },
    }),
  ]);
  const transferOptions: TransferOption[] = transferNumbers.map((n) => ({
    id: `${n.numberId}:${n.userId}`,
    number: n.number.number,
    display: formatNumber(n.number.number),
    label: n.number.label,
    owner: n.user.name,
    mine: n.userId === user.id,
  }));
  const answers = (lead.answers ?? {}) as Record<string, string>;
  const callSummary = buildCallSummary({
    name: lead.name,
    profileName: lead.profileName,
    waNumber: lead.waNumber,
    brandName: lead.brand.name,
    brandNumber: lead.brand.waDisplayNumber,
    status: lead.status,
    visaType: lead.visaType,
    timeline: lead.timeline,
    city: lead.city,
    answers,
    callTime: tasks.find((t) => t.type === "CONSULTATION_CALLBACK" && !t.completedAt)?.preferredSlot,
    messages,
    lastNote: notes[0]?.body,
  });

  const windowOpen = isWindowOpen(lead.lastInboundAt);
  const minutesLeft = lead.lastInboundAt ? Math.round((lead.lastInboundAt.getTime() + 86_400_000 - Date.now()) / 60_000) : 0;
  const closesSoon =
    windowOpen && minutesLeft <= 120 && !lead.optedOut && !["CLIENT", "NOT_INTERESTED", "TRANSFERRED"].includes(lead.status);
  const isAdmin = user.role === "ADMIN";
  const name = lead.name ?? lead.profileName ?? `+${lead.waNumber}`;
  const country = countryOfNumber(lead.waNumber); // from the number's calling code (the SIM's country)
  const initials = name.startsWith("+") ? "#" : name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

  const avatar = (size: string) => (
    <div
      className={`flex ${size} shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white`}
      style={{ background: avatarColor(lead.id) }}
      aria-hidden="true"
    >
      {initials}
    </div>
  );

  const latestTransfer = transfers.at(-1);
  const notice = (t: (typeof transfers)[number]) => (
    <TransferNotice
      key={t.id}
      to={formatNumber(t.toNumber)}
      by={t.auto ? "Auto (bot)" : t.byUser?.name ? (t.owner && t.owner.name !== t.byUser.name ? `${t.byUser.name} → ${t.owner.name}` : t.byUser.name) : "Team"}
      when={`${dayLabel(t.createdAt)} ${clock(t.createdAt)}`}
      clientPhone={lead.waNumber}
      latest={t.id === latestTransfer?.id && lead.status === "TRANSFERRED"}
      clientTold={t.clientTold}
    />
  );

  let lastDay = "";
  let lastSide = "";
  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <LiveChat leadId={lead.id} />

      {/* Header */}
      <header className="flex flex-wrap items-center gap-2 bg-panel-2 px-3 py-2">
        <Link href="/chats" className="icon-btn md:hidden" aria-label="Back to chats"><BackIcon /></Link>
        {avatar("h-10 w-10")}
        {/* Name keeps at least ~18rem; when the row is too narrow the buttons move to a second line */}
        <div className="min-w-[min(18rem,60%)] flex-1 basis-72">
          <h1 className="truncate text-base font-semibold text-ink">
            <span data-testid="lead-name">{name}</span>
            {country && (
              <span className="ml-2 text-sm font-normal text-ink-2" title="Country of the WhatsApp number" data-testid="lead-country">
                {country.flag} {country.name}
              </span>
            )}
          </h1>
          <p className="truncate text-xs text-ink-2">
            {formatNumber(lead.waNumber)} · {lead.brand.name} · {CHANNEL_LABEL[lead.sourceChannel]}
            {lead.sourceDetail && ` (${lead.sourceDetail})`}
            {lead.status === "TRANSFERRED" && lead.transferNumber && (
              <span className="text-emerald-700" data-testid="transferred-to"> · ↗ on {formatNumber(lead.transferNumber)}</span>
            )}
          </p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2" data-testid="lead-status-control">
          <StatusSelect leadId={lead.id} status={lead.status} />
          {/* In Auto mode setting the status finishes the lead, so there's no Done button */}
          {myQueueItem && queueOn && !myQueueItem.user.queueAuto && <QueueDoneButton leadId={lead.id} />}
          {!lead.optedOut && <TransferButton leadId={lead.id} options={transferOptions} current={lead.transferNumber} />}
          {!lead.optedOut && <WhatsAppCallButton leadId={lead.id} phone={lead.waNumber} summary={callSummary} callFrom={lead.brand.waDisplayNumber ? `${lead.brand.name} · ${formatNumber(lead.brand.waDisplayNumber)}` : null} />}
          {!lead.optedOut && (
            <form action={setBotPaused.bind(null, lead.id, !lead.botPaused)}>
              <button
                className={`btn btn-pill ${lead.botPaused ? "tone-amber" : ""}`}
                type="submit"
                title={lead.botPaused ? "A person is handling this chat. Click to let the bot continue." : "Click to stop the bot and handle this chat yourself."}
              >
                <BotIcon className="h-4 w-4" />
                {lead.botPaused ? "Bot paused · Resume" : "Bot on · Pause"}
              </button>
            </form>
          )}
          <DetailsPanel>
            <section className="space-y-1 text-sm" aria-label="Profile">
              <dl className="grid grid-cols-3 gap-y-1">
                <dt className="text-slate-500">Visa</dt><dd className="col-span-2">{lead.visaType ? VISA_LABEL[lead.visaType] : "—"}</dd>
                <dt className="text-slate-500">Timeline</dt><dd className="col-span-2">{lead.timeline ? TIMELINE_LABEL[lead.timeline] : "—"}</dd>
                <dt className="text-slate-500">City</dt><dd className="col-span-2">{lead.city ?? "—"}</dd>
                <dt className="text-slate-500">WA name</dt><dd className="col-span-2">{lead.profileName ?? "—"}</dd>
                <dt className="text-slate-500">Source</dt>
                <dd className="col-span-2">{CHANNEL_LABEL[lead.sourceChannel]}{lead.campaignRef && ` · ${lead.campaignRef}`}</dd>
                <dt className="text-slate-500">First message</dt><dd className="col-span-2">{fmtDateTime(lead.createdAt)}</dd>
              </dl>
            </section>

            {Object.keys(answers).length > 0 && (
              <section className="text-sm" aria-label="Bot answers">
                <h2 className="label">Answers given to the bot</h2>
                <dl className="grid grid-cols-3 gap-y-1">
                  {Object.entries(answers).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-slate-500">{k}</dt>
                      <dd className="col-span-2 break-words">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {!lead.optedOut && (
              <section aria-label="Guide the bot">
                <h2 className="label">Guide the bot</h2>
                <p className="mb-1 text-xs text-slate-500">Hand the chat back to the bot and make it ask this now:</p>
                <AskStepControl leadId={lead.id} steps={script.map((s) => ({ key: s.key, label: s.label }))} />
              </section>
            )}

            <section aria-label="Assigned agent">
              <h2 className="label">Assigned agent</h2>
              <form action={assignAgent.bind(null, lead.id)} className="flex gap-2">
                <select name="agentId" defaultValue={lead.assignedAgentId ?? ""} className="input" aria-label="Assign agent"
                  disabled={!isAdmin && !!lead.assignedAgentId && lead.assignedAgentId !== user.id}>
                  <option value="">Not taken yet</option>
                  {(isAdmin ? agents : agents.filter((a) => a.id === user.id)).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                <button className="btn" type="submit">Save</button>
              </form>
            </section>

            <section aria-label="Edit details">
              <h2 className="label">Edit details</h2>
              <ProfileForm
                leadId={lead.id}
                initial={{
                  name: lead.name ?? "",
                  city: lead.city ?? "",
                  visaType: lead.visaType ?? "",
                  timeline: lead.timeline ?? "",
                  tags: lead.tags.join(", "),
                  nextFollowUpAt: lead.nextFollowUpAt
                    ? new Date(lead.nextFollowUpAt.getTime() + 5 * 3600_000).toISOString().slice(0, 16)
                    : "",
                }}
              />
            </section>

            <section aria-label="Tasks">
              <h2 className="label">Tasks</h2>
              {tasks.length === 0 && <p className="text-sm text-slate-400">No tasks.</p>}
              <ul className="space-y-2 text-sm">
                {tasks.map((t) => (
                  <li key={t.id} className="flex items-start justify-between gap-2">
                    <div className={t.completedAt ? "text-slate-400 line-through" : ""}>
                      {t.type === "CONSULTATION_CALLBACK" ? "📞 Consultation call" : "✋ Wants a person"}
                      {t.preferredSlot && ` · ${t.preferredSlot}`}
                      <div className="text-xs text-slate-400">{fmtDateTime(t.createdAt)} · {t.assignedTo?.name ?? "Not taken yet"}</div>
                    </div>
                    {!t.completedAt && (
                      <form action={completeTask.bind(null, lead.id, t.id)}>
                        <button className="btn btn-sm" type="submit">Done</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Notes">
              <h2 className="label">Team notes</h2>
              <form action={addNote.bind(null, lead.id)} className="mb-2 space-y-2">
                <textarea name="body" rows={2} className="input" placeholder="Add a note for the team" aria-label="Note" />
                <button className="btn" type="submit">Add note</button>
              </form>
              <ul className="space-y-2 text-sm">
                {notes.map((n) => (
                  <li key={n.id} className="rounded-md bg-slate-50 p-2">
                    <div className="whitespace-pre-wrap">{n.body}</div>
                    <div className="text-xs text-slate-400">{n.author?.name ?? "—"} · {fmtDateTime(n.createdAt)}</div>
                  </li>
                ))}
              </ul>
            </section>

            {touchpoints.length > 0 && (
              <section className="text-sm" aria-label="Touchpoints">
                <h2 className="label">Instagram / Facebook</h2>
                <ul className="space-y-1">
                  {touchpoints.map((t) => (
                    <li key={t.id}>{CHANNEL_LABEL[t.channel]} · {fmtDateTime(t.createdAt)}{t.text && <> · “{t.text}”</>}</li>
                  ))}
                </ul>
              </section>
            )}

            {isAdmin && (
              <section className="rounded-md border border-red-200 p-3" aria-label="Delete data">
                <h2 className="mb-1 text-sm font-semibold text-red-700">Delete this lead&apos;s data</h2>
                <p className="mb-2 text-xs text-slate-500">
                  For privacy requests. Permanently removes the lead, chat, notes, tasks and linked Instagram/Facebook records. This can&apos;t be undone.
                </p>
                <DeleteLeadForm leadId={lead.id} />
              </section>
            )}
          </DetailsPanel>
        </div>
      </header>

      {workingBy && (
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-800" role="status" data-testid="presence-warning">
          👁 {workingBy.name} also has this chat open right now. Check with them before replying.
        </div>
      )}

      {/* Conversation */}
      <div className="chat-wallpaper min-h-0 flex-1 overflow-y-auto px-3 py-3 md:px-[7%]" data-testid="conversation">
        {messages.length === 0 && <p className="text-center text-sm text-ink-2">No messages yet.</p>}
        {messages.map((m, mi) => {
          // Transfer notices sit in the timeline where they happened
          const notices = transfers.filter(
            (t) => t.createdAt <= m.createdAt && (mi === 0 || t.createdAt > messages[mi - 1].createdAt),
          );
          if (notices.length) lastSide = "";
          const k = dayKey(m.createdAt);
          const showDay = k !== lastDay;
          lastDay = k;
          const out = m.direction === "OUTBOUND";
          const bot = out && !m.sentByUserId;
          const side = showDay ? "" : out ? (bot ? "bot" : `u:${m.sentByUserId}`) : "in";
          const first = side !== lastSide; // first bubble of a group gets the tail and the sender label
          lastSide = out ? (bot ? "bot" : `u:${m.sentByUserId}`) : "in";

          const media = m.media;
          const defaultBodies = media
            ? [mediaLabel(media.kind, media.voice), `📄 ${media.fileName ?? ""}`, `[${media.kind}]`]
            : [];
          const mediaFailed = !media && !out && ["image", "video", "audio", "document", "sticker"].includes(m.type);
          const caption = media && defaultBodies.includes(m.body) ? "" : m.body;
          const { text, buttons } = splitButtons(caption);
          const bare = media && !caption && (media.kind === "image" || media.kind === "video" || media.kind === "sticker");
          return (
            <div key={m.id}>
              {showDay && (
                <div className="my-3 text-center">
                  <span className="rounded-lg bg-panel-2 px-3 py-1.5 text-xs uppercase text-ink-2 shadow">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              {notices.map(notice)}
              <div className={`flex ${out ? "justify-end" : "justify-start"} ${first ? "mt-2.5" : "mt-0.5"}`}>
                <div
                  className={`relative max-w-[85%] rounded-lg text-msg shadow md:max-w-[65%] ${
                    media && media.kind !== "audio" && media.kind !== "document" ? "p-1" : "px-2 pb-1.5 pt-1.5"
                  } ${out ? (bot ? "bg-[#0a4a3f]" : "bg-bubble-out") : "bg-bubble-in"} ${
                    first ? (out ? "rounded-tr-none" : "rounded-tl-none") : ""
                  }`}
                  data-testid={out ? (bot ? "bubble-bot" : "bubble-agent") : "bubble-lead"}
                >
                  {first && (
                    <svg
                      viewBox="0 0 8 13"
                      className={`absolute top-0 h-[13px] w-2 ${out ? "-right-2" : "-left-2 -scale-x-100"} ${out ? (bot ? "text-[#0a4a3f]" : "text-bubble-out") : "text-bubble-in"}`}
                      aria-hidden="true"
                    >
                      <path fill="currentColor" d="M0 0h8L1 11.5C.5 12.3 0 12 0 11z" />
                    </svg>
                  )}
                  {out && first && (
                    <div className={`px-1 pb-0.5 text-sm font-semibold ${bot ? "text-emerald-700" : "text-sky-700"}`}>
                      {bot ? "🤖 Bot" : m.sentBy?.name ?? "Team"}
                    </div>
                  )}
                  {media && <MediaContent media={media} out={out} avatar={avatar("h-11 w-11")} />}
                  {mediaFailed && (
                    <div className="px-1 italic text-ink-2" data-testid="media-missing">
                      {mediaLabel(m.type)} · not available
                    </div>
                  )}
                  {text && (
                    <div className={`whitespace-pre-wrap break-words text-ink ${media ? "px-1 pt-1" : "px-1"}`}>
                      {text}
                      {/* room for the time so it never overlaps the last line */}
                      <span className="inline-block w-[70px]" aria-hidden="true" />
                    </div>
                  )}
                  <div
                    className={`flex items-center justify-end gap-1 text-tiny ${
                      bare ? "absolute bottom-2 right-2.5 rounded-full bg-black/40 px-1.5 text-white" : "-mt-3.5 px-1 text-ink-2"
                    } ${!text && !bare ? "mt-0" : ""}`}
                  >
                    {clock(m.createdAt)}
                    {out && <Ticks status={m.status} />}
                  </div>
                  {m.error && (
                    <div className="px-1 text-tiny text-red-700">{out ? `Not sent: ${m.error}` : m.error}</div>
                  )}
                  {buttons.length > 0 && (
                    <div className="mt-1 grid gap-px overflow-hidden rounded-md border-t border-white/10">
                      {buttons.map((b) => (
                        <span key={b} className="bg-black/10 py-1.5 text-center text-sm text-tick-read">{b}</span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {transfers.filter((t) => !messages.length || t.createdAt > messages[messages.length - 1].createdAt).map(notice)}
        <ScrollToBottom count={messages.length + transfers.length} />
      </div>

      {/* Message box */}
      <footer className="bg-panel-2 px-3 py-2">
        {closesSoon && (
          <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status" data-testid="window-countdown">
            ⏳ {Math.floor(minutesLeft / 60)}h {String(minutesLeft % 60).padStart(2, "0")}m left before WhatsApp&apos;s 24-hour window closes.
            Reply now, or ↗ Transfer the chat to your number.
          </p>
        )}
        {lead.optedOut ? (
          <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">This person sent STOP. No more messages can be sent to them.</p>
        ) : windowOpen ? (
          <ReplyBox leadId={lead.id} />
        ) : (
          <TemplateBox
            leadId={lead.id}
            templates={templates.map((t) => ({ id: t.id, name: t.name, preview: t.preview, paramCount: t.paramCount }))}
          />
        )}
        <p className="sr-only" data-testid="window-state">
          {windowOpen ? `24h window open until ${fmtDateTime(windowClosesAt(lead.lastInboundAt))}` : "24h window closed: templates only"}
        </p>
      </footer>
    </div>
  );
}
