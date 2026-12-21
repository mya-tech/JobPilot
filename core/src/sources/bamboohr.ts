import { z } from "zod";
import { fromDay, type ListAdapter, normalizeJob, webUrl } from "./normalize";

const base = (slug: string) => `https://${encodeURIComponent(slug)}.bamboohr.com/careers`;

const placeSchema = z
  .object({
    city: z.string().nullish(),
    state: z.string().nullish(),
    province: z.string().nullish(),
    country: z.string().nullish(),
    addressCountry: z.string().nullish(),
  })
  .nullish();
const toPlace = (...places: z.infer<typeof placeSchema>[]) => {
  for (const p of places) {
    const text = [p?.city, p?.state ?? p?.province, p?.addressCountry ?? p?.country].filter(Boolean).join(", ");
    if (text) return text;
  }
  return null;
};
/** "1" is remote, "2" hybrid, "0" on site. */
const isRemote = (job: { isRemote?: boolean | null; locationType?: string | null }) =>
  job.isRemote === true || job.locationType === "1";

const listSchema = z.object({
  result: z.array(
    z.object({
      id: z.coerce.string(),
      jobOpeningName: z.string(),
      location: placeSchema,
      atsLocation: placeSchema,
      isRemote: z.boolean().nullish(),
      locationType: z.string().nullish(),
    }),
  ),
});

const jobSchema = z.object({
  result: z.object({
    jobOpening: z.object({
      jobOpeningName: z.string(),
      jobOpeningShareUrl: webUrl,
      description: z.string().nullish(),
      location: placeSchema,
      atsLocation: placeSchema,
      datePosted: z.iso.date().nullish(),
      isRemote: z.boolean().nullish(),
      locationType: z.string().nullish(),
    }),
  }),
});

/** BambooHR careers pages: https://{company}.bamboohr.com/careers/list, then one request per job. */
export const bamboohr: ListAdapter = {
  listUrl: (slug) => `${base(slug)}/list`,
  parseList: (json, { slug }) => ({
    postings: listSchema.parse(json).result.map((job) => ({
      externalId: job.id,
      title: job.jobOpeningName.trim(),
      location: toPlace(job.location, job.atsLocation),
      remote: isRemote(job),
      url: `${base(slug)}/${job.id}`,
    })),
    more: false,
  }),
  jobUrl: (slug, id) => `${base(slug)}/${encodeURIComponent(id)}/detail`,
  parseJob: (json, { company }) => {
    const job = jobSchema.parse(json).result.jobOpening;
    return normalizeJob({
      source: "bamboohr",
      externalId: job.jobOpeningShareUrl.split("/").at(-1) ?? job.jobOpeningShareUrl,
      company,
      title: job.jobOpeningName,
      location: toPlace(job.location, job.atsLocation),
      remote: isRemote(job),
      url: job.jobOpeningShareUrl,
      applyUrl: job.jobOpeningShareUrl,
      descriptionHtml: job.description ?? "",
      postedAt: fromDay(job.datePosted),
    });
  },
};
