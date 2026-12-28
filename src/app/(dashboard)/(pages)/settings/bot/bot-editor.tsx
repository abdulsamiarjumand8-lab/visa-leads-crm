"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { complianceProblem } from "@/lib/bot/compliance";
import { decide, DOC_KINDS, type Action, type BotInput, type LeadState } from "@/lib/bot/engine";
import { LIMITS, newStepKey, SAVE_TO_LABEL, DEFAULT_SCRIPT, type ReadyAnswer, type SaveTo, type ScriptStep } from "@/lib/bot/script";
import { DEFAULT_TEXTS, isOptionalText, makeTextLookup, TEXT_HELP, type TextKey } from "@/lib/bot/texts";
import { saveBotMessages, saveBotScript, saveReadyAnswers, setBotEnabled, type SaveResult } from "./actions";

type Tab = "script" | "ready" | "messages";
const TYPE_LABEL = { QUESTION: "Question", CHECKLIST: "Send checklist PDF", BOOKING: "Offer free consultation", DOCUMENTS: "Ask for documents" } as const;

export function BotEditor(props: {
  brands: { id: string; name: string }[];
  brand: { id: string; name: string; botEnabled: boolean; hasChecklist: boolean; hours: string };
  locale: "en" | "ur-Latn";
  initialScript: ScriptStep[];
  scriptIsDefault: boolean;
  initialReady: ReadyAnswer[];
  initialTexts: Record<string, string>;
}) {
  const { brand, locale } = props;
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("script");
  const [steps, setSteps] = useState<ScriptStep[]>(props.initialScript);
  const [ready, setReady] = useState<ReadyAnswer[]>(props.initialReady);
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries((Object.keys(DEFAULT_TEXTS) as TextKey[]).map((k) => [k, props.initialTexts[k] ?? (locale === "en" ? DEFAULT_TEXTS[k] : "")])),
  );
  const [dirty, setDirty] = useState({ script: props.scriptIsDefault, ready: false, messages: false });
  const [result, setResult] = useState<SaveResult>({});
  const [pending, start] = useTransition();
  const [botOn, setBotOn] = useState(brand.botEnabled);

  const go = (q: Record<string, string>) => {
    const p = new URLSearchParams({ brand: brand.id, locale, ...q });
    if (Object.values(dirty).some(Boolean) && !confirm("You have unsaved changes. Leave without saving?")) return;
    router.push(`/settings/bot?${p}`);
  };

  const save = (what: Tab) =>
    start(async () => {
      const r =
        what === "script"
          ? await saveBotScript(brand.id, steps.map((s) => ({ ...s, options: s.options.map((o) => o.trim()).filter(Boolean) })))
          : what === "ready"
            ? await saveReadyAnswers(brand.id, ready)
            : await saveBotMessages(brand.id, locale, texts);
      setResult(r);
      if (r.ok) setDirty((d) => ({ ...d, [what]: false }));
    });

  const editStep = (i: number, patch: Partial<ScriptStep>) => {
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    setDirty((d) => ({ ...d, script: true }));
  };
  const moveStep = (i: number, dir: -1 | 1) => {
    setSteps((s) => {
      const j = i + dir;
      if (j < 0 || j >= s.length) return s;
      const c = [...s];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
    setDirty((d) => ({ ...d, script: true }));
  };
  const removeStep = (i: number) => {
    setSteps((s) => s.filter((_, j) => j !== i));
    setDirty((d) => ({ ...d, script: true }));
  };
  const addStep = (type: ScriptStep["type"]) => {
    const base: ScriptStep = {
      key: newStepKey(),
      type,
      label: type === "QUESTION" ? `New question ${steps.length + 1}` : TYPE_LABEL[type],
      question: type === "QUESTION" ? "Type the question here" : DEFAULT_SCRIPT.find((d) => d.type === type)!.question,
      answerType: type === "BOOKING" ? "BUTTONS" : "FREE_TEXT",
      options: type === "BOOKING" ? ["Morning", "Afternoon", "Evening"] : type === "DOCUMENTS" ? ["photos", "files"] : [],
      saveTo: "custom",
      enabled: true,
      ...(type === "DOCUMENTS" && { minFiles: 1, autoTransfer: true }),
    };
    // New questions go before the checklist / consultation steps
    setSteps((s) => {
      if (type === "DOCUMENTS") {
        // Documents usually come before the consultation offer
        const at = s.findIndex((x) => x.type === "BOOKING");
        return at === -1 ? [...s, base] : [...s.slice(0, at), base, ...s.slice(at)];
      }
      if (type !== "QUESTION") return [...s, base];
      const at = s.findIndex((x) => x.type !== "QUESTION");
      return at === -1 ? [...s, base] : [...s.slice(0, at), base, ...s.slice(at)];
    });
    setDirty((d) => ({ ...d, script: true }));
  };

  const hasChecklistStep = steps.some((s) => s.type === "CHECKLIST");
  const hasBookingStep = steps.some((s) => s.type === "BOOKING");
  const hasDocumentsStep = steps.some((s) => s.type === "DOCUMENTS");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Bot</h1>
        <select className="input w-auto" aria-label="Brand" value={brand.id} onChange={(e) => go({ brand: e.target.value })}>
          {props.brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <label className="ml-auto flex items-center gap-2 text-sm" title="When off, messages are still saved and your team replies by hand">
          <input
            type="checkbox"
            checked={botOn}
            onChange={(e) => {
              const on = e.target.checked;
              setBotOn(on);
              start(async () => setResult(await setBotEnabled(brand.id, on)));
            }}
            aria-label="Bot switched on"
          />
          Bot {botOn ? "on" : "off"} for {brand.name}
        </label>
      </div>

      {result.error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{result.error}</p>}
      {result.ok && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{result.ok}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-3">
          <div className="flex gap-1 border-b border-slate-200" role="tablist">
            {(["script", "ready", "messages"] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`px-3 py-2 text-sm ${tab === t ? "border-b-2 border-emerald-600 font-semibold text-emerald-700" : "text-slate-500"}`}
              >
                {t === "script" ? "Questions" : t === "ready" ? "Ready answers" : "Messages"}
                {dirty[t] && <span className="ml-1 text-amber-600" title="Not saved">●</span>}
              </button>
            ))}
          </div>

          {tab === "script" && (
            <div className="space-y-3" data-testid="script-editor">
              <p className="text-sm text-slate-500">
                The bot asks these steps in order. Use ▲▼ to reorder, untick <b>On</b> to skip a step.
                {props.scriptIsDefault && " This brand uses the default script. Save to make it its own."}
              </p>
              {!steps.some((s) => s.enabled) && (
                <p className="rounded-xl border border-line bg-panel-2 p-3 text-sm text-ink" role="note">
                  All steps are off: the bot sends only the greeting and the “handover end” message (if it isn’t empty), then your team takes over the chat.
                </p>
              )}
              {steps.map((s, i) => (
                <StepCard
                  key={s.key}
                  step={s}
                  index={i}
                  last={i === steps.length - 1}
                  onChange={(p) => editStep(i, p)}
                  onMove={(d) => moveStep(i, d)}
                  onRemove={() => removeStep(i)}
                />
              ))}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-ghost" onClick={() => addStep("QUESTION")}>+ Add a question</button>
                {!hasChecklistStep && <button type="button" className="btn-ghost" onClick={() => addStep("CHECKLIST")}>+ Add checklist step</button>}
                {!hasBookingStep && <button type="button" className="btn-ghost" onClick={() => addStep("BOOKING")}>+ Add consultation step</button>}
                {!hasDocumentsStep && <button type="button" className="btn-ghost" onClick={() => addStep("DOCUMENTS")}>+ Add documents step</button>}
                <button
                  type="button"
                  className="btn ml-auto"
                  onClick={() => {
                    if (!confirm("Replace this brand's questions with the default script? (Not saved until you click Save.)")) return;
                    setSteps(DEFAULT_SCRIPT);
                    setDirty((d) => ({ ...d, script: true }));
                  }}
                >
                  Restore default
                </button>
              </div>
              <SaveBar pending={pending} dirty={dirty.script} onSave={() => save("script")} label="Save questions" />
            </div>
          )}

          {tab === "ready" && (
            <div className="space-y-3" data-testid="ready-editor">
              <p className="text-sm text-slate-500">
                If a message contains any of the keywords, the bot sends your answer, then repeats the question it was asking.
              </p>
              {ready.map((r, i) => (
                <div key={i} className="card space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      className="input"
                      value={r.keywords.join(", ")}
                      placeholder="Keywords, comma separated: fee, fees, kitni"
                      aria-label={`Keywords ${i + 1}`}
                      onChange={(e) => {
                        const keywords = e.target.value.split(",").map((k) => k.trimStart());
                        setReady((x) => x.map((y, j) => (j === i ? { ...y, keywords } : y)));
                        setDirty((d) => ({ ...d, ready: true }));
                      }}
                    />
                    <label className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={r.enabled} onChange={(e) => {
                        setReady((x) => x.map((y, j) => (j === i ? { ...y, enabled: e.target.checked } : y)));
                        setDirty((d) => ({ ...d, ready: true }));
                      }} /> On
                    </label>
                    <button type="button" className="btn-danger btn-sm" onClick={() => {
                      setReady((x) => x.filter((_, j) => j !== i));
                      setDirty((d) => ({ ...d, ready: true }));
                    }}>Delete</button>
                  </div>
                  <textarea
                    className="input"
                    rows={2}
                    value={r.answer}
                    placeholder="The bot's reply"
                    aria-label={`Answer ${i + 1}`}
                    onChange={(e) => {
                      setReady((x) => x.map((y, j) => (j === i ? { ...y, answer: e.target.value } : y)));
                      setDirty((d) => ({ ...d, ready: true }));
                    }}
                  />
                  <SafetyHint text={r.answer} />
                </div>
              ))}
              <button type="button" className="btn" onClick={() => {
                setReady((x) => [...x, { keywords: [""], answer: "", enabled: true }]);
                setDirty((d) => ({ ...d, ready: true }));
              }}>+ Add a ready answer</button>
              <SaveBar
                pending={pending}
                dirty={dirty.ready}
                onSave={() => {
                  setReady((x) => x.map((r) => ({ ...r, keywords: r.keywords.map((k) => k.trim()).filter(Boolean) })));
                  save("ready");
                }}
                label="Save ready answers"
              />
            </div>
          )}

          {tab === "messages" && (
            <div className="space-y-3" data-testid="messages-editor">
              <div className="flex items-center gap-3 text-sm">
                <span className="text-slate-500">Language:</span>
                <button type="button" className={locale === "en" ? "font-semibold" : "text-sky-700"} onClick={() => go({ locale: "en" })}>English</button>
                <button type="button" className={locale === "ur-Latn" ? "font-semibold" : "text-sky-700"} onClick={() => go({ locale: "ur-Latn" })}>Roman Urdu (for later)</button>
              </div>
              <p className="text-sm text-slate-500">
                {locale === "en" ? "Messages the bot sends besides the questions." : "Leave a box empty to use the English text."} Placeholders: {"{{brand}}"}, {"{{name}}"}, {"{{hours}}"}, {"{{slot}}"}.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {(Object.keys(DEFAULT_TEXTS) as TextKey[]).map((k) => (
                  <label key={k} className="block">
                    <span className="label">{k.replace(/_/g, " ")}</span>
                    {TEXT_HELP[k] && <span className="mb-1 block text-xs text-slate-400">{TEXT_HELP[k]}</span>}
                    <textarea
                      className="input"
                      rows={DEFAULT_TEXTS[k].length > 60 ? 4 : 1}
                      value={texts[k]}
                      placeholder={isOptionalText(k, locale) ? "Empty: this message is not sent" : DEFAULT_TEXTS[k]}
                      onChange={(e) => {
                        setTexts((t) => ({ ...t, [k]: e.target.value }));
                        setDirty((d) => ({ ...d, messages: true }));
                      }}
                    />
                    <SafetyHint text={texts[k]} />
                  </label>
                ))}
              </div>
              <SaveBar pending={pending} dirty={dirty.messages} onSave={() => save("messages")} label="Save messages" />
            </div>
          )}
        </div>

        <Preview brand={brand} locale={locale} steps={steps} ready={ready} texts={texts} />
      </div>
    </div>
  );
}

