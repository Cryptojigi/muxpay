import { redirect } from "next/navigation";

export default function LegacyOraclesRedirect() {
  redirect("/dashboard/rates");
}
