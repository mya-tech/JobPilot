export const TIME_ZONE = "America/Toronto";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, dateStyle: "medium" });

/** Timestamps are stored in UTC and only converted here, for display. */
export const formatDateTime = (date: Date) => formatter.format(date);
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day in Toronto as YYYY-MM-DD, for date inputs. */
export const toDateInput = (date: Date) => dayFormatter.format(date);

/** Monday of the current week in Toronto, as YYYY-MM-DD. */
export function getWeekStart(now = new Date()): string {
  const day = new Date(`${toDateInput(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

export const formatDate = (date: Date) => dateFormatter.format(date);

/** "5h" or "3d". */
export function formatAge(date: Date, now = new Date()): string {
  const hours = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 3_600_000));
  if (hours < 1) return "<1h";
  return hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}
