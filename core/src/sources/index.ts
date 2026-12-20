import type { ATS } from "../db/schema";
import { ashby } from "./ashby";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { Adapter } from "./normalize";

/** A company whose ATS isn't here is shown as "adapter pending". */
export const ADAPTERS: Partial<Record<(typeof ATS)[number], Adapter>> = { greenhouse, lever, ashby };
