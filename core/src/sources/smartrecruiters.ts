import { escapeUTF8 } from "entities";
import { z } from "zod";
import { type ListAdapter, normalizeJob, webUrl } from "./normalize";

const PAGE_SIZE = 100;
const API = "https://api.smartrecruiters.com/v1/companies";

const locationSchema = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
  fullLocation: z.string().nullish(),
  remote: z.boolean().nullish(),
});
const toLocation = (l: z.infer<typeof locationSchema>) =>
  l.fullLocation?.trim() || [l.city, l.region, l.country?.toUpperCase()].filter(Boolean).join(", ") || null;

const listSchema = z.object({
  offset: z.number(),
  totalFound: z.number(),
  content: z.array(z.object({ id: z.string(), name: z.string(), location: locationSchema })),
});

const section = z.object({ title: z.string().nullish(), text: z.string().nullish() }).nullish();
const jobSchema = z.object({
  id: z.string(),
  name: z.string(),
  releasedDate: z.iso.datetime({ offset: true }).nullish(),
  location: locationSchema,
  postingUrl: webUrl,
  applyUrl: webUrl.nullish(),
  jobAd: z.object({
    sections: z.object({
      companyDescription: section,
      jobDescription: section,
      qualifications: section,
      additionalInformation: section,
    }),
  }),
});

/** Public postings of a company, by its SmartRecruiters name ("Ubisoft2", "genetec"). */
export const smartrecruiters: ListAdapter = {
  listUrl: (slug, page) =>
    `${API}/${encodeURIComponent(slug)}/postings?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`,
  parseList: (json, { slug }) => {
    const list = listSchema.parse(json);
    return {
      postings: list.content.map((job) => ({
        externalId: job.id,
        title: job.name.trim(),
        location: toLocation(job.location),
        remote: job.location.remote ?? false,
        url: `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${job.id}`,
      })),
      more: list.offset + list.content.length < list.totalFound,
    };
  },
  jobUrl: (slug, id) => `${API}/${encodeURIComponent(slug)}/postings/${encodeURIComponent(id)}`,
  parseJob: (json, { company }) => {
    const job = jobSchema.parse(json);
    const { companyDescription, jobDescription, qualifications, additionalInformation } = job.jobAd.sections;
    return normalizeJob({
      source: "smartrecruiters",
      externalId: job.id,
      company,
      title: job.name,
      location: toLocation(job.location),
      remote: job.location.remote ?? false,
      url: job.postingUrl,
      applyUrl: job.applyUrl ?? job.postingUrl,
      descriptionHtml: [companyDescription, jobDescription, qualifications, additionalInformation]
        .filter((part) => part?.text)
        .map((part) => `${part?.title ? `<h3>${escapeUTF8(part.title)}</h3>` : ""}${part?.text}`)
        .join("\n"),
      postedAt: job.releasedDate ? new Date(job.releasedDate) : null,
    });
  },
};
