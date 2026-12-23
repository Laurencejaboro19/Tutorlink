import type { AnimationKey, MotifKey } from "@/lib/moments";

/** Small drawings for TutorLink Moments. They read the event's colours from --m-a and --m-b, so light and dark both work. */
const A = "var(--m-a)";
const B = "var(--m-b)";

function Shape({ name }: { name: MotifKey }) {
  switch (name) {
    case "tree":
      return (
        <>
          <rect x="28" y="50" width="8" height="9" rx="1.5" fill="#8a5a33" />
          <path d="M32 10 46 27H18Z M32 20 50 39H14Z M32 31 54 52H10Z" fill="#15803d" />
          <path d="M22 27c6 4 14 4 20 0M17 40c9 5 21 5 30 0" stroke="#fde68a" strokeWidth="2" fill="none" strokeLinecap="round" />
          <circle cx="25" cy="35" r="2.6" fill="#dc2626" /><circle cx="39" cy="46" r="2.6" fill="#dc2626" /><circle cx="24" cy="47" r="2.6" fill="#fbbf24" /><circle cx="37" cy="33" r="2.6" fill="#60a5fa" />
          <path d="m32 3 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L24.8 8.3l5-.7Z" fill="#fbbf24" />
        </>
      );
    case "fireworks":
      return (
        <g strokeLinecap="round" strokeWidth="3" fill="none">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((r) => (
            <path key={r} d="M32 18V7" stroke={r % 90 ? B : A} transform={`rotate(${r} 32 28)`} />
          ))}
          <circle cx="32" cy="28" r="3" fill={B} stroke="none" />
          <path d="M32 38c0 8-4 13-4 21" stroke={A} opacity=".45" />
          <path d="M12 44v5M9.5 46.5h5M52 45v5M49.5 47.5h5" stroke={B} strokeWidth="2" />
        </g>
      );
    case "heart":
      return (
        <>
          <path d="M32 55S9 41 9 25c0-8 6-13 12-13 5 0 9 3 11 7 2-4 6-7 11-7 6 0 12 5 12 13 0 16-23 30-23 30Z" fill={A} />
          <path d="M17 26c0-4 2-7 6-7" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".7" />
        </>
      );
    case "egg":
      return (
        <>
          <path d="M32 7c10 0 18 17 18 29a18 18 0 0 1-36 0C14 24 22 7 32 7Z" fill={B} />
          <path d="m15 32 5-5 6 5 6-5 6 5 6-5 5 5" stroke={A} strokeWidth="3.5" fill="none" strokeLinejoin="round" />
          <path d="M16 43c10 4 22 4 32 0" stroke="#fff" strokeWidth="3" fill="none" opacity=".85" />
          <circle cx="26" cy="19" r="2.5" fill={A} /><circle cx="37" cy="18" r="2.5" fill={A} />
        </>
      );
    case "bloom":
      return (
        <>
          <path d="M32 36v23M32 50c-6 0-10-3-11-8 6 0 10 3 11 8Zm0-3c6 0 9-3 10-8-6 0-9 3-10 8Z" stroke="#15803d" strokeWidth="2" fill="#15803d" />
          {[0, 72, 144, 216, 288].map((r) => (
            <ellipse key={r} cx="32" cy="13" rx="7" ry="10" fill={A} transform={`rotate(${r} 32 24)`} />
          ))}
          <circle cx="32" cy="24" r="6" fill={B} />
        </>
      );
    case "spark":
      return (
        <>
          <path d="m32 6 7 16 17 2-13 11 4 17-15-9-15 9 4-17L8 24l17-2Z" fill={B} />
          <path d="M32 18v16m-6-7h12" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <path d="M10 56h44" stroke={A} strokeWidth="4" strokeLinecap="round" />
        </>
      );
    case "board":
      return (
        <>
          <rect x="5" y="11" width="44" height="31" rx="3" fill="#8a5a33" /><rect x="8.5" y="14.5" width="37" height="24" rx="1.5" fill={A} />
          <path d="M14 22h12M14 28h20M14 34h8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".9" />
          <path d="M48 38c-3-2-9-1-9 6 0 6 4 11 7 11 1 0 2-1 3-1s2 1 3 1c3 0 7-5 7-11 0-7-7-8-11-6Z" fill={B} /><path d="M49 37c0-3 1-5 4-6" stroke="#15803d" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        </>
      );
    case "balloons":
      return (
        <>
          <path d="M20 35c0 10 9 12 11 24M44 33c0 12-9 14-12 26M32 27v32" stroke="var(--color-ink-300)" strokeWidth="1.5" fill="none" />
          <ellipse cx="19" cy="24" rx="9" ry="11" fill={A} /><ellipse cx="45" cy="22" rx="9" ry="11" fill={B} /><ellipse cx="32" cy="16" rx="9" ry="11" fill="#fbbf24" />
          <path d="M28 11c1-2 2-3 4-3" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" />
        </>
      );
    case "earth":
      return (
        <>
          <circle cx="30" cy="35" r="22" fill={B} />
          <path d="M14 26c5-6 11-9 17-9 1 4-4 5-3 9 2 3 7 1 8 5 0 5-7 5-8 10 0 4-3 6-6 4-5-4-9-11-8-19ZM40 42c3-3 8-4 11-3-2 6-6 11-11 13-2-3-2-7 0-10Z" fill={A} />
          <path d="M41 21c0-10 7-16 18-16 0 11-7 17-18 16Zm0 0 9-8" fill="#4ade80" stroke="#15803d" strokeWidth="1.8" strokeLinejoin="round" />
        </>
      );
    case "flask":
      return (
        <>
          <path d="M25 8h14M28 8v16L13 50a6 6 0 0 0 5 8h28a6 6 0 0 0 5-8L36 24V8" fill="none" stroke={A} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M21 41h22l6 10a3 3 0 0 1-3 4H18a3 3 0 0 1-3-4Z" fill={B} opacity=".85" />
          <circle cx="28" cy="48" r="2.5" fill="#fff" /><circle cx="37" cy="45" r="1.8" fill="#fff" /><circle cx="33" cy="33" r="2" fill={B} />
        </>
      );
    case "books":
      return (
        <>
          <rect x="8" y="43" width="46" height="11" rx="2" fill={A} /><path d="M14 43v11" stroke="#fff" strokeWidth="2" />
          <rect x="12" y="31" width="42" height="11" rx="2" fill={B} /><path d="M18 31v11" stroke="#fff" strokeWidth="2" />
          <path d="M31 27C25 21 17 20 9 21V9c8-1 16 0 22 6 6-6 14-7 22-6v12c-8-1-16 0-22 6Z" fill="#fff" stroke={A} strokeWidth="2.5" strokeLinejoin="round" /><path d="M31 15v12" stroke={A} strokeWidth="2.5" />
        </>
      );
    case "flag":
      return (
        <>
          <path d="M12 6v53" stroke="#8a5a33" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M14 10c13-6 24 6 40 0v28c-16 6-27-6-40 0Z" fill="#fff" stroke="var(--color-ink-200)" />
          <path d="M14 10c5-2 9-2 13-1v28c-4-1-8-1-13 1ZM41 12c4 0 8 0 13-2v28c-5 2-9 2-13 2Z" fill="#008751" />
        </>
      );
    case "lantern":
      return (
        <>
          <path d="M28 6a22 22 0 1 0 16 38A19 19 0 0 1 28 6Z" fill={B} />
          <path d="M46 8v8M40 20h12l3 5-3 15H40l-3-15Z" fill={A} stroke={A} strokeWidth="2" strokeLinejoin="round" /><rect x="43" y="25" width="6" height="10" rx="3" fill="#fde68a" />
        </>
      );
    default:
      return <path d="m32 6 8 17 18 2-14 13 4 19-16-10-16 10 4-19L6 25l18-2Z" fill={B} />;
  }
}

