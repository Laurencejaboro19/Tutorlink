import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

/** Point the local-disk backend at a scratch folder before anything imports/uses it. */
const UPLOADS_DIR = path.join(os.tmpdir(), `tutorlink-images-test-${process.pid}`);
process.env.UPLOADS_DIR = UPLOADS_DIR;
delete process.env.BLOB_READ_WRITE_TOKEN;

import { db } from "@/db";
import { auditLogs, bookings, documents, packages, sessions, subjects, tutorProfiles, users } from "@/db/schema";
import { AuthError } from "@/lib/auth";
import { MAX_IMAGE_BYTES, MAX_PROFILE_PHOTOS } from "@/lib/document-types";
import { DomainError } from "@/lib/result";
import { listUsers, removeUser } from "@/server/admin";
import { openDocumentForViewer, uploadDocument } from "@/server/documents";
import { addProfilePhoto, listProfilePhotos, openPublicImage, publicImageUrl, removeAvatar, removeProfilePhoto, setAvatar } from "@/server/profile-images";
import { createUser, truncateAll } from "./setup";

const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fake png body for tests")]);
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("fake jpeg body")]);

function png(name = "me.png", bytes: Buffer = PNG_BYTES) {
  return new File([new Uint8Array(bytes)], name, { type: "image/png" });
}
function jpeg(name = "class.jpg") {
  return new File([new Uint8Array(JPEG_BYTES)], name, { type: "image/jpeg" });
}

async function liveImages(ownerId: string) {
  return db.select().from(documents).where(and(eq(documents.ownerId, ownerId), isNull(documents.deletedAt)));
}

afterAll(async () => {
  await rm(UPLOADS_DIR, { recursive: true, force: true });
});

describe("profile image validation", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("accepts only real JPG, PNG or WebP images up to 5 MB", async () => {
    const u = await createUser({ isStudent: true });
    const pdf = new File([new Uint8Array(Buffer.from("%PDF-1.7\n"))], "cv.pdf", { type: "application/pdf" });
    await expect(uploadDocument({ ownerId: u.id, kind: "avatar", file: pdf })).rejects.toBeInstanceOf(DomainError);
    // HTML renamed to .png must not be stored, because images are served publicly.
    const disguised = new File([new Uint8Array(Buffer.from("<html><script>alert(1)</script></html>"))], "x.png", { type: "image/png" });
    await expect(uploadDocument({ ownerId: u.id, kind: "avatar", file: disguised })).rejects.toBeInstanceOf(DomainError);
    const big = png("big.png", Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_IMAGE_BYTES)]));
    await expect(uploadDocument({ ownerId: u.id, kind: "profile_photo", file: big })).rejects.toBeInstanceOf(DomainError);
    expect(await db.select().from(documents)).toHaveLength(0);
  });
});

describe("profile photo (avatar)", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("sets the avatar URL, replaces the old photo and can be removed", async () => {
    const u = await createUser({ isStudent: true });
    const first = await setAvatar(u.id, png());
    let row = await db.query.users.findFirst({ where: eq(users.id, u.id) });
    expect(row?.avatarUrl).toBe(first.url);
    expect(first.url).toMatch(/^\/api\/images\/[0-9a-f-]{36}$/);

    const second = await setAvatar(u.id, jpeg("new.jpg"));
    row = await db.query.users.findFirst({ where: eq(users.id, u.id) });
    expect(row?.avatarUrl).toBe(second.url);
    const live = await liveImages(u.id);
    expect(live).toHaveLength(1);
    expect(publicImageUrl(live[0].id)).toBe(second.url);

    await removeAvatar(u.id);
    row = await db.query.users.findFirst({ where: eq(users.id, u.id) });
    expect(row?.avatarUrl).toBeNull();
    expect(await liveImages(u.id)).toHaveLength(0);
    await expect(removeAvatar(u.id)).rejects.toBeInstanceOf(DomainError);
  });

  it("is publicly viewable while the account is active, and not once it is suspended", async () => {
    const u = await createUser({ isStudent: true });
    const { url } = await setAvatar(u.id, png());
    const id = url.split("/").pop()!;
    const img = await openPublicImage(id);
    expect(img?.contentType).toBe("image/png");
    expect(img?.bytes.equals(PNG_BYTES)).toBe(true);

    await db.update(users).set({ status: "suspended" }).where(eq(users.id, u.id));
    expect(await openPublicImage(id)).toBeNull();
  });
});

describe("About-section photos", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it(`allows up to ${MAX_PROFILE_PHOTOS} photos for tutors and lets them remove one`, async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    for (let i = 0; i < MAX_PROFILE_PHOTOS; i++) await addProfilePhoto(tutor.id, png(`p${i}.png`));
    await expect(addProfilePhoto(tutor.id, png("extra.png"))).rejects.toBeInstanceOf(DomainError);
    const photos = await listProfilePhotos(tutor.id);
    expect(photos).toHaveLength(MAX_PROFILE_PHOTOS);
    expect(await openPublicImage(photos[0].id)).not.toBeNull();

    const other = await createUser({ roles: ["tutor"] });
    await expect(removeProfilePhoto(other.id, photos[0].id)).rejects.toBeInstanceOf(DomainError);

    await removeProfilePhoto(tutor.id, photos[0].id);
    expect(await listProfilePhotos(tutor.id)).toHaveLength(MAX_PROFILE_PHOTOS - 1);
    expect(await openPublicImage(photos[0].id)).toBeNull();
    await addProfilePhoto(tutor.id, jpeg());
    expect(await listProfilePhotos(tutor.id)).toHaveLength(MAX_PROFILE_PHOTOS);
  });

  it("refuses non-tutors", async () => {
    const student = await createUser({ isStudent: true });
    await expect(addProfilePhoto(student.id, png())).rejects.toBeInstanceOf(DomainError);
    expect(await db.select().from(documents)).toHaveLength(0);
  });

  it("never serves identity or qualification files through the public route", async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    const idCard = await uploadDocument({ ownerId: tutor.id, kind: "identity", file: png("id-card.png") });
    expect(await openPublicImage(idCard.id)).toBeNull();
    // The owner can still open it through the private, authorised path.
    const own = await openDocumentForViewer(idCard.id, { id: tutor.id });
    expect(own.meta.id).toBe(idCard.id);
  });
});

