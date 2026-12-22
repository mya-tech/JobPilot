/** The questions under the composer on an empty chat, with the tool each one needs. */
export const SUGGESTIONS = [
  { text: "How many jobs did I apply to this week?", tool: "list_applications" },
  { text: "What are my best matches today?", tool: "search_jobs" },
  { text: "Which jobs need my attention?", tool: "get_today_summary" },
  { text: "Summarize my job search progress", tool: "get_stats" },
] as const;
