// Safety check run before any bot or team wording is saved or sent
// (script questions, options, ready answers, messages, file captions).
// It blocks wording that promises a visa. Asking for documents (passport, CNIC, bank statement, photos)
// is allowed: the bot's Documents step collects them for the team.

const RULES: { re: RegExp; why: string }[] = [
  { re: /\bguarantee(d|s)?\b/i, why: "mentions a guarantee" },
  { re: /\b100\s*%/i, why: "promises 100%" },
  { re: /\b(sure|certain|confirmed?|pakk[ae])\s+(visa|approval)\b/i, why: "promises a visa" },
  { re: /\bvisa\s+(pakk[ae]|confirm(ed)?|guaranteed?)\b/i, why: "promises a visa" },
  { re: /\b(will|definitely)\s+(get|be)\s+(your\s+)?(visa|approved)\b/i, why: "promises a visa" },
];

/** Returns a reason if the text breaks a rule, otherwise null. */
export function complianceProblem(text: string): string | null {
  // "No one can guarantee an approval" is the disclaimer, not a promise: allow negated phrases.
  const cleaned = text.replace(
    /\b(no one|nobody|cannot|can't|cant|can not|not|never)\s+(can\s+)?(be\s+)?(guarantee\w*|promise\w*)\b[^.?!]*/gi,
    "",
  );
  for (const r of RULES) if (r.re.test(cleaned)) return r.why;
  return null;
}
