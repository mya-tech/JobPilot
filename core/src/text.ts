/** Lowercase words without accents or punctuation: "Montréal (QC)" → "montreal qc". */
export const normalizeText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** True if the phrase appears as whole words. Both sides must be normalized. */
export const hasPhrase = (text: string, phrase: string) =>
  phrase !== "" && ` ${text} `.includes(` ${phrase} `);

/** Identifies a company across sources: "Acme, Inc." → "acme". */
export const toCompanyKey = (name: string) =>
  normalizeText(name).replace(/( (inc|ltd|llc|corp|corporation|limited|incorporated|(?<! of )canada))+$/, "");
