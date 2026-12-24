import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { creditBalance, formatCredits } from "@/server/credits";
import { gameLocks } from "@/server/games";
import { GameGrid } from "../365/parts";

export const metadata = { title: "Games & rewards" };
export const dynamic = "force-dynamic";

export default async function GamesPage() {
  const user = await requireStudent();
  const [locks, credits] = await Promise.all([gameLocks(user.id), creditBalance(user.id)]);
  return (
    <>
      <PageHeader title="Games & rewards" description="Short learning games. One finished game a day keeps your streak." />
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
        <p className="text-sm text-ink-700">
          You have <strong className="text-ink-900">{formatCredits(credits)}</strong> credits to spend on rewards.
        </p>
        <ButtonLink href="/dashboard/credits#rewards" size="sm" variant="secondary">
          See rewards
        </ButtonLink>
      </Card>
      <GameGrid locks={locks} />
    </>
  );
}
