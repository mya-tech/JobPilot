import { decodeXML } from "entities";
import { z } from "zod";
import { type Adapter, joinLocations, normalizeJob, webUrl } from "./normalize";

/** The text of the first <tag> in some XML, decoded. Teamtailor's feed is simple and regular. */
function tag(xml: string, name: string): string | null {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  if (!match) return null;
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(match[1]!);
  return (cdata ? cdata[1]! : decodeXML(match[1]!)).trim();
}
const tags = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[0]);

const itemSchema = z.object({
  title: z.string().min(1),
  link: webUrl,
  description: z.string(),
  pubDate: z.string().nullable(),
  remoteStatus: z.string().nullable(),
  guid: z.string().nullable(),
});

/** Teamtailor careers sites publish an RSS feed: https://{company}.teamtailor.com/jobs.rss */
export const teamtailor: Adapter = {
  boardUrl: (slug) => `https://${encodeURIComponent(slug)}.teamtailor.com/jobs.rss`,
  format: "text",
  parse: (data, { company }) => {
    const xml = z.string().parse(data);
    if (!/<rss[\s>]/.test(xml)) throw new Error("Not an RSS feed");
    return tags(xml, "item").map((xmlItem) => {
      const item = itemSchema.parse({
        title: tag(xmlItem, "title"),
        link: tag(xmlItem, "link"),
        description: tag(xmlItem, "description") ?? "",
        pubDate: tag(xmlItem, "pubDate"),
        remoteStatus: tag(xmlItem, "remoteStatus"),
        guid: tag(xmlItem, "guid"),
      });
      const places = tags(xmlItem, "tt:location").map((l) =>
        [tag(l, "tt:city") ?? tag(l, "tt:name"), tag(l, "tt:country")].filter(Boolean).join(", "),
      );
      const posted = item.pubDate ? new Date(item.pubDate) : null;
      return normalizeJob({
        source: "teamtailor",
        // The number in ".../jobs/8909987-senior-designer", which a pasted link also has.
        externalId: /\/jobs\/(\d+)/.exec(item.link)?.[1] ?? item.guid ?? item.link,
        company,
        title: item.title,
        location: joinLocations(places),
        remote: item.remoteStatus === "fully",
        url: item.link,
        applyUrl: item.link,
        descriptionHtml: item.description,
        postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
      });
    });
  },
};
