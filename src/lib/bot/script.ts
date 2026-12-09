// The bot script: an ordered list of steps an admin edits on the Bot page.
// This file has no server imports, so the Bot page preview can run the real bot in the browser.

export type StepType = "QUESTION" | "CHECKLIST" | "BOOKING" | "DOCUMENTS";
export type AnswerKind = "BUTTONS" | "FREE_TEXT";
export type SaveTo = "name" | "city" | "visaType" | "timeline" | "custom";

export interface ScriptStep {
  key: string; // stable id, unique within the brand
  type: StepType;
  label: string; // short name, e.g. "Visa type"; also the key in lead.answers
  question: string; // what the bot says ({{name}}, {{brand}} allowed)
  answerType: AnswerKind;
  options: string[]; // button choices, or call times for BOOKING
  saveTo: SaveTo;
  enabled: boolean;
  /** DOCUMENTS: files needed before the lead counts as qualified */
  minFiles?: number;
  /** DOCUMENTS: move the chat to the auto-transfer number once they arrive */
  autoTransfer?: boolean;
}

export interface ReadyAnswer {
  keywords: string[];
  answer: string;
  enabled: boolean;
}

export const SAVE_TO_LABEL: Record<SaveTo, string> = {
  visaType: "Visa type",
  timeline: "Travel timeline",
  name: "Name",
  city: "City",
  custom: "Extra answer (shown in Details)",
};

/** The script every brand starts with (same flow as Phase 1). */
export const DEFAULT_SCRIPT: ScriptStep[] = [
  {
    key: "visa",
    type: "QUESTION",
    label: "Visa type",
    question: "Which US visa are you interested in?",
    answerType: "BUTTONS",
    options: ["Student visa", "Visitor visa", "Work visa", "Family visa", "Other"],
    saveTo: "visaType",
    enabled: true,
  },
  {
    key: "timeline",
    type: "QUESTION",
    label: "Travel timeline",
    question: "When are you planning to travel?",
    answerType: "BUTTONS",
    options: ["Within 3 months", "3-6 months", "6+ months", "Not sure yet"],
    saveTo: "timeline",
    enabled: true,
  },
  {
    key: "name",
    type: "QUESTION",
    label: "Name",
    question: "Thanks! What is your full name?",
    answerType: "FREE_TEXT",
    options: [],
    saveTo: "name",
    enabled: true,
  },
  {
    key: "city",
    type: "QUESTION",
    label: "City",
    question: "Nice to meet you, {{name}}. Which city are you in?",
    answerType: "FREE_TEXT",
    options: [],
    saveTo: "city",
    enabled: true,
  },
  {
    key: "checklist",
    type: "CHECKLIST",
    label: "Checklist PDF",
    question:
      "Here is your free {{brand}} US visa checklist 📄. It lists the documents usually needed, so you can prepare.",
    answerType: "FREE_TEXT",
    options: [],
    saveTo: "custom",
    enabled: true,
  },
  {
    key: "documents",
    type: "DOCUMENTS",
    label: "Documents",
    question:
      "To check your case, please send clear photos or PDFs of your documents here (for example your passport's first page and any previous visas).",
    answerType: "FREE_TEXT",
    options: ["photos", "files"],
    saveTo: "custom",
    // Off until an admin switches it on and sets the auto-transfer number
    enabled: false,
    minFiles: 1,
    autoTransfer: true,
  },
  {
    key: "booking",
    type: "BOOKING",
    label: "Free consultation",
    question:
      "Would you like a free consultation with one of our advisers? They can look at your situation and explain your options.",
    answerType: "BUTTONS",
    options: ["Morning", "Afternoon", "Evening"],
    saveTo: "custom",
    enabled: true,
  },
];

export const DEFAULT_READY_ANSWERS: ReadyAnswer[] = [
  {
    keywords: ["fee", "fees", "charges", "cost", "kitni", "kitna"],
    answer: "Our consultation is free. An adviser will explain any service fees on the call.",
    enabled: true,
  },
  {
    keywords: ["refusal", "refused", "rejected", "rejection"],
    answer: "Many people apply again after a refusal. An adviser can look at your case on a free call. We can't promise any result.",
    enabled: true,
  },
];

/** WhatsApp limits: 3 reply buttons, 10 list rows; button titles 20 chars, list rows 24. */
export const LIMITS = { buttons: 3, listRows: 10, buttonChars: 20, rowChars: 24, questionChars: 1000 };

export function newStepKey(): string {
  return "s" + Math.random().toString(36).slice(2, 8);
}
