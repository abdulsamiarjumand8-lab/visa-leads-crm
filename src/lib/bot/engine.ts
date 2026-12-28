// The WhatsApp bot as a pure state machine that follows the brand's script.
// decide() takes the lead's state + the incoming message + the script, and returns
// actions (messages to send, fields to update, tasks to create). No I/O, so the whole
// conversation is unit-testable and the Bot page preview runs this exact code in the browser.

import { LIMITS, type ReadyAnswer, type ScriptStep } from "./script";
import { checkCity, checkName } from "./name-city";
import { fill, type TextLookup } from "./texts";

export type VisaType = "STUDENT" | "VISITOR" | "WORK" | "FAMILY" | "OTHER";
export type Timeline = "WITHIN_3_MONTHS" | "MONTHS_3_TO_6" | "MONTHS_6_PLUS" | "NOT_SURE";
export type LeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "CONSULTATION_BOOKED" | "CLIENT" | "NOT_INTERESTED" | "TRANSFERRED";

/** Conversation position: "START", a step key, "<bookingKey>:slot", "DONE" or "HUMAN". */
export type Step = string;

export type BotInput =
  | { kind: "text"; text: string }
  | { kind: "reply"; id: string; title: string } // button or list selection
  | { kind: "media"; media: "image" | "video" | "audio" | "document" } // a file or voice note
  | { kind: "other" }; // sticker, location, contact...

export interface LeadState {
  step: Step;
  botPaused: boolean;
  optedOut: boolean;
  name: string | null;
  /** Files received so far on the Documents step */
  docsReceived?: number;
  /** Unusable answers typed for the current name/city question */
  tries?: number;
  /** Which profile fields already have a value (used to resume after a script change). */
  filled?: Partial<Record<"name" | "city" | "visaType" | "timeline", boolean>>;
}

export interface BotContext {
  t: TextLookup;
  brand: string;
  script: ScriptStep[]; // only the ENABLED steps, in order
  readyAnswers?: ReadyAnswer[];
  withinOfficeHours: boolean;
  /** true if the out-of-hours message was already sent recently (don't repeat it) */
  awayNoticeRecentlySent: boolean;
  hasChecklist: boolean;
}

export type Button = { id: string; title: string };
export type ListRow = { id: string; title: string };

export type LeadUpdate = Partial<{
  botStep: Step;
  botPaused: boolean;
  optedOut: boolean;
  visaType: VisaType;
  timeline: Timeline;
  name: string;
  city: string;
  /** merged into lead.answers: { "<step label>": "<answer>" } */
  answers: Record<string, string>;
  /** only applied if it moves the lead forward in the pipeline */
  status: LeadStatus;
  awayNoticeSent: boolean;
  docsReceived: number;
  botTries: number;
}>;

export type Action =
  | { type: "send_text"; text: string }
  | { type: "send_buttons"; text: string; buttons: Button[] }
  | { type: "send_list"; text: string; buttonLabel: string; rows: ListRow[] }
  | { type: "send_checklist"; caption: string }
  | { type: "update_lead"; data: LeadUpdate }
  | { type: "create_task"; taskType: "CONSULTATION_CALLBACK" | "HUMAN_HANDOFF"; preferredSlot?: string }
  | { type: "notify_agents"; reason: string }
  /** Move the chat to the admin's auto-transfer WhatsApp number (outside the CRM) */
  | { type: "transfer"; reason: string };

// ───────── keyword matching ─────────

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const bare = (s: string) => norm(s).replace(/[.!?]+$/, "");

export const OPT_OUT_WORDS = [
  "stop", "unsubscribe", "cancel", "stop all", "opt out", "optout",
  "band karo", "bnd karo", "message mat karo", "msg mat karo",
];
export const OPT_IN_WORDS = ["start", "subscribe", "unstop"];
const MENU_WORDS = ["menu", "start over", "restart", "main menu", "hi", "hello", "salam", "aoa"];

