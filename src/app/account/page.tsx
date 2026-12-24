import { redirect } from "next/navigation";

/** Settings used to live here. Old links, and the #section on them, carry on to the new place. */
export default function AccountRedirect() {
  redirect("/settings");
}
