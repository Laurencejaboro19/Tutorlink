import type { Metadata, Viewport } from "next";
import { THEME_BOOT_SCRIPT } from "@/lib/theme-script";
import { AppRuntime } from "@/components/app-runtime";
import { Splash } from "@/components/splash";
import { SPLASH_BOOT_SCRIPT } from "@/lib/splash-script";
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE, appBaseUrl } from "@/lib/brand";
import { momentCss } from "@/lib/moments";
import { currentMoments } from "@/server/moments";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(appBaseUrl()),
  applicationName: APP_NAME,
  title: { default: `${APP_NAME} — ${APP_TAGLINE}`, template: `%s · ${APP_NAME}` },
  description: APP_DESCRIPTION,
  keywords: ["tutors in Nigeria", "home tutor", "online tutor", "WAEC", "JAMB", "NECO", "BECE", "lessons", "skills training"],
  icons: { icon: "/favicon.ico", apple: "/brand/icon-192.png" },
  alternates: { canonical: "/" },
  openGraph: {
    images: [{ url: "/brand/og.png", alt: `${APP_NAME} — ${APP_TAGLINE}` }],
    siteName: APP_NAME,
    title: `${APP_NAME} — ${APP_TAGLINE}`,
    description: APP_DESCRIPTION,
    type: "website",
    locale: "en_NG",
  },
  twitter: { card: "summary_large_image", title: `${APP_NAME} — ${APP_TAGLINE}`, description: APP_DESCRIPTION, images: ["/brand/og.png"] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { title: APP_NAME, capable: true, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#024ea2" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1322" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { primary } = await currentMoments();
  return (
    // The boot script sets the theme class on <html> before React hydrates, hence the warning opt-out.
    <html lang="en-NG" className="h-full antialiased" data-moment={primary?.motif} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT + SPLASH_BOOT_SCRIPT }} />
        {primary && <style dangerouslySetInnerHTML={{ __html: momentCss(primary.palette) }} />}
      </head>
      <body className="flex min-h-full flex-col bg-canvas text-ink-900">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-[var(--radius-md)] focus:bg-surface focus:px-4 focus:py-2 focus:text-ink-900 focus:shadow-[var(--shadow-pop)]">
          Skip to content
        </a>
        <Splash motif={primary?.motif} />
        <AppRuntime />
        {children}
      </body>
    </html>
  );
}
