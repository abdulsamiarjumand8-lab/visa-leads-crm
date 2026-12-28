import { describe, expect, it } from "vitest";
import { askStep, decide, isForward, type Action, type BotContext, type BotInput, type LeadState } from "@/lib/bot/engine";
import { complianceProblem } from "@/lib/bot/compliance";
import { DEFAULT_READY_ANSWERS, DEFAULT_SCRIPT, type ScriptStep } from "@/lib/bot/script";
import { DEFAULT_TEXTS, makeTextLookup } from "@/lib/bot/texts";

const ctx = (over: Partial<BotContext> = {}): BotContext => ({
  t: makeTextLookup({}, { brand: "Velvet Sky Immigration", hours: "Mon-Sat 10:00-19:00" }),
  brand: "Velvet Sky Immigration",
  script: DEFAULT_SCRIPT.filter((s) => s.enabled), // the bot only ever gets switched-on steps
  readyAnswers: DEFAULT_READY_ANSWERS,
  withinOfficeHours: true,
  awayNoticeRecentlySent: false,
  hasChecklist: true,
  ...over,
});
const lead = (over: Partial<LeadState> = {}): LeadState => ({
  step: "START",
  botPaused: false,
  optedOut: false,
  name: null,
  filled: {},
  ...over,
});
const text = (t: string): BotInput => ({ kind: "text", text: t });
const reply = (id: string, title = id): BotInput => ({ kind: "reply", id, title });

const updates = (a: Action[]) =>
  Object.assign({}, ...a.filter((x) => x.type === "update_lead").map((x) => (x as { data: object }).data));
const sentTexts = (a: Action[]) =>
  a.flatMap((x) => (x.type === "send_text" || x.type === "send_buttons" || x.type === "send_list" ? [x.text] : []));

/** Runs a whole conversation, applying update_lead actions like the real executor does. */
function run(inputs: BotInput[], c = ctx()) {
  let state = lead();
  const all: Action[][] = [];
  for (const input of inputs) {
    const actions = decide(state, input, c);
    for (const a of actions) {
      if (a.type !== "update_lead") continue;
      const u = a.data;
      state = {
        step: u.botStep ?? state.step,
        botPaused: u.botPaused ?? state.botPaused,
        optedOut: u.optedOut ?? state.optedOut,
        name: u.name ?? state.name,
        filled: { ...state.filled, ...(u.name && { name: true }), ...(u.city && { city: true }), ...(u.visaType && { visaType: true }), ...(u.timeline && { timeline: true }) },
      };
    }
    all.push(actions);
  }
  return { state, all };
}

