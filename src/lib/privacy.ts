/**
 * Privacy choices a person makes for themselves (`users.privacy`). Each one is checked on the
 * server where the detail leaves it. None of them can hide a person from TutorLink-NG staff,
 * switch off a verification rule or show somebody else's details.
 */
export const PRIVACY_DEFAULTS = {
  /** Who can open the profile photo: anyone, or only people they have a session or a chat with. */
  photo: "everyone" as "everyone" | "contacts",
  /** May Google and other search engines list a tutor's public page? */
  searchEngines: true,
  /** Does a tutor they booked see their level, school and goals? */
  shareLearning: false,
};
export type Privacy = typeof PRIVACY_DEFAULTS;

export function privacyOf(user: { privacy?: Record<string, string | boolean> | null }): Privacy {
  const p = user.privacy ?? {};
  return {
    photo: p.photo === "contacts" ? "contacts" : "everyone",
    searchEngines: p.searchEngines !== false,
    shareLearning: p.shareLearning === true,
  };
}

/** The photo as it may appear on pages anybody can open. */
export const publicAvatar = (user: { avatarUrl: string | null; privacy?: Record<string, string | boolean> | null }) => (privacyOf(user).photo === "everyone" ? user.avatarUrl : null);
