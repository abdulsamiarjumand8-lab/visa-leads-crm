// Checks for the typed "name" and "city" answers. The bot can't really know a name, so this
// only rejects the obvious non-answers ("hi", "ok", "student visa chahiye") and fixes the
// spelling of well-known cities. No server imports: the Bot page preview runs this too.

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Words that are never a name or a city: greetings, yes/no, visa words, requests. */
const NOT_A_NAME = new Set([
  // greetings and small talk
  "hi", "hii", "hey", "hello", "helo", "salam", "salaam", "aoa", "assalam", "assalamualaikum", "assalamoalaikum",
  "alaikum", "walaikum", "walaikumsalam", "thanks", "thank", "thankyou", "thx", "ty", "welcome", "good", "morning",
  "evening", "night", "bye", "please", "pls", "plz", "sir", "madam", "mam", "bhai", "dear", "test", "testing",
  // yes / no
  "ok", "okay", "k", "yes", "yeah", "yep", "no", "nope", "ji", "jee", "g", "haan", "han", "hn", "nahi", "nai", "na",
  // visa / request words
  "visa", "visas", "student", "study", "visit", "visitor", "tourist", "work", "job", "family", "usa", "us", "america",
  "american", "apply", "applying", "need", "want", "chahiye", "chahie", "karna", "karni", "krna", "krni", "hai", "hain",
  "mujhe", "mjhe", "mera", "meri", "mein", "main", "info", "information", "details", "detail", "price", "fee", "fees",
  "agent", "human", "person", "help", "menu", "start", "stop", "question", "what", "how", "why", "when", "where", "kya",
  "kaise", "kab", "kahan", "name", "city",
]);

const NAME_RE = /^[\p{L}][\p{L}' .-]{1,59}$/u;
const CITY_RE = /^[\p{L}][\p{L}' .-]{1,49}$/u;

const words = (s: string) => norm(s).split(/[\s.-]+/).filter(Boolean);
const titleCase = (s: string) =>
  norm(s).replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());

/** A cleaned-up name, or null if it doesn't look like one. */
export function checkName(text: string): string | null {
  if (!NAME_RE.test(text.trim())) return null;
  const w = words(text);
  if (w.length === 0 || w.length > 4) return null;
  if (w.some((x) => NOT_A_NAME.has(x))) return null;
  return titleCase(text);
}

/**
 * Big cities in the countries we advertise in, with common short forms and misspellings.
 * Key = how people type it (lower case), value = the proper name.
 */
const CITY_FIXES: Record<string, string> = {};
const CITIES: [string, string[]][] = [
  // Pakistan
  ["Lahore", ["lhr", "lahor", "lahour", "lahor city"]],
  ["Karachi", ["khi", "krachi", "karachii"]],
  ["Islamabad", ["isb", "isl", "islamabd", "islambad", "islamaabad"]],
  ["Rawalpindi", ["pindi", "rwp", "rawalpndi", "rawlpindi"]],
  ["Faisalabad", ["fsd", "faislabad", "faisalbad", "lyallpur"]],
  ["Multan", ["mltn", "multaan"]],
  ["Peshawar", ["pesh", "pishawar", "peshawer"]],
  ["Quetta", ["queta", "kwetta"]],
  ["Sialkot", ["skt", "sialkoot"]],
  ["Gujranwala", ["grw", "gujranwla", "gujrawala"]],
  ["Hyderabad", ["hyd", "hydrabad", "haiderabad"]],
  ["Sargodha", ["sargoda"]],
  ["Bahawalpur", ["bwp", "bahawalpor"]],
  ["Sukkur", ["sukker"]],
  ["Abbottabad", ["abbotabad", "abbottabad", "abtabad", "atd"]],
  ["Mardan", []],
  ["Gujrat", []],
  ["Sheikhupura", ["shekhupura"]],
  ["Jhelum", []],
  ["Sahiwal", []],
  ["Okara", []],
  ["Kasur", ["qasur"]],
  ["Rahim Yar Khan", ["ryk", "rahimyarkhan"]],
  ["Dera Ghazi Khan", ["dgk", "dg khan"]],
  ["Dera Ismail Khan", ["dik", "di khan"]],
  ["Mirpur", ["mirpur ajk"]],
  ["Muzaffarabad", ["muzafarabad"]],
  ["Swat", ["mingora"]],
  // India
  ["Delhi", ["new delhi", "dilli", "dehli"]],
  ["Mumbai", ["bombay", "mumbay"]],
  ["Bengaluru", ["bangalore", "banglore", "blr"]],
  ["Hyderabad", []],
  ["Chennai", ["madras"]],
  ["Kolkata", ["calcutta", "kolkatta"]],
  ["Ahmedabad", ["ahmdabad", "amdavad"]],
  ["Pune", ["poona"]],
  ["Jaipur", []],
  ["Lucknow", []],
  ["Chandigarh", []],
  ["Amritsar", []],
  ["Ludhiana", []],
  ["Jalandhar", ["jullundur"]],
  ["Surat", []],
  ["Kochi", ["cochin"]],
  // Sri Lanka
  ["Colombo", ["colombu"]],
  ["Kandy", []],
  ["Galle", []],
  ["Jaffna", []],
  ["Negombo", []],
  // Bangladesh
  ["Dhaka", ["dacca", "dhakka"]],
  ["Chattogram", ["chittagong", "ctg"]],
  ["Sylhet", []],
  ["Khulna", []],
  ["Rajshahi", []],
  // Nepal
  ["Kathmandu", ["ktm", "kathmandoo"]],
  ["Pokhara", []],
  ["Lalitpur", ["patan"]],
  ["Biratnagar", []],
];
for (const [name, aliases] of CITIES) {
  CITY_FIXES[name.toLowerCase()] = name;
  for (const a of aliases) CITY_FIXES[a] = name;
}

/** A cleaned-up city name (known cities get their proper spelling), or null if it doesn't look like one. */
export function checkCity(text: string): string | null {
  const s = norm(text).replace(/[.!]+$/, "").replace(/\s+(city|shehar|sheher|shahar)$/, "");
  if (CITY_FIXES[s]) return CITY_FIXES[s];
  if (!CITY_RE.test(text.trim())) return null;
  const w = words(s);
  if (w.length === 0 || w.length > 3) return null;
  if (w.some((x) => NOT_A_NAME.has(x))) return null;
  return titleCase(s);
}
