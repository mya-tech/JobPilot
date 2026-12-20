import { escapeUTF8 } from "entities";
import { z } from "zod";
import { type Adapter, joinLocations, normalizeJob, webUrl } from "./normalize";

const responseSchema = z.array(
  z.object({
    id: z.string(),
    text: z.string(),
    hostedUrl: webUrl,
    applyUrl: webUrl.nullish(),
    createdAt: z.number().nullish(),
    workplaceType: z.string().nullish(),
    categories: z.object({
      location: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    }),
    description: z.string().nullish(),
    lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
    additional: z.string().nullish(),
  }),
);

export const lever: Adapter = {
  boardUrl: (slug) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
  parse: (json, { company }) =>
    responseSchema.parse(json).map((job) =>
      normalizeJob({
        source: "lever",
        externalId: job.id,
        company,
        title: job.text,
        location: joinLocations([job.categories.location, ...(job.categories.allLocations ?? [])]),
        remote: job.workplaceType === "remote",
        url: job.hostedUrl,
        applyUrl: job.applyUrl ?? null,
        // Requirements are in "lists", separate from the description.
        descriptionHtml: [
          job.description ?? "",
          ...(job.lists ?? []).map((l) => `<h3>${escapeUTF8(l.text)}</h3><ul>${l.content}</ul>`),
          job.additional ?? "",
        ].join("\n"),
        postedAt: job.createdAt ? new Date(job.createdAt) : null,
      }),
    ),
};
