import { ConfirmEmailForm } from "./confirm-form";

export const metadata = { title: "Confirm your new email", robots: { index: false } };

/** Needs a press, because some mail apps open every link in a message by themselves. */
export default async function ConfirmEmailPage({ searchParams }: PageProps<"/confirm-email">) {
  const { token } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-bold text-ink-900">Confirm your new email</h1>
      <p className="mt-2 text-sm text-ink-600">Press the button to use this address for signing in from now on.</p>
      <ConfirmEmailForm token={typeof token === "string" ? token : ""} />
    </>
  );
}
