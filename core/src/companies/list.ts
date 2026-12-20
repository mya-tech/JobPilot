import { asc } from "drizzle-orm";
import type { Db } from "../db/client";
import { companies } from "../db/schema";
import { canFetch } from "../sources";

export type CompanyStatus = "ok" | "error" | "not fetched yet" | "adapter pending" | "blocked";

export function listCompanies(db: Db) {
  return db
    .select()
    .from(companies)
    .orderBy(asc(companies.companyKey))
    .all()
    .map((company) => {
      let status: CompanyStatus = company.lastFetchedAt ? "ok" : "not fetched yet";
      if (company.ats && !canFetch(company.ats)) status = "adapter pending";
      else if (company.blockedAt) status = "blocked";
      else if (company.lastError) status = "error";
      return { ...company, status };
    });
}
