// Turns an agent's Roman Urdu / Hindi / Urdu draft into polite English before they send it.
// Uses OpenRouter (an OpenAI-style chat API). The model is set by OPENROUTER_MODEL so it can be
// swapped later without code changes. Only the agent's draft is sent, never the client's chat.

export const DEFAULT_TRANSLATE_MODEL = "meta/muse-ember-1.1:free";
export const TRANSLATE_MAX_CHARS = 2000;
const URL = "https://openrouter.ai/api/v1/chat/completions";
const TIMEOUT_MS = 20_000;

const SYSTEM = [
  "You translate WhatsApp replies written by staff of a visa consultancy.",
  "The input is usually Roman Urdu or Roman Hindi (Urdu/Hindi written in English letters), sometimes Urdu or Hindi script, or mixed with English.",
  "Translate it into clear, polite, natural English suitable for messaging a client.",
  "Keep the same meaning and tone. Do not add promises, greetings or extra information.",
  "Keep names, numbers, dates, amounts, links, emails and emojis exactly as they are.",
  "If the text is already English, only fix grammar and spelling.",
  "Reply with the translated message only: no quotes, no notes, no explanations.",
].join(" ");

export class TranslateError extends Error {}

type Fetch = typeof fetch;

/** The English version of `text`. Throws TranslateError with a message the agent can read. */
export async function translateToEnglish(text: string, fetchImpl: Fetch = fetch): Promise<string> {
  const input = text.trim();
  if (!input) throw new TranslateError("Type a message first.");
  if (input.length > TRANSLATE_MAX_CHARS) {
    throw new TranslateError(`Message is too long to translate (max ${TRANSLATE_MAX_CHARS} characters).`);
  }
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new TranslateError("Translation isn't set up yet (OPENROUTER_API_KEY is missing).");
  const model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL;

  let res: Response;
  try {
    res = await fetchImpl(URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "X-Title": "Visa Leads CRM",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1000,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: input },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
    throw new TranslateError(timedOut ? "Translation took too long. Please try again." : "Could not reach the translation service.");
  }

  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body.error?.message ?? "";
    } catch {
      /* not JSON */
    }
    if (res.status === 429) throw new TranslateError("Translation limit reached for now. Please wait a minute and try again.");
    if (res.status === 401 || res.status === 403) throw new TranslateError("Translation key was rejected. Check OPENROUTER_API_KEY.");
    if (res.status === 400 || res.status === 404) {
      throw new TranslateError(`Translation model "${model}" was not accepted. Check OPENROUTER_MODEL.${detail ? ` (${detail})` : ""}`);
    }
    throw new TranslateError(`Translation failed (${res.status}). Please try again.`);
  }

  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  const out = cleanOutput(data.choices?.[0]?.message?.content ?? "");
  if (!out) throw new TranslateError("The translation came back empty. Please try again.");
  return out;
}

/** Strips wrapping quotes, "Translation:" labels and reasoning blocks some models add. */
export function cleanOutput(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  s = s.replace(/^(english\s+)?translation\s*:\s*/i, "").trim();
  if (s.length >= 2 && /^["“'][\s\S]*["”']$/.test(s)) s = s.slice(1, -1).trim();
  return s;
}
