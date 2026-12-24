import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { homeHref } from "@/lib/brand";
import { safeRedirectPath } from "@/lib/validation";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const user = await getCurrentUser();
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "";
  if (user) redirect(user.onboardingStep === "complete" ? (safeRedirectPath(next) ?? homeHref(user)) : "/onboarding");
  return (
    <>
      <h1 className="text-2xl font-bold text-ink-900">Welcome back</h1>
      <p className="mt-1 text-sm text-ink-500">Sign in to manage your sessions, challenges and rewards.</p>
      {sp.reset === "1" && <Alert tone="success" className="mt-4">Your password was updated. Sign in with the new one.</Alert>}
      {sp.out === "1" && <Alert tone="success" className="mt-4">You are signed out on this device.</Alert>}
      {sp.left === "paused" && <Alert tone="success" title="Your account is paused" className="mt-4">Nobody can see it. Sign in whenever you want it back.</Alert>}
      {sp.left === "deleted" && <Alert tone="success" title="Your account is closed" className="mt-4">It is erased in 14 days. Sign in before then if you change your mind.</Alert>}
      <LoginForm next={next} />
      <p className="mt-6 text-center text-sm text-ink-600">
        New to TutorLink-NG?{" "}
        <Link href="/register" className="font-semibold text-brand-600 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
