import { type CompanyStatus, listCompanies } from "@jobpilot/core/companies";
import { getDb } from "@jobpilot/core/db";
import { formatDateTime } from "@jobpilot/core/time";
import type { Metadata } from "next";
import { Badge } from "@/components/badge";
import { Page } from "@/components/page";
import { RemoveCompany } from "./remove-company";

export const metadata: Metadata = { title: "Watchlist" };

// Failing companies first, then the ones that can't be fetched yet.
const ORDER = { error: 0, blocked: 1, "adapter pending": 2, "not fetched yet": 3, ok: 4 };

export default function CompaniesPage() {
  const companies = listCompanies(getDb()).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const count = (status: CompanyStatus) => companies.filter((company) => company.status === status).length;
  const discovered = companies.filter((company) => company.discoveredAt).length;

  return (
    <Page
      wide
      title="Watchlist"
      description={`${companies.length} companies, ${discovered} found by JobPilot from Adzuna jobs. ${count("adapter pending")} use a job site JobPilot can't read yet, and ${count("blocked")} ask for a CAPTCHA.`}
    >
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-muted-foreground">
            <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
              <th>Company</th>
              <th>Job site</th>
              <th>Boost</th>
              <th>Last fetched</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((company) => (
              <tr key={company.id} className="[&>td]:px-4 [&>td]:py-2.5">
                <td>
                  {company.careersUrl ? (
                    <a
                      href={company.careersUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {company.name}
                    </a>
                  ) : (
                    company.name
                  )}
                </td>
                <td className="capitalize">{company.ats ?? "Unknown"}</td>
                <td>×{company.boost}</td>
                <td className="whitespace-nowrap">
                  {company.lastFetchedAt ? formatDateTime(company.lastFetchedAt) : "Never"}
                </td>
                <td>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <Badge>{company.status}</Badge>
                    {company.discoveredAt && <Badge>discovered</Badge>}
                    {company.discoveredAt && <RemoveCompany id={company.id} name={company.name} />}
                  </span>
                  {company.status === "error" && (
                    <p className="mt-1 text-destructive">{company.lastError}</p>
                  )}
                  {company.status === "blocked" && (
                    <p className="mt-1 text-muted-foreground">Check its site yourself, and add jobs by link.</p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}
