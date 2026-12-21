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
      <div className="-mx-2 overflow-x-auto sm:mx-0">
        <table className="w-full text-left text-small">
          <thead className="border-b text-xs text-muted-foreground">
            <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:font-normal sm:[&>th]:px-3">
              <th>Company</th>
              <th>Job site</th>
              <th>Boost</th>
              <th>Last fetched</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((company) => (
              <tr key={company.id} className="align-top [&>td]:px-2 [&>td]:py-4 sm:[&>td]:px-3">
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
                <td className="text-muted-foreground capitalize">{company.ats ?? "Unknown"}</td>
                <td className="text-muted-foreground">×{company.boost}</td>
                <td className="whitespace-nowrap text-muted-foreground">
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
