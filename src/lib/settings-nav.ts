import type { NavEntry } from "./navigation";

/** The eight parts of Settings, in order. The index page, the side menu and the tests all read this. */
export const SETTINGS_NAV: NavEntry[] = [
  { href: "/settings/appearance", label: "Appearance", icon: "sparkle" },
  { href: "/settings/notifications", label: "Notifications", icon: "bell" },
  { href: "/settings/privacy", label: "Privacy", icon: "shield" },
  { href: "/settings/security", label: "Security", icon: "lock" },
  { href: "/settings/region", label: "Language & region", icon: "clock" },
  { href: "/settings/learning", label: "Learning & reminders", icon: "flame" },
  { href: "/settings/account", label: "Account", icon: "user" },
  { href: "/settings/help", label: "Help & support", icon: "help" },
];