export function Motif({ name, size = 64, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <Shape name={name as MotifKey} />
    </svg>
  );
}

const BIT: Record<Exclude<AnimationKey, "none">, { move: "fall" | "rise" | "drift" | "burst" | "twinkle"; el: React.ReactNode }> = {
  snow: { move: "fall", el: <path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M12 5.5 9.5 3.5M12 5.5l2.5-2M12 18.5l-2.5 2M12 18.5l2.5 2" stroke="var(--m-flake)" strokeWidth="1.8" strokeLinecap="round" fill="none" /> },
  petals: { move: "fall", el: <path d="M12 3c6 4 6 12 0 18C6 15 6 7 12 3Z" fill={A} opacity=".7" /> },
  leaves: { move: "fall", el: <path d="M4 20C4 9 10 4 20 4c0 11-6 16-16 16Zm0 0L15 9" fill={A} stroke={B} strokeWidth="1.2" /> },
  confetti: { move: "fall", el: <rect x="7" y="4" width="9" height="15" rx="2" fill="currentColor" /> },
  pages: { move: "fall", el: <><rect x="4" y="3" width="15" height="18" rx="2" fill="var(--color-surface)" stroke={A} strokeWidth="1.5" /><path d="M8 8h7M8 12h7M8 16h4" stroke={B} strokeWidth="1.5" strokeLinecap="round" /></> },
  hearts: { move: "rise", el: <path d="M12 21S3 15.5 3 9c0-3 2-5 4.7-5C9.7 4 11.2 5 12 6.8 12.8 5 14.3 4 16.3 4 19 4 21 6 21 9c0 6.5-9 12-9 12Z" fill={A} opacity=".8" /> },
  balloons: { move: "rise", el: <><ellipse cx="12" cy="9" rx="6" ry="7.5" fill="currentColor" /><path d="M12 17v6" stroke="var(--color-ink-300)" /></> },
  molecules: { move: "drift", el: <g stroke={A} strokeWidth="1.5"><path d="m12 5 6 3.5v7L12 19l-6-3.5v-7Z" fill="none" /><circle cx="12" cy="5" r="2.2" fill={B} stroke="none" /><circle cx="18" cy="15.5" r="2.2" fill={B} stroke="none" /><circle cx="6" cy="15.5" r="2.2" fill={A} stroke="none" /></g> },
  stars: { move: "twinkle", el: <path d="m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2Z" fill={B} /> },
  fireworks: { move: "burst", el: <g strokeWidth="1.6" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map((r) => <path key={r} d="M12 8V2.5" stroke={r % 90 ? B : A} transform={`rotate(${r} 12 12)`} />)}</g> },
};

