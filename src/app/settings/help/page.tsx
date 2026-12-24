import { HelpLinks } from "@/components/help-links";
import { SettingsHeader } from "../parts";

export const metadata = { title: "Help & support" };

export default function HelpSettingsPage() {
  return (
    <>
      <SettingsHeader title="Help & support" />
      <HelpLinks />
    </>
  );
}
