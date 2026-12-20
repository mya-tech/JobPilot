import type { ATS } from "../db/schema";
import { ashby } from "./ashby";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { Adapter } from "./normalize";

type Ats = (typeof ATS)[number];

/** Boards that return every job in one request. Workday needs several, see workday.ts. */
export const ADAPTERS: Partial<Record<Ats, Adapter>> = { greenhouse, lever, ashby };

/** A company whose ATS can't be fetched is shown as "adapter pending". */
export const canFetch = (ats: Ats) => ats === "workday" || ats in ADAPTERS;
