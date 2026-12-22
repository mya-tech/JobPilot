import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractJobPostings, readJobPage } from "./jsonld";
import { isPathAllowed, parseRobots } from "./robots";

const page = readFileSync(new URL("./fixtures/jobposting.html", import.meta.url), "utf8");
const script = (json: unknown) => `<script type="application/ld+json">${JSON.stringify(json)}</script>`;
const posting = { "@type": "JobPosting", title: "Developer", description: "<p>Build things.</p>" };

describe("JobPosting JSON-LD", () => {
  it("reads a posting in @graph, with escaped HTML, and skips broken blocks", () => {
    expect(extractJobPostings(page)).toEqual([
      {
        title: "Développeur Full-Stack",
        hiddenText: null,
        descriptionHtml: expect.stringContaining("<p>Rejoignez notre équipe"),
        descriptionText: expect.stringMatching(/Rejoignez[^]*2 ans d'expérience[^]*formation\.$/),
        postedAt: new Date("2026-12-14"),
        location: "Montréal, QC, CA",
        remote: false,
        employmentType: "FULL_TIME",
        url: "https://careers.acme.com/jobs/42",
      },
    ]);
  });

  it("reads postings in an ItemList and in an array", () => {
    const html =
      script({ "@type": "ItemList", itemListElement: [{ "@type": "ListItem", item: posting }] }) +
      script([{ ...posting, title: "Designer", jobLocationType: "TELECOMMUTE", jobLocation: { address: "Toronto, ON" } }]);
    expect(extractJobPostings(html).map((p) => [p.title, p.location, p.remote])).toEqual([
      ["Developer", null, false],
      ["Designer", "Toronto, ON", true],
    ]);
  });

  it("skips a posting without a description, and a link that isn't a web address", () => {
    const html = script({ "@type": "JobPosting", title: "Developer" }) + script({ ...posting, url: "javascript:alert(1)" });
    expect(extractJobPostings(html)).toEqual([expect.objectContaining({ title: "Developer", url: null })]);
  });
});

describe("robots.txt", () => {
  const robots = `
User-agent: *
Disallow: /private
Allow: /private/jobs$

User-agent: OtherBot
Disallow: /
`;
  it.each([
    ["/jobs/42", true],
    ["/private/data", false],
    ["/private/jobs", true],
    ["/private/jobs/1", false],
  ])("for everyone, %s → %s", (path, allowed) => expect(isPathAllowed(parseRobots(robots), path)).toBe(allowed));

  it("uses JobPilot's own group when there is one", () => {
    const rules = parseRobots("User-agent: *\nDisallow:\n\nUser-agent: JobPilot\nDisallow: /careers\n");
    expect(isPathAllowed(rules, "/careers/1")).toBe(false);
    expect(isPathAllowed(rules, "/about")).toBe(true);
  });
});

describe("reading an employer page", () => {
  const serve = (pages: Record<string, Response | (() => Response)>, requests: string[] = []) => ({
    retryDelayMs: 0,
    fetchFn: async (url: string | URL | Request) => {
      requests.push(String(url));
      const answer = pages[String(url)];
      return typeof answer === "function" ? answer() : (answer ?? new Response("Not found", { status: 404 }));
    },
  });

  it("checks robots.txt, then reads the page once", async () => {
    const requests: string[] = [];
    const http = serve({ "https://careers.acme.com/jobs/42": () => new Response(page) }, requests);
    expect(await readJobPage("https://careers.acme.com/jobs/42", http)).toHaveLength(1);
    expect(requests).toEqual(["https://careers.acme.com/robots.txt", "https://careers.acme.com/jobs/42"]);
  });

  it("doesn't read a page robots.txt forbids", async () => {
    const requests: string[] = [];
    const http = serve({ "https://careers.acme.com/robots.txt": new Response("User-agent: *\nDisallow: /jobs") }, requests);
    await expect(readJobPage("https://careers.acme.com/jobs/42", http)).rejects.toThrow(/doesn't allow/);
    expect(requests).toEqual(["https://careers.acme.com/robots.txt"]);
  });

  it("doesn't read a page when robots.txt fails with a server error", async () => {
    const http = serve({ "https://careers.acme.com/robots.txt": new Response("", { status: 503 }) });
    await expect(readJobPage("https://careers.acme.com/jobs/42", http)).rejects.toThrow(/doesn't allow/);
  });

  it.each(["https://www.adzuna.ca/land/ad/123", "https://ca.linkedin.com/jobs/view/1", "https://ca.indeed.com/viewjob?jk=1"])(
    "never opens %s",
    async (url) => {
      const requests: string[] = [];
      await expect(readJobPage(url, serve({}, requests))).rejects.toThrow(/employer's own page/);
      expect(requests).toEqual([]);
    },
  );
});