/** Fixed positions, so the server and the browser draw the same thing. */
const SPOTS = [[4, 0, 16], [13, 5, 11], [22, 2.4, 20], [31, 7.2, 13], [40, 1.2, 17], [49, 4.4, 11], [58, 8.2, 19], [66, 2.9, 13], [75, 6.3, 16], [84, 0.8, 12], [91, 3.8, 20], [97, 7.6, 12]] as const;

/**
 * Moving decoration behind content. Transform and opacity only, a dozen shapes at most, stops
 * after a few passes, and is not shown at all with reduced motion, data saver or a weak phone.
 */
export function MomentParticles({ kind, count = 12 }: { kind: string; count?: number }) {
  const bit = kind === "none" ? null : BIT[kind as keyof typeof BIT];
  if (!bit) return null;
  return (
    <div className={`tl-bits tl-bits-${bit.move}`} aria-hidden="true">
      {SPOTS.slice(0, count).map(([x, delay, size], i) => (
        <span key={i} style={{ left: `${x}%`, top: bit.move === "burst" || bit.move === "twinkle" || bit.move === "drift" ? `${8 + ((i * 37) % 70)}%` : undefined, animationDelay: `${delay}s`, animationDuration: bit.move === "burst" ? "2.8s" : bit.move === "twinkle" ? `${2.5 + (i % 3)}s` : `${9 + (i % 4) * 1.5}s`, color: ["var(--m-a)", "var(--m-b)", "#fbbf24", "#60a5fa"][i % 4] }}>
          <svg width={size + (bit.move === "burst" ? 26 : 4)} height={size + (bit.move === "burst" ? 26 : 4)} viewBox="0 0 24 24" fill="none">
            {bit.el}
          </svg>
        </span>
      ))}
    </div>
  );
}
