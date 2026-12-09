// Which country a WhatsApp number belongs to, from its calling code (+92 → Pakistan).
// This is the country of the SIM, not where the person is right now.
// No server imports: used in the chat list (browser) and on server pages.

export interface PhoneCountry {
  /** ISO code, e.g. "PK" ("US/CA" style when two countries share the number range) */
  iso: string;
  name: string;
  flag: string;
}

// Calling code → [ISO code, country name]. Longest code wins, so +880 beats +88.
const CODES: Record<string, [string, string]> = {
  // South Asia (the countries we advertise in first)
  "92": ["PK", "Pakistan"], "91": ["IN", "India"], "94": ["LK", "Sri Lanka"], "880": ["BD", "Bangladesh"],
  "977": ["NP", "Nepal"], "93": ["AF", "Afghanistan"], "975": ["BT", "Bhutan"], "960": ["MV", "Maldives"],
  // Gulf & Middle East
  "971": ["AE", "UAE"], "966": ["SA", "Saudi Arabia"], "974": ["QA", "Qatar"], "965": ["KW", "Kuwait"],
  "968": ["OM", "Oman"], "973": ["BH", "Bahrain"], "962": ["JO", "Jordan"], "961": ["LB", "Lebanon"],
  "963": ["SY", "Syria"], "964": ["IQ", "Iraq"], "98": ["IR", "Iran"], "967": ["YE", "Yemen"], "972": ["IL", "Israel"],
  "970": ["PS", "Palestine"], "90": ["TR", "Turkey"],
  // East & South-East Asia
  "86": ["CN", "China"], "852": ["HK", "Hong Kong"], "853": ["MO", "Macau"], "886": ["TW", "Taiwan"],
  "81": ["JP", "Japan"], "82": ["KR", "South Korea"], "850": ["KP", "North Korea"], "976": ["MN", "Mongolia"],
  "60": ["MY", "Malaysia"], "65": ["SG", "Singapore"], "62": ["ID", "Indonesia"], "63": ["PH", "Philippines"],
  "66": ["TH", "Thailand"], "84": ["VN", "Vietnam"], "855": ["KH", "Cambodia"], "856": ["LA", "Laos"],
  "95": ["MM", "Myanmar"], "673": ["BN", "Brunei"], "670": ["TL", "Timor-Leste"],
  // Central Asia & Caucasus
  "998": ["UZ", "Uzbekistan"], "992": ["TJ", "Tajikistan"], "993": ["TM", "Turkmenistan"], "996": ["KG", "Kyrgyzstan"],
  "994": ["AZ", "Azerbaijan"], "995": ["GE", "Georgia"], "374": ["AM", "Armenia"],
  // Europe
  "44": ["GB", "United Kingdom"], "353": ["IE", "Ireland"], "33": ["FR", "France"], "49": ["DE", "Germany"],
  "39": ["IT", "Italy"], "34": ["ES", "Spain"], "351": ["PT", "Portugal"], "31": ["NL", "Netherlands"],
  "32": ["BE", "Belgium"], "352": ["LU", "Luxembourg"], "41": ["CH", "Switzerland"], "43": ["AT", "Austria"],
  "45": ["DK", "Denmark"], "46": ["SE", "Sweden"], "47": ["NO", "Norway"], "358": ["FI", "Finland"],
  "354": ["IS", "Iceland"], "48": ["PL", "Poland"], "420": ["CZ", "Czechia"], "421": ["SK", "Slovakia"],
  "36": ["HU", "Hungary"], "40": ["RO", "Romania"], "359": ["BG", "Bulgaria"], "30": ["GR", "Greece"],
  "357": ["CY", "Cyprus"], "356": ["MT", "Malta"], "385": ["HR", "Croatia"], "386": ["SI", "Slovenia"],
  "381": ["RS", "Serbia"], "387": ["BA", "Bosnia and Herzegovina"], "382": ["ME", "Montenegro"],
  "389": ["MK", "North Macedonia"], "355": ["AL", "Albania"], "383": ["XK", "Kosovo"], "373": ["MD", "Moldova"],
  "380": ["UA", "Ukraine"], "375": ["BY", "Belarus"], "370": ["LT", "Lithuania"], "371": ["LV", "Latvia"],
  "372": ["EE", "Estonia"], "376": ["AD", "Andorra"], "377": ["MC", "Monaco"], "378": ["SM", "San Marino"],
  "423": ["LI", "Liechtenstein"], "350": ["GI", "Gibraltar"],
  // Africa
  "20": ["EG", "Egypt"], "212": ["MA", "Morocco"], "213": ["DZ", "Algeria"], "216": ["TN", "Tunisia"],
  "218": ["LY", "Libya"], "249": ["SD", "Sudan"], "211": ["SS", "South Sudan"], "251": ["ET", "Ethiopia"],
  "252": ["SO", "Somalia"], "253": ["DJ", "Djibouti"], "291": ["ER", "Eritrea"], "254": ["KE", "Kenya"],
  "255": ["TZ", "Tanzania"], "256": ["UG", "Uganda"], "250": ["RW", "Rwanda"], "257": ["BI", "Burundi"],
  "234": ["NG", "Nigeria"], "233": ["GH", "Ghana"], "225": ["CI", "Côte d'Ivoire"], "221": ["SN", "Senegal"],
  "223": ["ML", "Mali"], "226": ["BF", "Burkina Faso"], "227": ["NE", "Niger"], "228": ["TG", "Togo"],
  "229": ["BJ", "Benin"], "224": ["GN", "Guinea"], "232": ["SL", "Sierra Leone"], "231": ["LR", "Liberia"],
  "220": ["GM", "Gambia"], "245": ["GW", "Guinea-Bissau"], "238": ["CV", "Cape Verde"], "222": ["MR", "Mauritania"],
  "237": ["CM", "Cameroon"], "235": ["TD", "Chad"], "236": ["CF", "Central African Republic"],
  "241": ["GA", "Gabon"], "242": ["CG", "Congo"], "243": ["CD", "DR Congo"], "240": ["GQ", "Equatorial Guinea"],
  "239": ["ST", "São Tomé and Príncipe"], "244": ["AO", "Angola"], "260": ["ZM", "Zambia"], "263": ["ZW", "Zimbabwe"],
  "265": ["MW", "Malawi"], "258": ["MZ", "Mozambique"], "261": ["MG", "Madagascar"], "230": ["MU", "Mauritius"],
  "248": ["SC", "Seychelles"], "269": ["KM", "Comoros"], "27": ["ZA", "South Africa"], "264": ["NA", "Namibia"],
  "267": ["BW", "Botswana"], "266": ["LS", "Lesotho"], "268": ["SZ", "Eswatini"],
  // Americas
  "52": ["MX", "Mexico"], "55": ["BR", "Brazil"], "54": ["AR", "Argentina"], "56": ["CL", "Chile"],
  "57": ["CO", "Colombia"], "51": ["PE", "Peru"], "58": ["VE", "Venezuela"], "593": ["EC", "Ecuador"],
  "591": ["BO", "Bolivia"], "595": ["PY", "Paraguay"], "598": ["UY", "Uruguay"], "592": ["GY", "Guyana"],
  "597": ["SR", "Suriname"], "501": ["BZ", "Belize"], "502": ["GT", "Guatemala"], "503": ["SV", "El Salvador"],
  "504": ["HN", "Honduras"], "505": ["NI", "Nicaragua"], "506": ["CR", "Costa Rica"], "507": ["PA", "Panama"],
  "53": ["CU", "Cuba"], "509": ["HT", "Haiti"],
  // Oceania
  "61": ["AU", "Australia"], "64": ["NZ", "New Zealand"], "679": ["FJ", "Fiji"], "675": ["PG", "Papua New Guinea"],
  // Russia shares +7 with Kazakhstan (see below)
};

