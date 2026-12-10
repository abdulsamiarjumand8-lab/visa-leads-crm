import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanOutput, DEFAULT_TRANSLATE_MODEL, translateToEnglish } from "@/lib/translate";

const ok = (content: string) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }));
const fail = (status: number, message = "nope") =>
  vi.fn(async () => new Response(JSON.stringify({ error: { message } }), { status }));

describe("translate to English (OpenRouter)", () => {
  const saved = { key: process.env.OPENROUTER_API_KEY, model: process.env.OPENROUTER_MODEL };
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "test-key";
    delete process.env.OPENROUTER_MODEL;
  });
  afterEach(() => {
    for (const [name, value] of [["OPENROUTER_API_KEY", saved.key], ["OPENROUTER_MODEL", saved.model]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("sends the draft with the default model and returns the English text", async () => {
    const f = ok("Your documents have been received.");
    const out = await translateToEnglish("  aap ke documents mil gaye hain ", f as unknown as typeof fetch);
    expect(out).toBe("Your documents have been received.");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(DEFAULT_TRANSLATE_MODEL);
    expect(body.messages[1]).toEqual({ role: "user", content: "aap ke documents mil gaye hain" });
  });

  it("uses OPENROUTER_MODEL when set", async () => {
    process.env.OPENROUTER_MODEL = "some/other-model:free";
    const f = ok("Hi");
    await translateToEnglish("salam", f as unknown as typeof fetch);
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).model).toBe("some/other-model:free");
  });

  it("explains a missing key, empty text and too-long text without calling the API", async () => {
    const f = ok("x");
    delete process.env.OPENROUTER_API_KEY;
    await expect(translateToEnglish("salam", f as unknown as typeof fetch)).rejects.toThrow(/OPENROUTER_API_KEY/);
    process.env.OPENROUTER_API_KEY = "test-key";
    await expect(translateToEnglish("   ", f as unknown as typeof fetch)).rejects.toThrow(/Type a message/);
    await expect(translateToEnglish("a".repeat(2001), f as unknown as typeof fetch)).rejects.toThrow(/too long/);
    expect(f).not.toHaveBeenCalled();
  });

  it("turns API errors into readable messages", async () => {
    await expect(translateToEnglish("salam", fail(429) as unknown as typeof fetch)).rejects.toThrow(/limit/);
    await expect(translateToEnglish("salam", fail(401) as unknown as typeof fetch)).rejects.toThrow(/key was rejected/);
    await expect(translateToEnglish("salam", fail(404, "No endpoints found") as unknown as typeof fetch)).rejects.toThrow(
      /OPENROUTER_MODEL.*No endpoints found/,
    );
    await expect(translateToEnglish("salam", fail(502) as unknown as typeof fetch)).rejects.toThrow(/502/);
    await expect(translateToEnglish("salam", ok("   ") as unknown as typeof fetch)).rejects.toThrow(/empty/);
  });

  it("strips quotes, labels and reasoning blocks from the reply", () => {
    expect(cleanOutput('"We will call you tomorrow."')).toBe("We will call you tomorrow.");
    expect(cleanOutput("Translation: Please send your passport copy.")).toBe("Please send your passport copy.");
    expect(cleanOutput("<think>hmm</think>\nThank you!")).toBe("Thank you!");
    expect(cleanOutput("It's ready")).toBe("It's ready");
  });
});
