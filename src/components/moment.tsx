import Link from "next/link";
import { shadeStyle } from "@/lib/moments";
import { currentMoments, type Moment } from "@/server/moments";
import { DoodleButton } from "./doodle-button";
import { MomentParticles, Motif } from "./moment-art";
import { MomentLine } from "./moment-line";

/** The logo dressed for the day: the real mark, with the event's drawing resting on its corner. */
export function DoodleArt({ m, height = 84 }: { m: Pick<Moment, "doodleUrl" | "motif" | "name">; height?: number }) {
  if (m.doodleUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={m.doodleUrl} alt={`TutorLink-NG logo for ${m.name}`} style={{ height, width: "auto", maxWidth: height * 2.6 }} className="object-contain" />;
  }
  return (
    <span className="relative inline-block" style={{ height, width: height * 1.4 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo-192.webp" alt="" style={{ height, width: "auto" }} />
      <Motif name={m.motif} size={Math.round(height * 0.52)} className="absolute -right-2 -top-2 rotate-12 drop-shadow" />
    </span>
  );
}

export const interactionHint = (m: Pick<Moment, "interaction">) => ({ none: null, fact: "Tap the logo for a fact", quiz: "Tap the logo for a question", challenge: "Tap the logo for today's challenge" })[m.interaction.type];

/** The message, doodle and link, shared by the homepage, the dashboards and the admin preview. */
export function MomentGreeting({ m, height }: { m: Moment; height?: number }) {
  return (
    <div className="flex items-center gap-4">
      <DoodleButton interaction={m.interaction} name={m.name}>
        <DoodleArt m={m} height={height} />
      </DoodleButton>
      <div className="min-w-0">
        <p className="font-semibold text-ink-900">{m.message}</p>
        <p className="text-sm text-ink-600">
          {interactionHint(m)}
          {m.linkHref && m.linkLabel && (
            <>
              {interactionHint(m) ? " · " : ""}
              <Link href={m.linkHref} className="font-semibold text-brand-600 hover:underline">
                {m.linkLabel}
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Dashboard decoration. Nothing at all on ordinary days. */
export async function MomentCard() {
  const { primary: m } = await currentMoments();
  if (!m) return null;
  return (
    <section className="tl-card tl-moment-card mb-6 p-4" aria-label={m.name}>
      <MomentParticles kind={m.animation} count={7} />
      <div className="relative">
        <MomentGreeting m={m} height={56} />
      </div>
    </section>
  );
}

/** Lines for other events running at the same time. */
export async function MomentLines() {
  const { others } = await currentMoments();
  return others.map((m) => (
    <MomentLine
      key={m.id}
      id={m.id}
      message={m.message}
      linkLabel={m.linkLabel}
      linkHref={m.linkHref}
      icon={
        <span style={shadeStyle(m.palette.light)}>
          <Motif name={m.motif} size={20} />
        </span>
      }
    />
  ));
}
