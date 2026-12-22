import { KnowledgeError, loadFullProfile } from "@jobpilot/core/knowledge/full";
import { isMissing } from "@jobpilot/core/knowledge/schema";

/**
 * My names from the profile, or null while it's missing or broken. Read on the
 * server for the page only: never sent to the AI.
 */
export function getProfileNames(): { full: string; first: string } | null {
  try {
    const { basics } = loadFullProfile();
    const full = isMissing(basics.name) ? null : basics.name;
    const preferred = isMissing(basics.preferredName) ? null : basics.preferredName;
    const name = preferred ?? full;
    if (!name) return null;
    return { full: name, first: preferred ?? name.split(/\s+/)[0] ?? name };
  } catch (error) {
    if (error instanceof KnowledgeError) return null;
    throw error;
  }
}
