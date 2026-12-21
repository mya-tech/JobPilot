"use server";

import { getDb } from "@jobpilot/core/db";
import { removeDiscoveredCompany } from "@jobpilot/core/fetch/discover";
import { revalidatePath } from "next/cache";
import { z } from "zod";

export async function removeCompany(id: number): Promise<void> {
  removeDiscoveredCompany(getDb(), z.number().int().parse(id));
  revalidatePath("/", "layout");
}
