import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { AppHeader } from "@/components/shell";
import { db } from "@/db";
import { packages } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { conversationView } from "@/server/chat";
import { ChatThread } from "./chat-thread";

export const metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";

export default async function ConversationPage({ params }: PageProps<"/messages/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const view = await conversationView(user.id, id).catch(() => null);
  if (!view) notFound();
  const pkgs = await db
    .select({ id: packages.id, title: packages.title, priceNgn: packages.priceNgn })
    .from(packages)
    .where(and(eq(packages.tutorId, view.conversation.tutorId), eq(packages.status, "published")));
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6 sm:px-6">
        <ChatThread initial={JSON.parse(JSON.stringify(view))} packages={pkgs} conversationId={id} clock={{ tz: user.timezone, hour12: user.timeFormat === "12" }} />
      </main>
    </>
  );
}
