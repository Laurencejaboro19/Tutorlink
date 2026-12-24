"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const MOVED: Record<string, string> = { "#appearance": "/settings/appearance", "#notifications": "/settings/notifications", "#newsletter": "/settings/notifications#newsletter", "#photo": "/profile#photo" };

/** Emails already sent link to /account#notifications and the like. The part after # only reaches the browser. */
export function OldLinks() {
  const router = useRouter();
  useEffect(() => {
    const to = MOVED[window.location.hash];
    if (to) router.replace(to);
  }, [router]);
  return null;
}