describe("default script", () => {
  it("greets with brand name and disclaimer, then asks visa type as a list", () => {
    const a = decide(lead(), text("Hi, I saw your student visa ad"), ctx());
    expect(sentTexts(a)[0]).toContain("Velvet Sky Immigration");
    expect(sentTexts(a)[0]).toMatch(/not legal advice/i);
    const list = a.find((x) => x.type === "send_list");
    expect(list && list.type === "send_list" && list.rows.map((r) => r.id)).toEqual([
      "visa:0", "visa:1", "visa:2", "visa:3", "visa:4", "human",
    ]);
    expect(updates(a).botStep).toBe("visa");
  });

  it("collects visa, timeline, name, city, sends checklist, books a call", () => {
    const { state, all } = run([
      text("hello"),
      reply("visa:0", "Student visa"),
      reply("timeline:1", "3-6 months"),
      text("ali   khan"),
      text("lahore"),
      reply("book", "Book a call"),
      reply("booking:slot:2", "Evening"),
    ]);
    expect(updates(all[1])).toMatchObject({ visaType: "STUDENT", botStep: "timeline", answers: { "Visa type": "Student visa" } });
    expect(updates(all[2])).toMatchObject({ timeline: "MONTHS_3_TO_6", botStep: "name" });
    expect(updates(all[3])).toMatchObject({ name: "Ali Khan" });
    expect(sentTexts(all[3])[0]).toContain("Ali Khan");
    expect(updates(all[4])).toMatchObject({ city: "Lahore", status: "QUALIFIED", botStep: "booking" });
    expect(all[4].some((x) => x.type === "send_checklist")).toBe(true);
    expect(all[6]).toContainEqual({ type: "create_task", taskType: "CONSULTATION_CALLBACK", preferredSlot: "Evening" });
    expect(updates(all[6])).toMatchObject({ status: "QUALIFIED", botStep: "HUMAN", botPaused: true, answers: { "Call time": "Evening" } });
    expect(all[6].some((x) => x.type === "update_lead" && x.data.status === "CONSULTATION_BOOKED")).toBe(true);
    // after the last step the bot says it was the AI assistant and hands the chat to a person
    expect(all[6].filter((x) => x.type === "send_buttons")).toHaveLength(0);
    expect(sentTexts(all[6]).at(-1)).toMatch(/AI assistant.*human agent/);
    expect(all[6]).toContainEqual({ type: "create_task", taskType: "HUMAN_HANDOFF" });
    expect(state.step).toBe("HUMAN");
  });

  it("understands typed answers instead of button taps", () => {
    const { all } = run([text("hi"), text("I want to study in the US"), text("not sure"), text("Sara")]);
    expect(updates(all[1]).visaType).toBe("STUDENT");
    expect(updates(all[2]).timeline).toBe("NOT_SURE");
    expect(updates(all[3]).name).toBe("Sara");
  });

  it("tells the lead when no checklist PDF is configured", () => {
    const a = decide(lead({ step: "city", name: "Ali" }), text("Karachi"), ctx({ hasChecklist: false }));
    expect(a.some((x) => x.type === "send_checklist")).toBe(false);
    expect(sentTexts(a)[0]).toMatch(/team member will share/i);
  });
});

describe("custom scripts", () => {
  const q = (over: Partial<ScriptStep>): ScriptStep => ({
    key: "q", type: "QUESTION", label: "Q", question: "Q?", answerType: "FREE_TEXT", options: [], saveTo: "custom", enabled: true, ...over,
  });

  it("follows an admin-written script with an extra question saved to answers", () => {
    const script = [
      q({ key: "edu", label: "Education", question: "What is your highest education?", answerType: "BUTTONS", options: ["Matric", "Bachelors", "Masters"] }),
      q({ key: "nm", label: "Name", question: "Your name please?", saveTo: "name" }),
    ];
    const { all, state } = run([text("hi"), reply("edu:1", "Bachelors"), text("Hira Malik")], ctx({ script }));
    const ask = all[0].find((x) => x.type === "send_list");
    // 3 options + "Talk to a person" don't fit in 3 buttons, so they come as a list
    expect(ask && ask.type === "send_list" && ask.rows.map((b) => b.id)).toEqual(["edu:0", "edu:1", "edu:2", "human"]);
    expect(updates(all[1]).answers).toEqual({ Education: "Bachelors" });
    expect(updates(all[2])).toMatchObject({ name: "Hira Malik", status: "QUALIFIED", botStep: "HUMAN", botPaused: true });
    expect(sentTexts(all[2]).at(-1)).toMatch(/AI assistant/); // end of the questions → a person takes over
    expect(state.step).toBe("HUMAN");
  });

  it("adds 'Talk to a person' when there are fewer than 3 options", () => {
    const script = [q({ key: "yn", answerType: "BUTTONS", options: ["Yes", "No"] })];
    const a = decide(lead(), text("hi"), ctx({ script }));
    const b = a.find((x) => x.type === "send_buttons");
    expect(b && b.type === "send_buttons" && b.buttons.map((x) => x.id)).toEqual(["yn:0", "yn:1", "human"]);
  });

  it("skips switched-off steps (the editor passes only enabled ones)", () => {
    const script = DEFAULT_SCRIPT.filter((s) => s.key !== "timeline");
    const a = decide(lead({ step: "visa" }), reply("visa:2", "Work visa"), ctx({ script }));
    expect(updates(a).botStep).toBe("name");
  });

  it("resumes at the first unanswered question when the saved step no longer exists", () => {
    const a = decide(lead({ step: "ASK_TIMELINE", filled: { visaType: true } }), text("next year"), ctx());
    expect(updates(a).botStep).toBe("timeline");
    expect(sentTexts(a)[0]).toMatch(/When are you planning/);
  });

  it("puts {{name}} and {{brand}} into questions", () => {
    const a = decide(lead({ step: "name" }), text("Bilal Ahmed"), ctx());
    expect(sentTexts(a)[0]).toBe("Nice to meet you, Bilal Ahmed. Which city are you in?");
  });
});

