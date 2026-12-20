import { decodeHTML } from "entities";
import { z } from "zod";
import { type Adapter, joinLocations, normalizeJob, webUrl } from "./normalize";

const responseSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      absolute_url: webUrl,
      location: z.object({ name: z.string().nullish() }).nullish(),
      first_published: z.iso.datetime({ offset: true }).nullish(),
      content: z.string(),
    }),
  ),
});

export const greenhouse: Adapter = {
  boardUrl: (slug) =>
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
  parse: (json, { company }) =>
    responseSchema.parse(json).jobs.map((job) =>
      normalizeJob({
        source: "greenhouse",
        externalId: String(job.id),
        company,
        title: job.title,
        location: joinLocations(job.location?.name?.split(";") ?? []),
        // Greenhouse has no remote flag, only what the company wrote.
        remote: /\bremote\b|télétravail/i.test(`${job.title} ${job.location?.name ?? ""}`),
        url: job.absolute_url,
        applyUrl: job.absolute_url,
        // The HTML arrives escaped ("&lt;p&gt;").
        descriptionHtml: decodeHTML(job.content),
        postedAt: job.first_published ? new Date(job.first_published) : null,
      }),
    ),
};
