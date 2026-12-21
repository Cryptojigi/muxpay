import { redirect } from "next/navigation";

export default function LegacyProtocolRedirect() {
  redirect("/dashboard/security");
}
