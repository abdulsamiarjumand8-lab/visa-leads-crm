// Same colour for the same person every time, like WhatsApp's default avatars.
const AVATAR_COLORS = ["#6a7175", "#00a884", "#53bdeb", "#a78bfa", "#f59e0b", "#ef6f6c", "#06b6d4", "#84cc16"];

export const avatarColor = (seed: string) =>
  AVATAR_COLORS[[...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR_COLORS.length];

export const initialsOf = (name: string) =>
  name.startsWith("+") ? "#" : name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
