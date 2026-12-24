import Link from "next/link";
import { Card, CardHeader } from "@/components/ui";
import { Visibility } from "@/components/visibility";
import { requireUser } from "@/lib/auth";
import { privacyOf } from "@/lib/privacy";
import { isMinor, learningProfile } from "@/server/engagement";
import { Fact, SettingsHeader } from "../parts";
import { PrivacyForm } from "./privacy-form";

export const metadata = { title: "Privacy" };

export default async function PrivacySettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const [learning, minor] = user.isStudent ? await Promise.all([learningProfile(user.id), isMinor(user.id)]) : [null, false];
  const board = !learning ? null : learning.visibility === "hidden" ? "You are left off" : learning.visibility === "name" && !minor ? "Your display name" : `Your nickname, ${learning.alias}`;
  return (
    <>
      <SettingsHeader title="Privacy" />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Your choices" />
          <PrivacyForm v={privacyOf(user)} isTutor={user.isTutor} isStudent={user.isStudent} />
        </Card>
        <Card>
          <CardHeader title="Who sees what" description="These rules are fixed. No setting can make a private detail public." />
          <dl className="px-5 pb-4">
            <Fact label="Display name">
              <Visibility kind="public" />
            </Fact>
            {user.isTutor && (
              <Fact label="Headline, bio, subjects, prices, state and area">
                <Visibility kind="public" />
              </Fact>
            )}
            <Fact label="Phone number">
              <Visibility kind="shared" label="Only after a booking is confirmed" />
            </Fact>
            <Fact label="Full name, email, date of birth, documents, bank details">
              <Visibility kind="private" label="You and our team" />
            </Fact>
            {board && (
              <Fact label="Leaderboards">
                {board}.{" "}
                <Link href="/settings/learning#privacy" className="font-semibold text-brand-600 hover:underline">
                  Change
                </Link>
              </Fact>
            )}
          </dl>
        </Card>
        <Card>
          <CardHeader title="Messages and your data" />
          <ul className="space-y-1 px-5 pb-5 text-sm">
            {[
              ["/settings/notifications", "Choose which messages you get"],
              ["/settings/notifications#newsletter", "Join or leave the newsletter"],
              ["/settings/account#data", "Take a copy of your data"],
              ["/privacy", "Read the privacy notice, including who we share data with"],
            ].map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="inline-flex min-h-9 items-center font-semibold text-brand-600 hover:underline">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
