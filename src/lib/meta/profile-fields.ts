// Shared, public profile shape. Credentials and API calls live in whatsapp-profile.ts.
export const categories = [
  ["OTHER", "Other"], ["AUTO", "Automotive"], ["BEAUTY", "Beauty, spa and salon"],
  ["APPAREL", "Clothing and apparel"], ["EDU", "Education"], ["ENTERTAIN", "Entertainment"],
  ["EVENT_PLAN", "Event planning"], ["FINANCE", "Finance"], ["GROCERY", "Grocery"],
  ["GOVT", "Government"], ["HOTEL", "Hotel and lodging"], ["HEALTH", "Health"],
  ["NONPROFIT", "Nonprofit"], ["PROF_SERVICES", "Professional services"],
  ["RETAIL", "Retail"], ["TRAVEL", "Travel and transportation"], ["RESTAURANT", "Restaurant"],
  ["ALCOHOL", "Alcohol"], ["ONLINE_GAMBLING", "Online gambling"],
  ["PHYSICAL_GAMBLING", "Physical gambling"], ["OTC_DRUGS", "Over-the-counter drugs"],
  ["MATRIMONY_SERVICE", "Matrimony service"],
] as const;
export type ProfileFields = {
  about: string;
  description: string;
  address: string;
  email: string;
  vertical: string;
  websites: string[];
};
export type BusinessProfile = ProfileFields & { profile_picture_url: string; revision: string };
export type ProfileChanges = Partial<ProfileFields>;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const profileLimits = { about: 139, description: 256, address: 256, email: 128, website: 256 };
export function changedFields(current: ProfileFields, draft: ProfileFields): ProfileChanges {
  return Object.fromEntries(
    (["about", "description", "address", "email", "vertical", "websites"] as const)
      .filter((key) => JSON.stringify(current[key]) !== JSON.stringify(key === "websites" ? draft.websites.filter(Boolean) : draft[key]))
      .map((key) => [key, key === "websites" ? draft.websites.filter(Boolean) : draft[key]]),
  );
}
