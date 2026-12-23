import { APP_NAME } from "./brand";

/**
 * Newsletter content and its email rendering. Pure, so the editor preview, the test email and
 * the real send all use the same code. Written for mail apps: tables, inline styles, one
 * column that shrinks to the phone. Every value is escaped; the only markup writers can use is
 * **bold**, *italic*, [words](address) and lines starting with "- ".
 */
export const DYNAMIC = {
  today_challenge: "This week's challenges",
  my_progress: "The reader's own streak and credits",
  new_tutors: "Tutors who joined recently",
  opportunities: "Open opportunities and events",
  leaderboard: "Top of the leaderboard",
  new_materials: "New study materials",
  moment: "Today's event message",
} as const;
export type DynamicKey = keyof typeof DYNAMIC;

export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "image"; assetId: string; alt: string; href?: string }
  | { type: "button"; label: string; url: string }
  | { type: "divider" }
  | { type: "dynamic"; source: DynamicKey };

export type DynamicItem = { title: string; note?: string; href?: string };
export type DynamicData = Partial<Record<DynamicKey, { heading: string; items: DynamicItem[] }>>;

export const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Links may go to this site ("/tutors") or to https and mailto addresses. */
export const okUrl = (u: string) => /^(https:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/.test(u) && u.length <= 600;
const LINK = /\[([^\]\n]{1,200})\]\(([^)\s]{1,600})\)/g;

export function validateBlocks(blocks: Block[]): string | null {
  if (!Array.isArray(blocks) || !blocks.length) return "Add something to the newsletter first.";
  if (blocks.length > 40) return "Keep it to 40 sections at most.";
  for (const [i, b] of blocks.entries()) {
    const at = `Section ${i + 1}: `;
    if (b.type === "heading" && (!b.text?.trim() || b.text.length > 150)) return `${at}write a heading of up to 150 letters.`;
    if (b.type === "text") {
      if (!b.text?.trim() || b.text.length > 5000) return `${at}write some text, up to 5,000 letters.`;
      for (const m of b.text.matchAll(LINK)) if (!okUrl(m[2])) return `${at}the link "${m[1]}" must start with https:// or /.`;
    }
    if (b.type === "button" && (!b.label?.trim() || b.label.length > 60 || !okUrl(b.url ?? ""))) return `${at}the button needs words and an address starting with https:// or /.`;
    if (b.type === "image" && (!/^[0-9a-f-]{36}$/i.test(b.assetId ?? "") || !b.alt?.trim() || (b.href && !okUrl(b.href)))) return `${at}choose a picture and describe it in words.`;
    if (b.type === "dynamic" && !(b.source in DYNAMIC)) return `${at}choose what to show.`;
    if (!["heading", "text", "image", "button", "divider", "dynamic"].includes(b.type)) return `${at}unknown section.`;
  }
  return null;
}

/** Every address a reader could click, so the server can record them before sending. */
export function blockUrls(blocks: Block[]): string[] {
  const out = new Set<string>();
  for (const b of blocks) {
    if (b.type === "button") out.add(b.url);
    if (b.type === "image" && b.href) out.add(b.href);
    if (b.type === "text") for (const m of b.text.matchAll(LINK)) out.add(m[2]);
  }
  return [...out];
}

export type MergeValues = { first_name: string; streak: string; credits: string };
export const SAMPLE: MergeValues = { first_name: "Ada", streak: "12", credits: "85" };
export const merge = (t: string, v: MergeValues) => t.replace(/\{\{\s*(first_name|streak|credits)\s*\}\}/g, (_, k: keyof MergeValues) => v[k]);

export type RenderOptions = {
  subject: string;
  preheader: string;
  blocks: Block[];
  values: MergeValues;
  dynamic: DynamicData;
  baseUrl: string;
  /** Wrap a link for click counting; the preview leaves links as they are. */
  link?: (url: string) => string;
  unsubscribeUrl?: string;
  openUrl?: string;
};

const F = "font-family:Arial,Helvetica,sans-serif";
const INK = "#1f2733";
const BLUE = "#024ea2";

