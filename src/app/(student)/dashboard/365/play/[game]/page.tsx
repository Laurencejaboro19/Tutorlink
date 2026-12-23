import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { GAMES, gameLocks, isGame } from "@/server/games";
import { GameClient } from "./game-client";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/dashboard/365/play/[game]">) {
  const { game } = await params;
  return { title: isGame(game) ? GAMES[game].name : "Game" };
}

export default async function PlayPage({ params }: PageProps<"/dashboard/365/play/[game]">) {
  const user = await requireStudent();
  const { game } = await params;
  if (!isGame(game)) notFound();
  const lock = (await gameLocks(user.id)).get(game);
  if (lock && !lock.unlocked) redirect("/dashboard/credits#rewards");
  const g = GAMES[game];
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        eyebrow={
          <Link href="/dashboard/365" className="hover:underline">
            ← TutorLink 365
          </Link>
        }
        title={g.name}
        description={g.description}
      />
      <GameClient game={game} seconds={g.seconds} count={g.items} />
    </div>
  );
}
