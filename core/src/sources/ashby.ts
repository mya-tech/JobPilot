import { z } from "zod";
import { type Adapter, joinLocations, normalizeJob, webUrl } from "./normalize";

const responseSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      location: z.string().nullish(),
      secondaryLocations: z.array(z.object({ location: z.string() })).nullish(),
      publishedAt: z.iso.datetime({ offset: true }).nullish(),
      isListed: z.boolean(),
      isRemote: z.boolean().nullish(),
      jobUrl: webUrl,
      applyUrl: webUrl.nullish(),
      descriptionHtml: z.string().nullish(),
    }),
  ),
});

export const ashby: Adapter = {
  boardUrl: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
  parse: (json, { company }) =>
    responseSchema
      .parse(json)
      .jobs.filter((job) => job.isListed)
      .map((job) =>
        normalizeJob({
          source: "ashby",
          externalId: job.id,
          company,
          title: job.title,
          location: joinLocations([
            job.location,
            ...(job.secondaryLocations ?? []).map((l) => l.location),
          ]),
          remote: job.isRemote ?? false,
          url: job.jobUrl,
          applyUrl: job.applyUrl ?? null,
          descriptionHtml: job.descriptionHtml ?? "",
          postedAt: job.publishedAt ? new Date(job.publishedAt) : null,
        }),
      ),
};
