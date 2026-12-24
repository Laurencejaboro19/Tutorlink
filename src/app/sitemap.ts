import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { db } from "@/db";
import { challenges, packages, subjects, tutorProfiles, users } from "@/db/schema";
import { searchProducts } from "@/server/products";
import { platformDay } from "@/lib/time";

export const revalidate = 3600;

/**
 * Only public, indexable pages belong here. Everything behind a sign-in
 * (dashboard, tutor and admin workspaces, account, onboarding, API) is excluded
 * in public/robots.txt and must stay out of this list.
 *
 * Tutor profiles are the pages that bring people in from search, so each listed
 * tutor with a published package gets an entry. Capped so the file stays inside
 * the 50,000-URL limit without needing an index.
 */
const MAX_TUTORS = 20_000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/tutors`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/materials`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/originals`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/challenges`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${base}/leaderboard`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${base}/leaderboard/history`, lastModified: now, changeFrequency: "weekly", priority: 0.3 },
    { url: `${base}/how-rewards-work`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/register`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/login`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/safety`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];

  try {
    const [subjectRows, tutorRows, challengeRows, materials] = await Promise.all([
      db.select({ id: subjects.id }).from(subjects).where(eq(subjects.active, true)),
      db
        .selectDistinct({ id: tutorProfiles.userId, updatedAt: tutorProfiles.updatedAt })
        .from(tutorProfiles)
        .innerJoin(users, and(eq(users.id, tutorProfiles.userId), isNull(users.deletedAt), isNull(users.deactivatedAt), sql`coalesce(${users.privacy}->>'searchEngines', 'true') <> 'false'`))
        .innerJoin(packages, and(eq(packages.tutorId, tutorProfiles.userId), eq(packages.status, "published")))
        .where(eq(tutorProfiles.isListed, true))
        .orderBy(desc(tutorProfiles.updatedAt))
        .limit(MAX_TUTORS),
      db
        .select({ id: challenges.id, updatedAt: challenges.updatedAt })
        .from(challenges)
        .where(and(eq(challenges.status, "published"), gt(challenges.scheduledFor, platformDay(new Date(Date.now() - 30 * 86_400_000)))))
        .limit(500),
      searchProducts({ sort: "new" }, 2000),
    ]);

    return [
      ...staticPages,
      ...subjectRows.map((s) => ({ url: `${base}/tutors?subject=${s.id}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.5 })),
      ...tutorRows.map((t) => ({ url: `${base}/tutors/${t.id}`, lastModified: t.updatedAt ?? now, changeFrequency: "weekly" as const, priority: 0.8 })),
      ...challengeRows.map((c) => ({ url: `${base}/challenges/${c.id}`, lastModified: c.updatedAt ?? now, changeFrequency: "daily" as const, priority: 0.4 })),
      ...materials.rows.map((m) => ({ url: `${base}/materials/${m.id}`, lastModified: m.publishedAt ?? now, changeFrequency: "weekly" as const, priority: 0.7 })),
    ];
  } catch (e) {
    // A sitemap is never worth a 500: fall back to the static pages.
    console.error("sitemap: dynamic section failed", e);
    return staticPages;
  }
}
