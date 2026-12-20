export const TIME_ZONE = "America/Toronto";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

/** Timestamps are stored in UTC and only converted here, for display. */
export const formatDateTime = (date: Date) => formatter.format(date);
