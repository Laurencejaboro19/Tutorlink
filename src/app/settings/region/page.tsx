import { Card, CardHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { DATE_FORMATS, isTimeZone, PLATFORM_TZ, type DateFormat } from "@/lib/time";
import { SettingsHeader } from "../parts";
import { RegionForm } from "./region-form";

export const metadata = { title: "Language & region" };

/** Every zone the server knows, grouped by continent, with Nigeria first. */
function zones(current: string) {
  const all = new Set([...Intl.supportedValuesOf("timeZone"), current].filter((z) => z.includes("/") && z !== PLATFORM_TZ && isTimeZone(z)));
  const groups = new Map<string, { value: string; label: string }[]>();
  for (const z of [...all].sort()) {
    const [area, ...place] = z.split("/");
    groups.set(area, [...(groups.get(area) ?? []), { value: z, label: place.join(", ").replaceAll("_", " ") }]);
  }
  return [...groups];
}

export default async function RegionSettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  return (
    <>
      <SettingsHeader title="Language & region" />
      <Card>
        <CardHeader title="Dates and times" description="Used on every page you see. Emails also name the time zone when it is not Nigeria's." />
        <RegionForm v={{ timezone: user.timezone, dateFormat: user.dateFormat as DateFormat, timeFormat: user.timeFormat }} zones={zones(user.timezone)} dates={Object.entries(DATE_FORMATS)} />
        <p className="border-t border-ink-100 px-5 py-4 text-sm text-ink-600">TutorLink 365 days and streaks run from midnight to midnight in Nigeria for everyone, wherever you are. Your reminders arrive at the hour you pick in your own time zone.</p>
      </Card>
      <Card className="mt-6">
        <CardHeader title="Language" description="TutorLink-NG is in English. When we add another language, you will choose it here." />
        <div className="pb-2" />
      </Card>
    </>
  );
}
