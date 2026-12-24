import { ThemeSelector } from "@/components/theme";
import { Card, CardHeader } from "@/components/ui";
import { SettingsHeader } from "../parts";

export const metadata = { title: "Appearance" };

export default function AppearancePage() {
  return (
    <>
      <SettingsHeader title="Appearance" />
      <Card>
        <CardHeader title="Theme" description="Saved to your account, so your other devices follow it." />
        <div className="space-y-4 px-5 pb-5">
          <ThemeSelector signedIn />
          <p className="text-sm text-ink-600">System follows your phone or computer. Seasonal decorations come and go, but they never change this choice.</p>
        </div>
      </Card>
    </>
  );
}
