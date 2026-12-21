import { z } from "zod";
import { type Adapter, fromDay, joinLocations, normalizeJob, webUrl } from "./normalize";

const placeSchema = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
});
const toPlace = (p: z.infer<typeof placeSchema>) => [p.city, p.region, p.country].filter(Boolean).join(", ");

const responseSchema = z.object({
  jobs: z.array(
    z.object({
      title: z.string(),
      shortcode: z.string(),
      url: webUrl,
      application_url: webUrl.nullish(),
      published_on: z.iso.date().nullish(),
      telecommuting: z.boolean().nullish(),
      city: z.string().nullish(),
      state: z.string().nullish(),
      country: z.string().nullish(),
      locations: z.array(placeSchema).nullish(),
      description: z.string().nullish(),
    }),
  ),
});

/** Workable's public widget API. With details=true the list has the descriptions. */
export const workable: Adapter = {
  boardUrl: (slug) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`,
  parse: (json, { company }) =>
    responseSchema.parse(json).jobs.map((job) =>
      normalizeJob({
        source: "workable",
        externalId: job.shortcode,
        company,
        title: job.title,
        location: joinLocations(
          job.locations?.length
            ? job.locations.map(toPlace)
            : [toPlace({ city: job.city, region: job.state, country: job.country })],
        ),
        remote: job.telecommuting ?? false,
        url: job.url,
        applyUrl: job.application_url ?? job.url,
        descriptionHtml: job.description ?? "",
        postedAt: fromDay(job.published_on),
      }),
    ),
};
