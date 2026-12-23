"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { formatNgn } from "@/lib/money";
import { DomainError } from "@/lib/result";
import { setSetting } from "@/lib/settings";
import { adminForm, type AdminFormResult } from "@/server/admin-form";
import { FlutterwaveError, ngnBalance } from "@/server/flutterwave";
import { deliverCode } from "@/server/phone-codes";
import { scanBytes } from "@/server/providers/cloudmersive";
import * as dojah from "@/server/providers/dojah";
import * as rekognition from "@/server/providers/rekognition";
import { callService, dojahSandbox, httpProblem, providerFor, SERVICE_KEYS, ServiceError, SERVICES } from "@/server/services";

const service = z.enum(SERVICE_KEYS);

export async function switchServiceAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("settings.manage", z.object({ service, on: z.enum(["on", "off"]) }), fd, async (a, d) => {
    const def = SERVICES[d.service];
    const p = providerFor(d.service);
    if (!def.toggle) throw new DomainError("This service is switched on by its keys, not here.");
    if (d.on === "on" && !p) throw new DomainError("Add the keys to the deployment settings first.");
    if (d.on === "on" && p?.key === "dojah" && dojahSandbox()) throw new DomainError("These are practice keys. Put in the live ones before switching this on for members.");
    await setSetting(def.toggle, d.on === "on", a.id);
    await audit({ actorId: a.id, actorRole: a.adminRole, action: `service.${d.on}`, targetType: "service", targetId: d.service, after: { provider: p?.key ?? null } });
    revalidatePath("/admin/services");
    return d.on === "on" ? `${def.label} is on, through ${p!.name}.` : `${def.label} is off.`;
  });
}

/** One small call to see whether the keys work. It never touches a member's data. */
export async function tryServiceAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("settings.manage", z.object({ service }), fd, async (a, d) => {
    const p = providerFor(d.service);
    if (!p) throw new DomainError("Add the keys to the deployment settings first.");
    try {
      if (d.service === "sms") {
        const [me] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, a.id));
        if (!me?.phone) throw new DomainError("Add your own phone number in your account first. The test goes there.");
        await deliverCode(p.key, me.phone, "123456");
        return `Accepted by ${p.name}. A message with the code 123456 should reach your own phone soon.`;
      }
      if (d.service === "scan") {
        // The EICAR line is a harmless text that every scanner is made to call a virus.
        const bad = await scanBytes(Buffer.from(["X5O!P%@AP[4\\PZX54(P^)7CC)7}", "$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join("")), "txt");
        const good = await scanBytes(Buffer.from("A plain text file."), "txt");
        if (bad.clean || !good.clean) throw new DomainError("The scanner answered, but it did not tell a test virus from a clean file. Do not switch it on.");
        return "It works: the test virus was caught and the clean file passed.";
      }
      if (p.key === "aws") {
        const s = await rekognition.createSession(crypto.randomUUID());
        return `It works: a camera check could be opened in ${s.region}.`;
      }
      if (p.key === "dojah") {
        if (!dojahSandbox()) return "The live keys can only be tried with a real person, because every call is charged. Use the practice keys first, then watch the first real check here.";
        await dojah.ninWithSelfie("70123456789", Buffer.from("test"), 90);
        return "It works: the practice service answered.";
      }
      if (d.service === "payouts") return `It works. The Flutterwave balance is ${formatNgn(await callService("payouts", "flutterwave", "balance", () => ngnBalance().catch((e) => { throw e instanceof FlutterwaveError && e.status ? httpProblem(e.status) : e; })))}.`;
      return "Send yourself a test from Newsletters to try this one.";
    } catch (e) {
      if (e instanceof ServiceError) throw new DomainError(`It did not work. ${e.message}`);
      throw e;
    }
  });
}