describe("ready answers", () => {
  it("answers 'fees' and repeats the current question", () => {
    const a = decide(lead({ step: "timeline" }), text("fees kitni hai?"), ctx());
    expect(sentTexts(a)[0]).toMatch(/consultation is free/);
    expect(sentTexts(a)[1]).toMatch(/When are you planning/);
    expect(updates(a).timeline).toBeUndefined();
  });

  it("matches whole words only", () => {
    const a = decide(lead({ step: "name" }), text("Feeroz Khan"), ctx());
    expect(updates(a).name).toBe("Feeroz Khan");
  });

  it("ignores switched-off ready answers", () => {
    const a = decide(lead({ step: "timeline" }), text("fees"), ctx({ readyAnswers: [{ ...DEFAULT_READY_ANSWERS[0], enabled: false }] }));
    expect(sentTexts(a)[0]).toMatch(/select one of the options/);
  });
});

describe("talk to a person", () => {
  it.each(["visa", "timeline", "name", "booking", "DONE"])("hands over from step %s via button and pauses the bot", (step) => {
    const a = decide(lead({ step }), reply("human", "Talk to a person"), ctx());
    expect(updates(a)).toMatchObject({ botPaused: true, botStep: "HUMAN" });
    expect(a).toContainEqual({ type: "create_task", taskType: "HUMAN_HANDOFF" });
    expect(a.some((x) => x.type === "notify_agents")).toBe(true);
  });

  it("typing 'agent' does not hand over: only the option does, and the options are sent again", () => {
    const a = decide(lead({ step: "timeline" }), text("can I talk to an agent please"), ctx());
    expect(updates(a).botPaused).toBeUndefined();
    expect(sentTexts(a)[0]).toMatch(/select one of the options/);
    const list = a.find((x) => x.type === "send_list");
    expect(list && list.type === "send_list" && list.rows.at(-1)?.id).toBe("human");
  });

  it("the person option sends the please-wait message at once", () => {
    const a = decide(lead({ step: "visa" }), reply("human", "Talk to a person"), ctx());
    expect(sentTexts(a)[0]).toMatch(/Please wait for a while/);
  });

  it("stays silent once paused", () => {
    expect(decide(lead({ step: "HUMAN", botPaused: true }), text("hello?"), ctx())).toEqual([]);
  });

  it("'Ask a question' also hands over", () => {
    const a = decide(lead({ step: "booking" }), reply("question"), ctx());
    expect(updates(a).botPaused).toBe(true);
  });
});

