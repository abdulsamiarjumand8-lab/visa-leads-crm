// Bot messages that are NOT part of the question script (greeting, away, errors...).
// Each can be overridden per brand and language on the Bot page → Messages, stored in BotText.
// The questions themselves live in the bot script (see script.ts).
// Placeholders: {{brand}}, {{name}}, {{hours}}, {{slot}}.
//
// Compliance rules for anyone editing these texts (checked automatically on save):
//  - Never promise or imply a guaranteed visa or approval.
//  - Asking for documents is fine (the Documents step does it); never imply a guaranteed result.
//  - The disclaimer is sent with the greeting. A brand can switch it off by saving it empty.

export const DEFAULT_TEXTS = {
  greeting:
    "Assalam-o-Alaikum, and welcome to {{brand}}! 👋\n\nI'm the {{brand}} assistant. I can send you our free US visa checklist and help you book a free consultation with our team.",
  disclaimer:
    "_Please note: this chat gives general guidance only, not legal advice. Visa decisions are made only by the US government, and no one can guarantee an approval._",
  list_button: "Choose an option",
  name_invalid: "Please type your name (letters only), for example: Ali Khan",
  city_invalid: "Please type the name of your city, for example: Lahore",
  text_invalid: "Please type a short answer.",
  checklist_missing: "Our checklist is being updated. A team member will share it with you shortly.",
  booked:
    "Thank you, {{name}}! ✅ Your free consultation request is booked. An adviser will call you ({{slot}}) to confirm the time.",
  ask_slot: "Great! When is the best time for our adviser to call you?",
  ask_question:"Of course. Please type your question and a member of our team will reply here as soon as possible.",
  handoff: "Please wait for a while. Our team member is busy right now and will contact you here shortly. 🙏",
  handover_end:
    "Thank you! 🙏 So far you were chatting with our AI assistant. Please wait a little, a human agent from our team will talk to you here shortly.",
  away:
    "Thanks for messaging {{brand}}. Our office is closed right now (hours: {{hours}}, Pakistan time). You can continue here and our team will get back to you when we open.",
  fallback: "Please select one of the options below 👇 There's no need to type, just tap an option.",
  media_received: "Thank you, we've received it. A member of our team will take a look.",
  voice_received: "Thanks for your voice message. A member of our team will listen to it and reply here.",
  docs_progress: "Thank you, we've received {{received}} of {{needed}}. Please send the rest here.",
  docs_done: "Thank you, we've received your documents. ✅",
  docs_reminder: "Please send your documents here as photos or PDF files.",
  transfer_message:
    "Assalam-o-Alaikum! 🙏 To continue, our adviser will talk to you on this WhatsApp number: {{number}}\n\nTap here to start the chat: {{link}}\n\nThank you for contacting {{brand}}.",
  done: "Thanks, {{name}}! Our team has your details. Is there anything else I can help with?",
  done_no_booking: "Thanks, {{name}}! Our team has your details and will be in touch soon.",
  opted_out: "You have been unsubscribed and won't receive more messages from {{brand}}. If you change your mind, just send START.",
  opted_in: "Welcome back! You're subscribed again.",
  btn_book: "Book a call",
  btn_question: "Ask a question",
  btn_human: "Talk to a person",
} as const;

export type TextKey = keyof typeof DEFAULT_TEXTS;

/** Messages a brand can remove by saving them empty. Any other empty box means "use the standard text". */
export const isOptionalText = (key: string, locale: string) => locale === "en" && (key === "disclaimer" || key === "handover_end");

export const TEXT_HELP: Partial<Record<TextKey, string>> = {
  greeting: "First message to a new lead (the disclaimer is added after it automatically)",
  disclaimer: "Sent under the greeting. Leave empty to send no disclaimer",
  list_button: "Label of the button that opens a list of options (max 20 characters)",
  away: "Sent outside office hours, at most once every 12 hours",
  fallback: "When the client types instead of tapping an option (the options are sent again after it)",
  handoff: "When the client taps Talk to a person. The bot then stays quiet until a team member replies",
  handover_end:
    "After the last question: tells the client a person will take over. Leave empty to send nothing (your team still takes over the chat)",
  media_received: "When the client sends a photo, video or document (the current question is asked again after it)",
  docs_progress: "Documents step: after each file while more are needed. {{received}} and {{needed}} are the counts",
  docs_done: "Documents step: once enough files have arrived",
  docs_reminder: "Documents step: when the client types instead of sending a file",
  transfer_message:
    "Sent when a chat is moved to a team member's number. {{number}} = that number, {{link}} = tap-to-chat link, {{name}} = client's name",
  voice_received: "When the client sends a voice message (the team also gets a task to listen to it)",
  booked: "After the lead picks a call time. {{slot}} = the time they chose",
  btn_book: "Button label (max 20 characters)",
  btn_question: "Button label (max 20 characters)",
  btn_human: "Button label (max 20 characters)",
};

export type TextLookup = (key: TextKey, vars?: Record<string, string | undefined>) => string;

export function fill(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, v: string) => vars[v] ?? "");
}

export function makeTextLookup(
  overrides: Partial<Record<string, string>>,
  baseVars: Record<string, string | undefined> = {},
): TextLookup {
  return (key, vars = {}) => fill(overrides[key] ?? DEFAULT_TEXTS[key], { ...baseVars, ...vars });
}