export function renderNewsletter(o: RenderOptions): { subject: string; html: string; body: string; text: string } {
  const abs = (u: string) => (u.startsWith("/") ? o.baseUrl + u : u);
  const go = (u: string) => abs(o.link ? o.link(u) : u);
  const inline = (raw: string) => {
    const links: string[] = [];
    let s = merge(raw, o.values).replace(LINK, (_, words: string, url: string) => {
      links.push(okUrl(url) ? `<a href="${esc(go(url))}" style="color:${BLUE};text-decoration:underline">${esc(words)}</a>` : esc(words));
      return `\u0000${links.length - 1}\u0000`;
    });
    s = esc(s).replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)]);
  };
  const P = `margin:0 0 14px;${F};font-size:16px;line-height:1.6;color:${INK}`;
  const H = `margin:0 0 12px;${F};font-size:20px;font-weight:bold;line-height:1.3;color:${INK}`;
  const button = (label: string, url: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 20px"><tr><td bgcolor="${BLUE}" style="border-radius:8px"><a href="${esc(go(url))}" style="display:inline-block;padding:13px 24px;${F};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(label)}</a></td></tr></table>`;
  const paragraphs = (t: string) =>
    t.trim().split(/\n{2,}/).map((para) => {
      // A list may follow straight after a line of words.
      const groups: { list: boolean; lines: string[] }[] = [];
      for (const l of para.split("\n")) {
        const list = /^\s*- /.test(l);
        const last = groups.at(-1);
        if (last?.list === list) last.lines.push(l);
        else groups.push({ list, lines: [l] });
      }
      return groups.map((g) => (g.list ? `<ul style="margin:0 0 14px;padding-left:22px;list-style:disc;${F};font-size:16px;line-height:1.6;color:${INK}">${g.lines.map((l) => `<li style="margin-bottom:4px">${inline(l.trim().slice(2))}</li>`).join("")}</ul>` : `<p style="${P}">${g.lines.map(inline).join("<br>")}</p>`)).join("");
    }).join("");
  const plain = (t: string) => merge(t, o.values).replace(LINK, (_, w: string, u: string) => `${w} (${abs(u)})`).replace(/\*\*?([^*\n]+)\*\*?/g, "$1");

  const html: string[] = [];
  const text: string[] = [];
  for (const b of o.blocks) {
    if (b.type === "heading") {
      html.push(`<h2 style="${H}">${esc(merge(b.text, o.values))}</h2>`);
      text.push(merge(b.text, o.values).toUpperCase());
    } else if (b.type === "text") {
      html.push(paragraphs(b.text));
      text.push(plain(b.text));
    } else if (b.type === "button") {
      html.push(button(b.label, b.url));
      text.push(`${b.label}: ${abs(b.url)}`);
    } else if (b.type === "divider") {
      html.push(`<div style="border-top:1px solid #e4e8ee;margin:8px 0 22px;font-size:0;line-height:0">&nbsp;</div>`);
      text.push("---");
    } else if (b.type === "image") {
      const img = `<img src="${esc(o.baseUrl)}/media/${esc(b.assetId)}" alt="${esc(b.alt)}" width="552" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:10px">`;
      html.push(`<div style="margin:0 0 18px">${b.href && okUrl(b.href) ? `<a href="${esc(go(b.href))}">${img}</a>` : img}</div>`);
      text.push(`[${b.alt}]`);
    } else if (b.type === "dynamic") {
      const d = o.dynamic[b.source];
      if (!d?.items.length) continue;
      html.push(`<h2 style="${H}">${esc(d.heading)}</h2><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px">${d.items.map((i) => `<tr><td style="padding:10px 0;border-bottom:1px solid #eef1f5;${F};font-size:15px;line-height:1.45;color:${INK}">${i.href ? `<a href="${esc(abs(i.href))}" style="color:${BLUE};font-weight:bold;text-decoration:none">${esc(i.title)}</a>` : `<strong>${esc(i.title)}</strong>`}${i.note ? `<br><span style="color:#5b6676">${esc(i.note)}</span>` : ""}</td></tr>`).join("")}</table>`);
      text.push([d.heading.toUpperCase(), ...d.items.map((i) => `- ${i.title}${i.note ? `: ${i.note}` : ""}${i.href ? ` ${abs(i.href)}` : ""}`)].join("\n"));
    }
  }
  const subject = merge(o.subject, o.values).replace(/[\r\n]+/g, " ").trim();
  const why = `You get this because you said yes to news from ${APP_NAME}.`;
  const foot = o.unsubscribeUrl ?? "#";
  const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f2f5f9"><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:14px;border:1px solid #e4e8ee"><tr><td style="padding:20px 24px 14px;border-bottom:3px solid #01a09c"><a href="${esc(o.baseUrl)}" style="text-decoration:none"><img src="${esc(o.baseUrl)}/brand/icon-192.png" width="36" height="36" alt="" style="vertical-align:middle;border:0;border-radius:8px"><span style="${F};font-size:21px;font-weight:bold;color:${BLUE};vertical-align:middle">&nbsp;Tutor</span><span style="${F};font-size:21px;font-weight:bold;color:#018784;vertical-align:middle">Link</span><span style="${F};font-size:11px;font-weight:bold;color:#5b6676;vertical-align:super">&nbsp;NG</span></a></td></tr><tr><td style="padding:24px 24px 10px">${html.join("\n")}</td></tr><tr><td style="padding:16px 24px 22px;border-top:1px solid #e4e8ee;${F};font-size:12px;line-height:1.6;color:#5b6676">${esc(why)}<br><a href="${esc(foot)}" style="color:${BLUE}">Unsubscribe</a> at any time. You will still get messages about your account, bookings and payments.<br>${esc(APP_NAME)}, Nigeria</td></tr></table></td></tr></table>`;
  const full = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background-color:#f2f5f9"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(merge(o.preheader, o.values))}</div>${body}${o.openUrl ? `<img src="${esc(o.openUrl)}" width="1" height="1" alt="" style="display:block;border:0">` : ""}</body></html>`;
  return { subject, html: full, body, text: `${text.filter(Boolean).join("\n\n")}\n\n--\n${why}\nUnsubscribe: ${foot}\n${APP_NAME}, Nigeria\n` };
}
