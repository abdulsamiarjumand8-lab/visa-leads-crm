// Works out where a new lead came from, using the prefilled first message
// (e.g. "Hi, I saw your student visa ad") and WhatsApp's ad referral data.

export type SourceChannel = "WHATSAPP_DIRECT" | "IG_COMMENT" | "IG_DM" | "FB_COMMENT" | "MESSENGER" | "AD";

export interface DetectedSource {
  channel: SourceChannel;
  detail: string | null;
  refCode: string | null; // e.g. "IG-7K2P", links to an IG/FB touchpoint (Phase 3)
  campaignRef: string | null;
}

/** Referral object WhatsApp includes when someone taps a Click-to-WhatsApp ad. */
export interface WaReferral {
  source_url?: string;
  source_id?: string;
  source_type?: string; // "ad" | "post"
  headline?: string;
  ctwa_clid?: string;
}

const REF_PREFIX: Record<string, SourceChannel> = {
  IC: "IG_COMMENT",
  ID: "IG_DM",
  FC: "FB_COMMENT",
  FM: "MESSENGER",
};

export const REF_RE = /\bref[:#\s-]*([A-Z]{2})-([A-Z0-9]{4,8})\b/i;

export function detectSource(firstText: string | null, referral?: WaReferral | null): DetectedSource {
  const text = firstText ?? "";

  // 1. Our own reference code from an IG/FB auto-reply link
  const ref = text.match(REF_RE);
  if (ref) {
    const prefix = ref[1].toUpperCase();
    const code = `${prefix}-${ref[2].toUpperCase()}`;
    return { channel: REF_PREFIX[prefix] ?? "WHATSAPP_DIRECT", detail: null, refCode: code, campaignRef: code };
  }

  // 2. Click-to-WhatsApp ad (Meta adds a referral object)
  if (referral && (referral.source_type === "ad" || referral.ctwa_clid)) {
    return {
      channel: "AD",
      detail: referral.headline ?? describeAd(text),
      refCode: null,
      campaignRef: referral.source_id ?? referral.ctwa_clid ?? null,
    };
  }

  // 3. Prefilled text such as "Hi, I saw your student visa ad"
  const ad = describeAd(text);
  if (ad) return { channel: "AD", detail: ad, refCode: null, campaignRef: null };

  return { channel: "WHATSAPP_DIRECT", detail: null, refCode: null, campaignRef: null };
}

function describeAd(text: string): string | null {
  const m = text.match(/saw your ([\w\s-]{0,40}?)\s*(ad|advert|advertisement|post|reel|video)\b/i);
  if (!m) return null;
  const what = m[1].trim();
  return what ? `${what} ${m[2].toLowerCase()}` : m[2].toLowerCase();
}