function SaveBar({ pending, dirty, onSave, label }: { pending: boolean; dirty: boolean; onSave: () => void; label: string }) {
  return (
    <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-2xl border border-[#2f3e47] bg-panel-2/90 px-3 py-2.5 shadow-[0_12px_30px_-12px_rgb(0_0_0/0.8)] backdrop-blur">
      <button type="button" className="btn-primary" disabled={pending} onClick={onSave} aria-busy={pending}>{pending ? "Saving…" : label}</button>
      {dirty ? (
        <span className="flex items-center gap-1.5 text-sm text-amber-700">
          <span className="h-2 w-2 rounded-full bg-amber-700" aria-hidden="true" />
          Unsaved changes
        </span>
      ) : (
        <span className="text-sm text-ink-2">All changes saved</span>
      )}
    </div>
  );
}

function SafetyHint({ text }: { text: string }) {
  const p = text ? complianceProblem(text) : null;
  return p ? <p className="mt-1 text-xs text-red-600">⚠️ This text {p}. It won&apos;t save: never promise a visa.</p> : null;
}

function StepCard({
  step: s, index, last, onChange, onMove, onRemove,
}: {
  step: ScriptStep;
  index: number;
  last: boolean;
  onChange: (p: Partial<ScriptStep>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const showOptions = s.type === "BOOKING" || (s.type === "QUESTION" && s.answerType === "BUTTONS");
  const optionWarn =
    showOptions && s.options.length <= LIMITS.buttons && s.options.some((o) => o.length > LIMITS.buttonChars)
      ? `With 3 or fewer options, each can be at most ${LIMITS.buttonChars} characters.`
      : showOptions && s.options.length > LIMITS.listRows - 1
        ? `At most ${LIMITS.listRows - 1} options.`
        : null;
  return (
    <div className={`card space-y-2 ${s.enabled ? "" : "opacity-60"}`} data-testid="step-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold">{index + 1}</span>
        <input className="input w-48" value={s.label} onChange={(e) => onChange({ label: e.target.value })} aria-label={`Step ${index + 1} name`} />
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{TYPE_LABEL[s.type]}</span>
        <div className="ml-auto flex items-center gap-1">
          <label className="mr-2 flex items-center gap-1 text-sm">
            <input type="checkbox" checked={s.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} aria-label={`Step ${index + 1} on`} /> On
          </label>
          <button type="button" className="btn btn-sm px-2" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Move up">▲</button>
          <button type="button" className="btn btn-sm px-2" onClick={() => onMove(1)} disabled={last} aria-label="Move down">▼</button>
          <button type="button" className="btn-danger btn-sm px-2" onClick={() => confirm(`Delete “${s.label}”?`) && onRemove()} aria-label="Delete step">✕</button>
        </div>
      </div>
      <label className="block">
        <span className="label">
          {s.type === "CHECKLIST" ? "Message sent with the PDF" : s.type === "DOCUMENTS" ? "What the bot says (which documents to send)" : "What the bot says"}
        </span>
        <textarea className="input" rows={2} value={s.question} onChange={(e) => onChange({ question: e.target.value })} aria-label={`Step ${index + 1} message`} />
      </label>
      {s.type === "QUESTION" && (
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block">
            <span className="label">Answer</span>
            <select className="input" value={s.answerType} onChange={(e) => onChange({ answerType: e.target.value as ScriptStep["answerType"] })} aria-label={`Step ${index + 1} answer type`}>
              <option value="BUTTONS">Buttons (client taps a choice)</option>
              <option value="FREE_TEXT">Free text (client types)</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Save answer to</span>
            <select className="input" value={s.saveTo} onChange={(e) => onChange({ saveTo: e.target.value as SaveTo })} aria-label={`Step ${index + 1} saves to`}>
              {(Object.keys(SAVE_TO_LABEL) as SaveTo[]).map((k) => (
                <option key={k} value={k}>{SAVE_TO_LABEL[k]}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {s.type === "DOCUMENTS" && (
        <div className="space-y-2 rounded-lg bg-panel-2 p-3 text-sm" data-testid="documents-settings">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              Qualified after
              <input
                type="number" min={1} max={20} className="input w-20"
                value={s.minFiles ?? 1}
                onChange={(e) => onChange({ minFiles: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })}
                aria-label={`Step ${index + 1} files needed`}
              />
              file(s)
            </label>
            <span className="text-ink-2">Count:</span>
            {(Object.keys(DOC_KINDS) as (keyof typeof DOC_KINDS)[]).map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={s.options.includes(k)}
                  onChange={(e) => onChange({ options: e.target.checked ? [...s.options.filter((o) => o !== k), k] : s.options.filter((o) => o !== k) })}
                  aria-label={`Step ${index + 1} accepts ${DOC_KINDS[k]}`}
                />
                {DOC_KINDS[k]}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={s.autoTransfer !== false}
              onChange={(e) => onChange({ autoTransfer: e.target.checked })}
              aria-label={`Step ${index + 1} auto transfer`}
            />
            When they arrive, move the chat to the <b>auto-transfer number</b> (set on the Team page)
          </label>
          <p className="text-xs text-ink-2">
            Each file is counted. The client is thanked after each one, and the lead becomes <b>Qualified</b> once enough have arrived.
          </p>
        </div>
      )}
      {showOptions && (
        <label className="block">
          <span className="label">{s.type === "BOOKING" ? "Call times (one per line)" : "Options (one per line)"}</span>
          <textarea
            className="input"
            rows={Math.min(6, Math.max(2, s.options.length))}
            value={s.options.join("\n")}
            onChange={(e) => onChange({ options: e.target.value.split("\n").map((o) => o.trimStart()).filter((o, i, a) => o || i === a.length - 1) })}
            aria-label={`Step ${index + 1} options`}
          />
          <span className="text-xs text-slate-400">
            {s.options.filter(Boolean).length <= LIMITS.buttons ? "Shown as buttons" : "Shown as a list"} · “Talk to a person” is added automatically where it fits
          </span>
          {optionWarn && <span className="block text-xs text-red-600">{optionWarn}</span>}
        </label>
      )}
      {[s.label, s.question, ...s.options].map((t) => complianceProblem(t)).find(Boolean) && (
        <p className="text-xs text-red-600">⚠️ This step {[s.label, s.question, ...s.options].map((t) => complianceProblem(t)).find(Boolean)}. It won&apos;t save.</p>
      )}
    </div>
  );
}

// ───────── Live preview: runs the real bot engine in the browser ─────────

type Bubble =
  | { from: "lead"; text: string }
  | { from: "bot"; text: string; buttons?: { id: string; title: string }[] }
  | { from: "system"; text: string };

function Preview({
  brand, locale, steps, ready, texts,
}: {
  brand: { name: string; hasChecklist: boolean; hours: string };
  locale: string;
  steps: ScriptStep[];
  ready: ReadyAnswer[];
  texts: Record<string, string>;
}) {
  const initial: LeadState = { step: "START", botPaused: false, optedOut: false, name: null, filled: {} };
  const [lead, setLead] = useState<LeadState>(initial);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [box, setBox] = useState("");
  const [err, setErr] = useState("");

  const ctx = useMemo(() => {
    const overrides = Object.fromEntries(Object.entries(texts).filter(([k, v]) => v.trim() || isOptionalText(k, locale)));
    return {
      t: makeTextLookup(overrides, { brand: brand.name, hours: brand.hours || "closed" }),
      brand: brand.name,
      script: steps.map((s) => ({ ...s, options: s.options.filter(Boolean) })).filter((s) => s.enabled),
      readyAnswers: ready.map((r) => ({ ...r, keywords: r.keywords.map((k) => k.trim()).filter(Boolean) })),
      withinOfficeHours: true,
      awayNoticeRecentlySent: true,
      hasChecklist: brand.hasChecklist,
    };
  }, [brand, locale, steps, ready, texts]);

  function send(input: BotInput, shown: string) {
    const actions = decide(lead, input, ctx);
    const next = { ...lead };
    const out: Bubble[] = [{ from: "lead", text: shown }];
    for (const a of actions as Action[]) {
      if (a.type === "send_text") out.push({ from: "bot", text: a.text });
      else if (a.type === "send_buttons") out.push({ from: "bot", text: a.text, buttons: a.buttons });
      else if (a.type === "send_list") out.push({ from: "bot", text: a.text, buttons: a.rows });
      else if (a.type === "send_checklist") out.push({ from: "bot", text: `📄 Checklist PDF\n${a.caption}` });
      else if (a.type === "transfer") out.push({ from: "system", text: `↗ Chat moved to the auto-transfer number (${a.reason})` });
      else if (a.type === "notify_agents") out.push({ from: "system", text: `Team alerted: ${a.reason}` });
      else if (a.type === "create_task") out.push({ from: "system", text: a.taskType === "CONSULTATION_CALLBACK" ? `Task created: call back (${a.preferredSlot})` : "Task created: lead wants a person" });
      else if (a.type === "update_lead") {
        const d = a.data;
        if (d.botStep) next.step = d.botStep;
        if (d.botPaused !== undefined) next.botPaused = d.botPaused;
        if (d.optedOut !== undefined) next.optedOut = d.optedOut;
        if (d.name) next.name = d.name;
        if (d.docsReceived !== undefined) next.docsReceived = d.docsReceived;
        if (d.botTries !== undefined) next.tries = d.botTries;
        next.filled = { ...next.filled, ...(d.name && { name: true }), ...(d.city && { city: true }), ...(d.visaType && { visaType: true }), ...(d.timeline && { timeline: true }) };
        if (d.answers) out.push({ from: "system", text: `Saved: ${Object.entries(d.answers).map(([k, v]) => `${k} = ${v}`).join(", ")}` });
        if (d.status) out.push({ from: "system", text: `Status → ${d.status.replace(/_/g, " ").toLowerCase()}` });
        if (d.botPaused) out.push({ from: "system", text: "Bot paused: a person takes over" });
        if (d.optedOut) out.push({ from: "system", text: "Lead opted out" });
      }
    }
    if (actions.length === 0) out.push({ from: "system", text: "(The bot sends nothing)" });
    setLead(next);
    setBubbles((b) => [...b, ...out]);
  }

  return (
    <aside className="h-fit space-y-2 lg:sticky lg:top-4" aria-label="Preview">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Try it</span>
        <button type="button" className="btn btn-sm" onClick={() => { setLead(initial); setBubbles([]); }}>Restart</button>
      </div>
      <div className="flex h-[520px] flex-col overflow-hidden rounded-xl border border-line chat-wallpaper" data-testid="bot-preview">
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 text-sm">
          {bubbles.length === 0 && <p className="mt-8 text-center text-xs text-slate-500">Type a message like a client would, e.g. “Hi, I saw your student visa ad”. Unsaved changes are used too.</p>}
          {bubbles.map((b, i) =>
            b.from === "system" ? (
              <p key={i} className="text-center text-tiny text-slate-500">{b.text}</p>
            ) : (
              <div key={i} className={`flex ${b.from === "lead" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-lg px-3 py-1.5 shadow-sm ${b.from === "lead" ? "bg-bubble-out text-ink" : "bg-bubble-in text-ink"}`}>
                  <div className="whitespace-pre-wrap break-words">{b.text}</div>
                  {b.from === "bot" && b.buttons && (
                    <div className="mt-1.5 flex flex-wrap gap-1 border-t border-slate-100 pt-1.5">
                      {b.buttons.map((btn) => (
                        <button key={btn.id} type="button" className="rounded-full border border-sky-200 px-2 py-0.5 text-xs text-sky-700 hover:bg-sky-50"
                          onClick={() => send({ kind: "reply", id: btn.id, title: btn.title }, btn.title)}>
                          {btn.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
        <form
          className="flex gap-2 bg-panel-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!box.trim()) return setErr("Type a message first.");
            send({ kind: "text", text: box }, box);
            setBox("");
          }}
        >
          <input className="input" value={box} onChange={(e) => { setBox(e.target.value); setErr(""); }} placeholder="Type like a client" aria-label="Preview message" />
          <button
            type="button"
            className="btn whitespace-nowrap"
            title="Pretend the client sends a photo or PDF"
            onClick={() => send({ kind: "media", media: "document" }, "📄 Document.pdf")}
          >
            📎 File
          </button>
          <button className="btn-primary" type="submit">Send</button>
        </form>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
    </aside>
  );
}