describe("opt-out", () => {
  it("STOP marks opted out with one confirmation", () => {
    const a = decide(lead({ step: "name" }), text("STOP"), ctx());
    expect(updates(a).optedOut).toBe(true);
    expect(sentTexts(a)).toHaveLength(1);
  });

  it("works even while a human has the chat", () => {
    expect(updates(decide(lead({ step: "HUMAN", botPaused: true }), text("unsubscribe"), ctx())).optedOut).toBe(true);
  });

  it("sends nothing at all after opting out", () => {
    const l = lead({ step: "name", optedOut: true });
    expect(decide(l, text("hello"), ctx())).toEqual([]);
    expect(decide(l, text("STOP"), ctx())).toEqual([]);
    expect(decide(l, reply("human"), ctx())).toEqual([]);
  });

  it("START opts back in and resumes", () => {
    const a = decide(lead({ step: "name", optedOut: true }), text("start"), ctx());
    expect(updates(a).optedOut).toBe(false);
    expect(sentTexts(a).at(-1)).toMatch(/full name/);
  });

  it("does not treat a sentence containing 'stop' as opt-out", () => {
    expect(updates(decide(lead({ step: "visa" }), text("does the visa stop me working?"), ctx())).optedOut).toBeUndefined();
  });
});

describe("fallback, menu and office hours", () => {
  it("replies politely and repeats the question when it does not understand", () => {
    const a = decide(lead({ step: "visa" }), text("asdfgh"), ctx());
    expect(sentTexts(a)[0]).toMatch(/select one of the options/);
    expect(a.some((x) => x.type === "send_list")).toBe(true);
    expect(updates(a).botStep).toBeUndefined();
  });

  it("'menu' goes back to the first question", () => {
    expect(updates(decide(lead({ step: "booking:slot" }), text("Menu"), ctx())).botStep).toBe("visa");
  });

  it("rejects numbers as a name", () => {
    const a = decide(lead({ step: "name" }), text("12345"), ctx());
    expect(updates(a).name).toBeUndefined();
    expect(sentTexts(a)[0]).toMatch(/letters only/);
  });

  it("sends the away message outside office hours but still runs the flow", () => {
    const a = decide(lead(), text("hi"), ctx({ withinOfficeHours: false }));
    expect(sentTexts(a)[0]).toMatch(/office is closed/);
    expect(updates(a)).toMatchObject({ awayNoticeSent: true, botStep: "visa" });
  });

  it("does not repeat the away message", () => {
    const a = decide(lead(), text("hi"), ctx({ withinOfficeHours: false, awayNoticeRecentlySent: true }));
    expect(sentTexts(a).join(" ")).not.toMatch(/office is closed/);
  });

  it("ignores images/stickers politely", () => {
    expect(sentTexts(decide(lead({ step: "timeline" }), { kind: "other" }, ctx()))[0]).toMatch(/select one of the options/);
  });
});

describe("guide the bot from the dashboard", () => {
  it("askStep hands back to the bot and asks the chosen question", () => {
    const a = askStep("city", ctx(), "Ali");
    expect(updates(a)).toMatchObject({ botStep: "city", botPaused: false });
    expect(sentTexts(a)[0]).toBe("Nice to meet you, Ali. Which city are you in?");
  });

  it("askStep on the checklist resends it and moves on", () => {
    const a = askStep("checklist", ctx(), "Ali");
    expect(a.some((x) => x.type === "send_checklist")).toBe(true);
    expect(updates(a).botStep).toBe("booking");
  });

  it("returns nothing for an unknown step", () => {
    expect(askStep("nope", ctx(), null)).toEqual([]);
  });
});

describe("compliance", () => {
  it("default texts and script pass the safety check", () => {
    for (const v of Object.values(DEFAULT_TEXTS)) expect(complianceProblem(v)).toBeNull();
    for (const s of DEFAULT_SCRIPT) for (const t of [s.label, s.question, ...s.options]) expect(complianceProblem(t)).toBeNull();
    for (const r of DEFAULT_READY_ANSWERS) expect(complianceProblem(r.answer)).toBeNull();
  });

  it.each([
    "We guarantee your visa",
    "100% visa success",
    "Your visa pakka hai",
    "You will get your visa",
  ])("blocks: %s", (t) => {
    expect(complianceProblem(t)).not.toBeNull();
  });

  it.each([
    // Documents may be requested (the bot's Documents step)
    "Please send your passport number",
    "Share your bank statement here",
    "Upload your documents",
    "Apna passport bhejo",
    "No one can guarantee an approval.",
    "We can't promise any result.",
  ])("allows: %s", (t) => {
    expect(complianceProblem(t)).toBeNull();
  });
});

