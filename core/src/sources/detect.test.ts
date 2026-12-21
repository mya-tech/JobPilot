import { expect, it } from "vitest";
import { detectAts } from "./detect";

it.each([
  ["https://job-boards.greenhouse.io/coveoen", { ats: "greenhouse", slug: "coveoen" }],
  ["https://boards.greenhouse.io/acme/jobs/123", { ats: "greenhouse", slug: "acme" }],
  ['<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme">', { ats: "greenhouse", slug: "acme" }],
  ["https://jobs.lever.co/waabi", { ats: "lever", slug: "waabi" }],
  ['<a href="https://jobs.ashbyhq.com/Float/embed">', { ats: "ashby", slug: "Float" }],
  ["https://cibc.wd3.myworkdayjobs.com/search", { ats: "workday", tenant: "cibc.wd3", site: "search" }],
  [
    "https://td.wd3.myworkdayjobs.com/en-US/TD_Bank_Careers",
    { ats: "workday", tenant: "td.wd3", site: "TD_Bank_Careers" },
  ],
  ['<a href="https://careers.smartrecruiters.com/Ubisoft2">', { ats: "smartrecruiters", slug: "Ubisoft2" }],
  ["https://apply.workable.com/huggingface/", { ats: "workable", slug: "huggingface" }],
  ['<iframe src="https://acme.recruitee.com/">', { ats: "recruitee", slug: "acme" }],
  ["https://acme.bamboohr.com/careers", { ats: "bamboohr", slug: "acme" }],
  ['<a href="https://acme.teamtailor.com/jobs">', { ats: "teamtailor", slug: "acme" }],
  ["Powered by https://www.teamtailor.com", null],
  ["https://www.shopify.com/careers", null],
])("detects the ATS in %s", (text, expected) => {
  expect(detectAts(text)).toEqual(expected);
});