describe("admin: remove user", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("clears personal details, signs out, unlists the tutor, takes down packages and photos, and audits", async () => {
    const mod = await createUser({ adminRole: "moderator" });
    const tutor = await createUser({ roles: ["tutor"], name: "Remove Me", email: "removeme@test.local" });
    await db.insert(sessions).values({ userId: tutor.id, tokenHash: `t-${tutor.id}`, expiresAt: new Date(Date.now() + 86_400_000) });
    const [subj] = await db.select().from(subjects).limit(1);
    await db.insert(packages).values({ tutorId: tutor.id, title: "P", description: "d", subjectId: subj.id, level: "senior_secondary", format: "online", priceNgn: "8000.00", durationMinutes: 60, status: "published" });
    const { url } = await setAvatar(tutor.id, png());
    await addProfilePhoto(tutor.id, jpeg());

    const r = await removeUser(mod, tutor.id, "Fake account reported by students");
    expect(r.sessionsRevoked).toBe(1);
    expect(r.packagesUnpublished).toBe(1);

    const u = await db.query.users.findFirst({ where: eq(users.id, tutor.id) });
    expect(u?.status).toBe("deleted");
    expect(u?.deletedAt).not.toBeNull();
    expect(u?.email).toBe(`deleted+${tutor.id}@tutorlink.invalid`);
    expect(u?.fullName).toBe("Deleted user");
    expect(u?.phone).toBeNull();
    expect(u?.avatarUrl).toBeNull();
    expect(await db.select().from(sessions).where(eq(sessions.userId, tutor.id))).toHaveLength(0);
    const profile = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutor.id) });
    expect(profile?.isListed).toBe(false);
    const [pkg] = await db.select().from(packages).where(eq(packages.tutorId, tutor.id));
    expect(pkg.status).toBe("unpublished");
    expect(await liveImages(tutor.id)).toHaveLength(0);
    expect(await openPublicImage(url.split("/").pop()!)).toBeNull();

    const [entry] = await db.select().from(auditLogs).where(and(eq(auditLogs.action, "admin.user.removed"), eq(auditLogs.targetId, tutor.id)));
    expect(entry.actorId).toBe(mod.id);
    expect((entry.before as { email: string }).email).toBe("removeme@test.local");

    // Hidden from the default users list, shown under the "Removed" filter, and not removable twice.
    expect((await listUsers({})).rows.map((x) => x.id)).not.toContain(tutor.id);
    expect((await listUsers({ status: "deleted" })).rows.map((x) => x.id)).toContain(tutor.id);
    await expect(removeUser(mod, tutor.id, "again please")).rejects.toBeInstanceOf(DomainError);
  });

  it("enforces who can remove whom", async () => {
    const superA = await createUser({ adminRole: "super" });
    const superB = await createUser({ adminRole: "super" });
    const mod = await createUser({ adminRole: "moderator" });
    const finance = await createUser({ adminRole: "finance" });
    const student = await createUser({ isStudent: true });

    await expect(removeUser(mod, mod.id, "removing myself")).rejects.toBeInstanceOf(DomainError);
    await expect(removeUser(superA, superA.id, "removing myself")).rejects.toBeInstanceOf(DomainError);
    await expect(removeUser(mod, superA.id, "moderator vs super")).rejects.toBeInstanceOf(DomainError);
    await expect(removeUser(finance, student.id, "finance cannot do this")).rejects.toBeInstanceOf(AuthError);
    await expect(removeUser({ id: student.id, adminRole: null }, mod.id, "not an admin at all")).rejects.toBeInstanceOf(AuthError);

    await removeUser(superA, superB.id, "duplicate super admin account");
    const b = await db.query.users.findFirst({ where: eq(users.id, superB.id) });
    expect(b?.status).toBe("deleted");
    expect(b?.adminRole).toBeNull();
  });

  it("refuses while the user has open bookings, and keeps booking records", async () => {
    const admin = await createUser({ adminRole: "super" });
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ isStudent: true });
    const [subj] = await db.select().from(subjects).limit(1);
    const [pkg] = await db.insert(packages).values({ tutorId: tutor.id, title: "P", description: "d", subjectId: subj.id, level: "senior_secondary", format: "online", priceNgn: "5000.00", durationMinutes: 60, status: "published" }).returning();
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const [b] = await db
      .insert(bookings)
      .values({ studentId: student.id, tutorId: tutor.id, packageId: pkg.id, format: "online", startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), status: "confirmed", priceNgn: "5000.00", amountDueNgn: "5000.00", planCodeAtBooking: "free", commissionPct: "30.00", commissionNgn: "1500.00", tutorEarningNgn: "3500.00" })
      .returning();

    await expect(removeUser(admin, student.id, "spam account")).rejects.toThrow(/open booking/);
    await db.update(bookings).set({ status: "completed", completedAt: new Date() }).where(eq(bookings.id, b.id));
    await removeUser(admin, student.id, "spam account");
    expect(await db.select().from(bookings).where(eq(bookings.id, b.id))).toHaveLength(1);
  });
});
