import { redirect } from "next/navigation";

/** The watchlist moved to Settings. Old links still work. */
export default function CompaniesPage() {
  redirect("/settings/job-search/watchlist");
}