export const isOptOut = (text: string) => OPT_OUT_WORDS.includes(bare(text));
export const isOptIn = (text: string) => OPT_IN_WORDS.includes(bare(text));
const isMenu = (text: string) => MENU_WORDS.includes(bare(text));

export function matchVisa(text: string): VisaType | null {
  const s = norm(text);
  if (/\b(student|study|studies|f-?1|university|college|admission|parhai)\b/.test(s)) return "STUDENT";
  if (/\b(visit|visitor|tourist|tourism|b-?1|b-?2|travel visa)\b/.test(s)) return "VISITOR";
  if (/\b(work|job|employment|h-?1b|naukri)\b/.test(s)) return "WORK";
  if (/\b(family|spouse|wife|husband|parents|immigrant|green card)\b/.test(s)) return "FAMILY";
  if (/^other$/.test(s)) return "OTHER";
  return null;
}

export function matchTimeline(text: string): Timeline | null {
  const s = norm(text);
  if (/not sure|don'?t know|dont know|unsure|pata nahi/.test(s)) return "NOT_SURE";
  if (/6\s*\+|more than 6|after 6|6 months plus|next year/.test(s)) return "MONTHS_6_PLUS";
  if (/3\s*-\s*6|3 to 6|three to six/.test(s)) return "MONTHS_3_TO_6";
  if (/within 3|less than 3|1 month|2 months|asap|soon|urgent/.test(s)) return "WITHIN_3_MONTHS";
  return null;
}

/** After this many unusable name/city answers the bot saves what was typed and moves on. */
export const MAX_TRIES = 3;

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// ───────── prompts ─────────

function humanButton(t: TextLookup): Button {
  return { id: "human", title: t("btn_human") };
}

/**
 * The choices plus "Talk to a person", always. Up to 2 choices fit WhatsApp's 3 buttons
 * (2 + the person button); more become a list (up to 9 + the person row).
 */
function choices(t: TextLookup, text: string, ids: string[], titles: string[]): Action {
  if (titles.length < LIMITS.buttons) {
    const buttons = titles.map((title, i) => ({ id: ids[i], title: cut(title, LIMITS.buttonChars) }));
    buttons.push(humanButton(t));
    return { type: "send_buttons", text, buttons };
  }
  const rows = titles.slice(0, LIMITS.listRows - 1).map((title, i) => ({ id: ids[i], title: cut(title, LIMITS.rowChars) }));
  rows.push({ id: "human", title: cut(t("btn_human"), LIMITS.rowChars) });
  return { type: "send_list", text, buttonLabel: t("list_button"), rows };
}

const optionId = (step: ScriptStep, i: number) => `${step.key}:${i}`;

/** The message that asks a step's question. */
function prompt(step: ScriptStep, ctx: BotContext, name: string | null): Action {
  const text = fill(step.question, { brand: ctx.brand, name: name ?? "" });
  if (step.type === "BOOKING") {
    return {
      type: "send_buttons",
      text,
      buttons: [
        { id: "book", title: ctx.t("btn_book") },
        { id: "question", title: ctx.t("btn_question") },
        humanButton(ctx.t),
      ],
    };
  }
  if (step.answerType === "BUTTONS" && step.options.length) {
    return choices(ctx.t, text, step.options.map((_, i) => optionId(step, i)), step.options);
  }
  return { type: "send_text", text };
}

function slotPrompt(step: ScriptStep, ctx: BotContext): Action {
  const slots = step.options.length ? step.options : ["Morning", "Afternoon", "Evening"];
  return choices(ctx.t, ctx.t("ask_slot"), slots.map((_, i) => `${step.key}:slot:${i}`), slots);
}

/** Re-sends whatever the lead is currently being asked. */
export function promptForState(state: Step, ctx: BotContext, name: string | null): Action[] {
  const { step, slot } = locate(state, ctx);
  if (step && slot) return [slotPrompt(step, ctx)];
  if (step) return [prompt(step, ctx, name)];
  return doneMessage(ctx, name);
}

/** Actions to restart the script at a given step (used by "make the bot ask again" in the dashboard). */
export function askStep(stepKey: string, ctx: BotContext, name: string | null): Action[] {
  const step = ctx.script.find((s) => s.key === stepKey);
  if (!step) return [];
  return [
    { type: "update_lead", data: { botStep: step.key, botPaused: false } },
    ...(step.type === "CHECKLIST" ? advance(ctx.script.indexOf(step), ctx, name) : [prompt(step, ctx, name)]),
  ];
}

function locate(state: Step, ctx: BotContext): { step?: ScriptStep; slot: boolean } {
  const [key, sub] = state.split(":");
  const step = ctx.script.find((s) => s.key === key);
  return { step, slot: sub === "slot" };
}

function doneMessage(ctx: BotContext, name: string | null): Action[] {
  const booking = ctx.script.find((s) => s.type === "BOOKING");
  if (!booking) return [{ type: "send_text", text: ctx.t("done_no_booking", { name: name ?? "" }) }];
  return [{ ...(prompt(booking, ctx, name) as Extract<Action, { type: "send_buttons" }>), text: ctx.t("done", { name: name ?? "" }) }];
}

/**
 * Moves through the script from index `from`: sends the checklist steps on the way,
 * stops at the next step that needs an answer, or finishes by handing the chat to a person.
 */
function advance(from: number, ctx: BotContext, name: string | null): Action[] {
  const out: Action[] = [];
  const steps = ctx.script;
  // Qualified once no questions (or document requests) are left. A script without any can't qualify a lead.
  const asks = (s: ScriptStep) => s.type === "QUESTION" || s.type === "DOCUMENTS";
  if (steps.some(asks) && !steps.slice(from).some(asks)) {
    out.push({ type: "update_lead", data: { status: "QUALIFIED" } });
  }
  for (let i = from; i < steps.length; i++) {
    const s = steps[i];
    if (s.type === "CHECKLIST") {
      const caption = fill(s.question, { brand: ctx.brand, name: name ?? "" });
      out.push(ctx.hasChecklist ? { type: "send_checklist", caption } : { type: "send_text", text: ctx.t("checklist_missing") });
      continue;
    }
    out.push(prompt(s, ctx, name), {
      type: "update_lead",
      data: s.type === "DOCUMENTS" ? { botStep: s.key, docsReceived: 0, botTries: 0 } : { botStep: s.key, botTries: 0 },
    });
    return out;
  }
  // All questions answered: tell the client they were talking to the AI assistant and a person takes over
  out.push(...handoff(ctx.t("handover_end", { name: name ?? "" }), steps.length ? "Bot finished its questions" : "A client is waiting for a person"));
  return out;
}

function handoff(text: string, reason: string): Action[] {
  return [
    ...(text ? [{ type: "send_text", text } as const] : []), // a brand can switch the "handover end" message off
    { type: "update_lead", data: { botStep: "HUMAN", botPaused: true } },
    { type: "create_task", taskType: "HUMAN_HANDOFF" },
    { type: "notify_agents", reason },
  ];
}

/** Where to continue if the saved position no longer exists (the script was edited). */
function resumeIndex(lead: LeadState, ctx: BotContext): number {
  const i = ctx.script.findIndex(
    (s) => s.type !== "CHECKLIST" && !(s.type === "QUESTION" && s.saveTo !== "custom" && lead.filled?.[s.saveTo]),
  );
  return i === -1 ? ctx.script.length : i;
}

function matchReadyAnswer(text: string, answers: ReadyAnswer[] = []): ReadyAnswer | undefined {
  const s = norm(text);
  return answers.find(
    (a) => a.enabled && a.keywords.some((k) => k.trim() && new RegExp(`(^|[^\\p{L}])${escapeRe(norm(k))}($|[^\\p{L}])`, "u").test(s)),
  );
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reads an answer to a QUESTION step. Returns null if it isn't a valid answer. */
function readAnswer(step: ScriptStep, input: BotInput): string | null {
  if (step.answerType === "BUTTONS" && step.options.length) {
    if (input.kind === "reply") {
      const m = input.id.match(new RegExp(`^${escapeRe(step.key)}:(\\d+)$`));
      if (m) return step.options[Number(m[1])] ?? null;
    }
    if (input.kind !== "text") return null;
    const s = bare(input.text);
    const exact = step.options.find((o) => bare(o) === s) ?? step.options.find((o) => s.length >= 3 && bare(o).includes(s));
    if (exact) return exact;
    if (step.saveTo === "visaType") {
      const v = matchVisa(input.text);
      return v ? step.options.find((o) => matchVisa(o) === v) ?? null : null;
    }
    if (step.saveTo === "timeline") {
      const v = matchTimeline(input.text);
      return v ? step.options.find((o) => matchTimeline(o) === v) ?? null : null;
    }
    return null;
  }
  if (input.kind !== "text") return null;
  const text = input.text.trim();
  if (step.saveTo === "name") return checkName(text);
  if (step.saveTo === "city") return checkCity(text);
  return text.length > 0 && text.length <= 300 ? text : null;
}

function invalidText(step: ScriptStep, t: TextLookup): string {
  if (step.saveTo === "name") return t("name_invalid");
  if (step.saveTo === "city") return t("city_invalid");
  return t("text_invalid");
}

function saveAnswer(step: ScriptStep, value: string): LeadUpdate {
  const data: LeadUpdate = { answers: { [step.label]: value } };
  if (step.saveTo === "name") data.name = value;
  if (step.saveTo === "city") data.city = value;
  if (step.saveTo === "visaType") data.visaType = matchVisa(value) ?? "OTHER";
  if (step.saveTo === "timeline") data.timeline = matchTimeline(value) ?? "NOT_SURE";
  return data;
}

// ───────── main entry ─────────

export function decide(lead: LeadState, input: BotInput, ctx: BotContext): Action[] {
  const { t } = ctx;
  const text = input.kind === "text" ? input.text : input.kind === "reply" ? input.title : "";
  const replyId = input.kind === "reply" ? input.id : null;

  // 1. Opt-out / opt-in always win, even when the bot is paused.
  if (input.kind === "text" && isOptOut(text)) {
    if (lead.optedOut) return [];
    return [
      { type: "send_text", text: t("opted_out") },
      { type: "update_lead", data: { optedOut: true } },
    ];
  }
  if (lead.optedOut) {
    if (input.kind === "text" && isOptIn(text)) {
      return [
        { type: "update_lead", data: { optedOut: false } },
        { type: "send_text", text: t("opted_in") },
        ...promptForState(lead.step, ctx, lead.name),
      ];
    }
    return []; // opted out: send nothing
  }

  // 2. A human has taken over: the bot stays silent.
  if (lead.botPaused) return [];

  const actions: Action[] = [];

  // 3. Out of office hours: send the away notice (once per evening) and carry on.
  if (!ctx.withinOfficeHours && !ctx.awayNoticeRecentlySent) {
    actions.push({ type: "send_text", text: t("away") });
    actions.push({ type: "update_lead", data: { awayNoticeSent: true } });
  }

  // 4. The "Talk to a person" button/row works from every step (typing "agent" doesn't: options only).
  if (replyId === "human") {
    return [...actions, ...handoff(t("handoff"), "Lead asked to talk to a person")];
  }

  // 5. First message from a new lead: greeting + disclaimer (if any), then the first step.
  if (lead.step === "START") {
    return [...actions, { type: "send_text", text: [t("greeting"), t("disclaimer")].filter(Boolean).join("\n\n") }, ...advance(0, ctx, lead.name)];
  }

  // Every step was switched off while this lead was in the middle of the questions: a person takes over.
  if (ctx.script.length === 0 && lead.step !== "DONE" && lead.step !== "HUMAN") {
    return [...actions, ...advance(0, ctx, lead.name)];
  }

  // 6. A photo, video, document or voice note: the bot can't read it, so it says a person will
  //    look, then repeats what it was asking. A voice note also asks the team to listen.
  if (input.kind === "media") {
    // On the Documents step, files are what we're waiting for
    const current = locate(lead.step, ctx).step;
    if (current?.type === "DOCUMENTS" && acceptsFile(current, input.media)) {
      return [...actions, ...documentReceived(current, lead, ctx)];
    }
    const again = lead.step === "DONE" || lead.step === "HUMAN" ? [] : promptForState(lead.step, ctx, lead.name);
    if (input.media === "audio") {
      return [
        ...actions,
        { type: "send_text", text: t("voice_received") },
        { type: "create_task", taskType: "HUMAN_HANDOFF" },
        { type: "notify_agents", reason: "Lead sent a voice message" },
        ...again,
      ];
    }
    return [...actions, { type: "send_text", text: t("media_received") }, ...again];
  }

  // 7. "menu" restarts the questions (keeps answers already given).
  if (input.kind === "text" && isMenu(text)) {
    return [...actions, ...advance(0, ctx, lead.name)];
  }

  // 8. Ready answers (e.g. "fees") — answer, then repeat what we were asking.
  const ready = input.kind === "text" ? matchReadyAnswer(text, ctx.readyAnswers) : undefined;
  if (ready) {
    return [...actions, { type: "send_text", text: fill(ready.answer, { brand: ctx.brand, name: lead.name ?? "" }) }, ...promptForState(lead.step, ctx, lead.name)];
  }

  const fallback = (state: Step): Action[] => [
    ...actions,
    { type: "send_text", text: t("fallback") },
    ...promptForState(state, ctx, lead.name),
  ];

  // Finished conversation: offer the consultation again.
  if (lead.step === "DONE" || lead.step === "HUMAN") {
    const booking = ctx.script.find((s) => s.type === "BOOKING");
    if (booking && (replyId === "book" || (input.kind === "text" && /\b(book|consult|appointment)\b/.test(norm(text))))) {
      return [...actions, { type: "update_lead", data: { botStep: `${booking.key}:slot` } }, slotPrompt(booking, ctx)];
    }
    if (booking && replyId === "question") return [...actions, ...handoff(t("ask_question"), "Lead has a question")];
    return [...actions, ...doneMessage(ctx, lead.name)];
  }

  const { step, slot } = locate(lead.step, ctx);
  if (!step) {
    // The script changed since this lead's last message: continue at the first unanswered step.
    const i = resumeIndex(lead, ctx);
    return [...actions, ...advance(i, ctx, lead.name)];
  }
  const index = ctx.script.indexOf(step);

  if (step.type === "QUESTION") {
    const value = readAnswer(step, input);
    if (value === null) {
      if (step.answerType === "FREE_TEXT" && input.kind === "text") {
        const tries = (lead.tries ?? 0) + 1;
        const typed = input.text.trim().slice(0, 60);
        // Don't trap the client: after a few tries save what they typed, flag it, and move on
        if ((step.saveTo === "name" || step.saveTo === "city") && tries >= MAX_TRIES && typed) {
          const data: LeadUpdate = { answers: { [step.label]: `${typed} ⚠ please check` }, botTries: 0 };
          if (step.saveTo === "name") data.name = typed;
          if (step.saveTo === "city") data.city = typed;
          return [...actions, { type: "update_lead", data }, ...advance(index + 1, ctx, step.saveTo === "name" ? typed : lead.name)];
        }
        return [...actions, { type: "update_lead", data: { botTries: tries } }, { type: "send_text", text: invalidText(step, t) }];
      }
      return fallback(step.key);
    }
    const name = step.saveTo === "name" ? value : lead.name;
    return [...actions, { type: "update_lead", data: saveAnswer(step, value) }, ...advance(index + 1, ctx, name)];
  }

  if (step.type === "DOCUMENTS") {
    // A text while we wait for files: remind them how to send (questions still get ready answers above).
    return [...actions, { type: "send_text", text: t("docs_reminder") }];
  }

  if (step.type === "BOOKING" && !slot) {
    if (replyId === "book" || (input.kind === "text" && /\b(book|consult|appointment|yes|haan|ji)\b/.test(norm(text)))) {
      return [...actions, { type: "update_lead", data: { botStep: `${step.key}:slot` } }, slotPrompt(step, ctx)];
    }
    if (replyId === "question" || (input.kind === "text" && /\bquestion\b/.test(norm(text)))) {
      return [...actions, ...handoff(t("ask_question"), "Lead has a question")];
    }
    return fallback(step.key);
  }

  if (step.type === "BOOKING" && slot) {
    const slots = step.options.length ? step.options : ["Morning", "Afternoon", "Evening"];
    let chosen: string | undefined;
    const m = replyId?.match(new RegExp(`^${escapeRe(step.key)}:slot:(\\d+)$`));
    if (m) chosen = slots[Number(m[1])];
    if (!chosen && input.kind === "text") chosen = slots.find((s) => norm(text).includes(norm(s)));
    if (!chosen) return fallback(`${step.key}:slot`);
    return [
      ...actions,
      { type: "update_lead", data: { status: "CONSULTATION_BOOKED", answers: { "Call time": chosen } } },
      { type: "create_task", taskType: "CONSULTATION_CALLBACK", preferredSlot: chosen },
      { type: "notify_agents", reason: `Consultation booked (${chosen})` },
      { type: "send_text", text: t("booked", { name: lead.name ?? "", slot: chosen.toLowerCase() }) },
      ...advance(index + 1, ctx, lead.name),
    ];
  }

  // CHECKLIST steps never wait for an answer; if we're somehow on one, move on.
  return [...actions, ...advance(index, ctx, lead.name)];
}

// ───────── Documents step ─────────

/** options hold what counts: "photos" (pictures) and/or "files" (PDF, Word…). None ticked = both. */
export const DOC_KINDS = { photos: "Photos", files: "PDF / Word files" } as const;
function acceptsFile(step: ScriptStep, media: "image" | "video" | "audio" | "document"): boolean {
  const kinds = step.options.length ? step.options : Object.keys(DOC_KINDS);
  return (media === "image" && kinds.includes("photos")) || (media === "document" && kinds.includes("files"));
}

function documentReceived(step: ScriptStep, lead: LeadState, ctx: BotContext): Action[] {
  const needed = Math.max(1, step.minFiles ?? 1);
  const received = (lead.docsReceived ?? 0) + 1;
  if (received < needed) {
    return [
      { type: "update_lead", data: { docsReceived: received } },
      { type: "send_text", text: ctx.t("docs_progress", { received: String(received), needed: String(needed) }) },
    ];
  }
  const done: Action[] = [
    {
      type: "update_lead",
      data: { docsReceived: received, status: "QUALIFIED", answers: { [step.label]: `${received} file${received === 1 ? "" : "s"} received` } },
    },
    { type: "send_text", text: ctx.t("docs_done") },
  ];
  if (step.autoTransfer !== false) {
    return [...done, { type: "update_lead", data: { botStep: "DONE" } }, { type: "transfer", reason: `Qualified: ${step.label} received` }];
  }
  const index = ctx.script.indexOf(step);
  return [...done, { type: "notify_agents", reason: `${step.label} received` }, ...advance(index + 1, ctx, lead.name)];
}

// Pipeline order, used so the bot never moves a lead backwards.
const PIPELINE: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "CONSULTATION_BOOKED", "CLIENT"];
export function isForward(from: LeadStatus, to: LeadStatus): boolean {
  if (from === "NOT_INTERESTED" || from === "CLIENT" || from === "TRANSFERRED") return false;
  return PIPELINE.indexOf(to) > PIPELINE.indexOf(from);
}
