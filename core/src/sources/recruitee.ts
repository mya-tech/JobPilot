import { z } from "zod";
import { type Adapter, joinLocations, normalizeJob, webUrl } from "./normalize";

/** "2026-12-15 10:26:39 UTC" */
const toDate = (text: string | null | undefined) => {
  const date = text ? new Date(text.replace(" UTC", "Z").replace(" ", "T")) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const responseSchema = z.object({
  offers: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      location: z.string().nullish(),
      locations: z
        .array(z.object({ city: z.string().nullish(), state: z.string().nullish(), country: z.string().nullish() }))
        .nullish(),
      remote: z.boolean().nullish(),
      careers_url: webUrl,
      careers_apply_url: webUrl.nullish(),
      published_at: z.string().nullish(),
      description: z.string().nullish(),
      requirements: z.string().nullish(),
    }),
  ),
});

/** Recruitee's public offers API: https://{company}.recruitee.com/api/offers/ */
export const recruitee: Adapter = {
  boardUrl: (slug) => `https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`,
  parse: (json, { company }) =>
    responseSchema.parse(json).offers.map((offer) =>
      normalizeJob({
        source: "recruitee",
        externalId: String(offer.id),
        company,
        title: offer.title,
        location: joinLocations(
          offer.locations?.length
            ? offer.locations.map((l) => [l.city, l.state, l.country].filter(Boolean).join(", "))
            : [offer.location],
        ),
        remote: offer.remote ?? false,
        url: offer.careers_url,
        applyUrl: offer.careers_apply_url ?? offer.careers_url,
        // Requirements are kept apart from the description.
        descriptionHtml: [offer.description ?? "", offer.requirements ?? ""].join("\n"),
        postedAt: toDate(offer.published_at),
      }),
    ),
};
