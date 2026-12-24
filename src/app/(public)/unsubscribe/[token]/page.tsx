import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { readToken } from "@/server/newsletter";
import { unsubscribeAction } from "@/server/newsletter-actions";

export const metadata = { title: "Newsletter choices", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ params }: PageProps<"/unsubscribe/[token]">) {
  const { token } = await params;
  if (!readToken(token)) notFound();
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Stop newsletters?</h1>
      <p className="mt-3 text-ink-600">You will not get news and offers by email any more. Messages about your account, bookings and payments still arrive, because you need those.</p>
      <div className="mt-6">
        <ActionForm action={unsubscribeAction} submitLabel="Unsubscribe">
          <input type="hidden" name="token" value={token} />
        </ActionForm>
      </div>
      <p className="mt-6 text-sm text-ink-500">
        Changed your mind later? You can switch newsletters back on in{" "}
        <Link href="/settings/notifications#newsletter" className="font-semibold text-brand-600 hover:underline">
          your account
        </Link>
        .
      </p>
    </div>
  );
}
