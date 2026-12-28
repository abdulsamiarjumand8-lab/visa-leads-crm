// Who has the CRM open right now. Every open CRM page reports in once a minute (see OnlinePing).

/** No sign of life for this long = offline. Browsers slow background tabs down to one timer a minute. */
export const ONLINE_WINDOW_MS = 3 * 60_000;

export const onlineSince = (now = new Date()) => new Date(now.getTime() - ONLINE_WINDOW_MS);

export const isOnline = (lastSeenAt: Date | null, now = new Date()) => !!lastSeenAt && lastSeenAt > onlineSince(now);