describe("pipeline", () => {
  it("only moves forward", () => {
    expect(isForward("NEW", "QUALIFIED")).toBe(true);
    expect(isForward("CONSULTATION_BOOKED", "QUALIFIED")).toBe(false);
    expect(isForward("CLIENT", "CONSULTATION_BOOKED")).toBe(false);
    expect(isForward("NOT_INTERESTED", "QUALIFIED")).toBe(false);
  });
});

describe("documents step", () => {
  const docs: ScriptStep = {
    key: "docs", type: "DOCUMENTS", label: "Documents", question: "Please send your passport and bank statement.",
    answerType: "FREE_TEXT", options: ["photos", "files"], saveTo: "custom", enabled: true, minFiles: 2, autoTransfer: true,
  };
  const name: ScriptStep = { key: "nm", type: "QUESTION", label: "Name", question: "Your name?", answerType: "FREE_TEXT", options: [], saveTo: "name", enabled: true };
  const c = ctx({ script: [name, docs] });
  const file = (media: "image" | "document" | "video" | "audio" = "document"): BotInput => ({ kind: "media", media });

  it("asks for the documents after the questions, without qualifying yet", () => {
    const a = decide(lead({ step: "nm" }), text("Ali Raza"), c);
    expect(sentTexts(a).at(-1)).toContain("passport and bank statement");
    expect(updates(a)).toMatchObject({ botStep: "docs", docsReceived: 0 });
    expect(updates(a).status).toBeUndefined();
  });

  it("counts files, then qualifies and transfers", () => {
    const first = decide(lead({ step: "docs", docsReceived: 0 }), file("image"), c);
    expect(updates(first)).toEqual({ docsReceived: 1 });
    expect(sentTexts(first)[0]).toContain("1 of 2");
    expect(first.some((x) => x.type === "transfer")).toBe(false);

    const second = decide(lead({ step: "docs", docsReceived: 1 }), file("document"), c);
    expect(updates(second)).toMatchObject({ docsReceived: 2, status: "QUALIFIED", botStep: "DONE", answers: { Documents: "2 files received" } });
    expect(second.at(-1)).toEqual({ type: "transfer", reason: "Qualified: Documents received" });
  });

  it("without auto-transfer, alerts the team and carries on with the script", () => {
    const c2 = ctx({ script: [{ ...docs, minFiles: 1, autoTransfer: false }, DEFAULT_SCRIPT.find((s) => s.type === "BOOKING")!] });
    const a = decide(lead({ step: "docs" }), file(), c2);
    expect(a.some((x) => x.type === "transfer")).toBe(false);
    expect(a.some((x) => x.type === "notify_agents")).toBe(true);
    expect(updates(a).botStep).toBe("booking");
  });

  it("reminds on text, and only counts the kinds of file that were ticked", () => {
    expect(sentTexts(decide(lead({ step: "docs" }), text("ok"), c))[0]).toContain("photos or PDF");
    const photosOnly = ctx({ script: [{ ...docs, options: ["photos"] }] });
    const a = decide(lead({ step: "docs" }), file("document"), photosOnly);
    expect(updates(a).docsReceived).toBeUndefined(); // not counted
    expect(sentTexts(a)[0]).toMatch(/received it/);
  });

  it("transfer text has the number and link", () => {
    const t = makeTextLookup({}, { brand: "Velvet Sky Immigration" });
    const msg = t("transfer_message", { number: "+92 300 1112233", link: "https://wa.me/923001112233" });
    expect(msg).toContain("+92 300 1112233");
    expect(msg).toContain("https://wa.me/923001112233");
  });
});

