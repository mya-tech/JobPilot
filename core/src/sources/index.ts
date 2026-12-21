import type { ATS, BOARD_ATS } from "../db/schema";
import { ashby } from "./ashby";
import { bamboohr } from "./bamboohr";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { Adapter, ListAdapter } from "./normalize";
import { recruitee } from "./recruitee";
import { smartrecruiters } from "./smartrecruiters";
import { teamtailor } from "./teamtailor";
import { workable } from "./workable";

export type BoardAts = (typeof BOARD_ATS)[number];

/** Boards with a public API, by slug. Workday works differently, see workday.ts. */
export const ADAPTERS: Record<BoardAts, Adapter | ListAdapter> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  workable,
  recruitee,
  bamboohr,
  teamtailor,
};

/** The public page of a board, for the watchlist. */
export const BOARD_PAGES: Record<BoardAts, (slug: string) => string> = {
  greenhouse: (slug) => `https://job-boards.greenhouse.io/${slug}`,
  lever: (slug) => `https://jobs.lever.co/${slug}`,
  ashby: (slug) => `https://jobs.ashbyhq.com/${slug}`,
  smartrecruiters: (slug) => `https://careers.smartrecruiters.com/${slug}`,
  workable: (slug) => `https://apply.workable.com/${slug}`,
  recruitee: (slug) => `https://${slug}.recruitee.com`,
  bamboohr: (slug) => `https://${slug}.bamboohr.com/careers`,
  teamtailor: (slug) => `https://${slug}.teamtailor.com/jobs`,
};

export const isBoardAts = (ats: string | null | undefined): ats is BoardAts => !!ats && ats in ADAPTERS;

/** A company whose ATS can't be fetched is shown as "adapter pending". */
export const canFetch = (ats: (typeof ATS)[number]) => ats === "workday" || isBoardAts(ats);
