import { redirect } from "next/navigation";

/** The profile moved to Settings. Old links still work. */
export default function ProfilePage() {
  redirect("/settings/profile");
}