describe("name and city checks", () => {
  const nameStep = (l: Partial<LeadState> = {}) => lead({ step: "name", ...l });

  it.each(["hey", "ok", "student visa chahiye", "mujhe visa chahiye", "yes"])("does not take %j as a name", (t) => {
    const a = decide(nameStep(), text(t), ctx());
    expect(updates(a).name).toBeUndefined();
    expect(updates(a).botTries).toBe(1);
    expect(sentTexts(a)[0]).toMatch(/type your name/);
  });

  it("takes a real name and tidies it", () => {
    expect(updates(decide(nameStep(), text("muhammad  ali khan"), ctx())).name).toBe("Muhammad Ali Khan");
  });

  it("after 3 tries it saves what was typed, flags it and moves on", () => {
    const a = decide(nameStep({ tries: 2 }), text("ok"), ctx());
    expect(updates(a)).toMatchObject({ name: "ok", answers: { Name: "ok ⚠ please check" }, botStep: "city", botTries: 0 });
  });

  it.each([["lhr", "Lahore"], ["pindi", "Rawalpindi"], ["Bangalore", "Bengaluru"], ["colombo", "Colombo"], ["dhaka city", "Dhaka"], ["Okara", "Okara"], ["Chiniot", "Chiniot"]])(
    "city %j → %j",
    (typed, want) => {
      expect(updates(decide(lead({ step: "city", name: "Ali" }), text(typed), ctx())).city).toBe(want);
    },
  );

  it("does not take a greeting as a city", () => {
    expect(updates(decide(lead({ step: "city", name: "Ali" }), text("hello"), ctx())).city).toBeUndefined();
  });
});

describe("optional parts", () => {
  it("an empty disclaimer sends only the greeting", () => {
    const c = ctx({ t: makeTextLookup({ disclaimer: "" }, { brand: "Velvet Sky Immigration" }) });
    const first = sentTexts(decide(lead(), text("hi"), c))[0];
    expect(first).toContain("Velvet Sky Immigration");
    expect(first).not.toMatch(/legal advice/i);
    expect(first).toBe(first.trim());
  });

  it("all steps off: greets, hands over to a person and leaves the status alone", () => {
    const { state, all } = run([text("hi"), text("hello?")], ctx({ script: [] }));
    expect(sentTexts(all[0])).toHaveLength(2);
    expect(sentTexts(all[0])[1]).toContain("human agent");
    expect(all[0].map((x) => x.type)).toEqual(expect.arrayContaining(["create_task", "notify_agents"]));
    expect(updates(all[0]).status).toBeUndefined();
    expect(state).toMatchObject({ step: "HUMAN", botPaused: true });
    expect(all[1]).toEqual([]); // the bot stays quiet after that
  });

  it("an empty handover message sends nothing, but a person still takes over", () => {
    const c = ctx({ script: [], t: makeTextLookup({ handover_end: "" }, { brand: "Velvet Sky Immigration" }) });
    const a = decide(lead(), text("hi"), c);
    expect(sentTexts(a)).toHaveLength(1); // the greeting
    expect(updates(a)).toEqual({ botStep: "HUMAN", botPaused: true });
    expect(a.map((x) => x.type)).toEqual(expect.arrayContaining(["create_task", "notify_agents"]));
  });

  it("all steps switched off in the middle of a chat: a person takes over, also after a photo", () => {
    for (const input of [text("Ali Khan"), { kind: "media", media: "image" } as BotInput]) {
      const a = decide(lead({ step: "name" }), input, ctx({ script: [] }));
      expect(updates(a)).toEqual({ botStep: "HUMAN", botPaused: true });
    }
  });

  it("a script with only a consultation step doesn't mark new leads as qualified", () => {
    const a = decide(lead(), text("hi"), ctx({ script: DEFAULT_SCRIPT.filter((s) => s.type === "BOOKING") }));
    expect(updates(a).status).toBeUndefined();
  });
});