/** +1 area codes that are not the US (Canada, the Caribbean). Everything else on +1 is the US. */
const NANP: Record<string, [string, string]> = {};
const CANADA = "204 226 236 249 250 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905";
for (const a of CANADA.split(" ")) NANP[a] = ["CA", "Canada"];
const CARIBBEAN: [string, string, string][] = [
  ["876", "JM", "Jamaica"], ["868", "TT", "Trinidad and Tobago"], ["246", "BB", "Barbados"], ["242", "BS", "Bahamas"],
  ["809", "DO", "Dominican Republic"], ["829", "DO", "Dominican Republic"], ["849", "DO", "Dominican Republic"],
  ["787", "PR", "Puerto Rico"], ["939", "PR", "Puerto Rico"], ["441", "BM", "Bermuda"], ["345", "KY", "Cayman Islands"],
];
for (const [a, iso, name] of CARIBBEAN) NANP[a] = [iso, name];

/** 🇵🇰 from "PK". */
export function flagOf(iso: string): string {
  if (!/^[A-Z]{2}$/.test(iso)) return "🌐";
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const make = ([iso, name]: [string, string]): PhoneCountry => ({ iso, name, flag: flagOf(iso) });

/** The country of a WhatsApp number (digits, with or without +), or null if the code is unknown. */
export function countryOfNumber(number: string): PhoneCountry | null {
  const d = number.replace(/\D/g, "");
  if (d.length < 6) return null;
  if (d.startsWith("1")) return make(NANP[d.slice(1, 4)] ?? ["US", "United States"]);
  // +7: 76x/77x is Kazakhstan, the rest Russia
  if (d.startsWith("7")) return make(/^7[67]/.test(d) ? ["KZ", "Kazakhstan"] : ["RU", "Russia"]);
  for (const len of [3, 2]) {
    const hit = CODES[d.slice(0, len)];
    if (hit) return make(hit);
  }
  return null;
}
