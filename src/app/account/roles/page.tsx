import { redirect } from "next/navigation";

export default function RolesRedirect() {
  redirect("/settings/account#roles");
}
