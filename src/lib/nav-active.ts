/** The one menu entry that matches this page best: the longest address that is this page or a parent of it. */
export function activeHref(pathname: string, items: { href: string; exact?: boolean }[]): string | null {
  let best: string | null = null;
  for (const { href, exact } of items) {
    const path = href.split(/[?#]/)[0];
    const hit = pathname === path || (!exact && path !== "/" && pathname.startsWith(path + "/"));
    if (hit && (best === null || path.length > best.split(/[?#]/)[0].length)) best = href;
  }
  return best;
}
