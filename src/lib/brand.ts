/**
 * Brand and domain configuration. Nothing here hardcodes the future domain (TutorLink-NG.ng is
 * not registered yet): the public URL, support address and domain label all come from env,
 * so moving to the new domain is a Vercel env change plus DNS, not a code change.
 *
 *   NEXT_PUBLIC_APP_NAME        display name (default "TutorLink-NG")
 *   NEXT_PUBLIC_APP_URL         canonical base URL (already used for links, emails, metadata)
 *   NEXT_PUBLIC_SUPPORT_EMAIL   optional public support address; when unset the app points to
 *                               the in-app Help & support inbox instead of an email address
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "TutorLink-NG";
export const APP_TAGLINE = "Find trusted tutors near you";
export const APP_DESCRIPTION = `${APP_NAME} connects students, parents and guardians with verified tutors in their area and online. Book, pay securely, learn, and grow.`;

export function appBaseUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

/** Host shown in copy, e.g. "tutorlink-kappa.vercel.app" today, "tutorlink.ng" once the domain is live. */
export function appHost() {
  try {
    return new URL(appBaseUrl()).host;
  } catch {
    return "localhost";
  }
}

export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || null;

/** Plain-text way to reach support, for messages that cannot contain a link. */
export function supportContactText() {
  return SUPPORT_EMAIL ? `email ${SUPPORT_EMAIL}` : "use Help & support in the app";
}

/**
 * Where signing in, the logo and the installed app lead: a person's own main workspace, or the
 * public home page. Admins start in Admin (a Super Admin in the command centre); their student and
 * tutor workspaces stay one tap away in the menu.
 */
export function homeHref(user: { isStudent: boolean; isTutor: boolean; adminRole?: string | null } | null | undefined) {
  if (!user) return "/";
  if (user.adminRole) return user.adminRole === "super" ? "/admin/command" : "/admin";
  return user.isStudent ? "/dashboard" : user.isTutor ? "/tutor" : "/";
}
