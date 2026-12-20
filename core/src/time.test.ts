import { expect, it } from "vitest";
import { formatAge, formatDateTime } from "./time";

it("shows UTC timestamps in Toronto time, in winter and summer", () => {
  expect(formatDateTime(new Date("2026-01-15T02:30:00Z"))).toMatch(/Jan.* 14, 2026.*9:30/);
  expect(formatDateTime(new Date("2026-07-15T02:30:00Z"))).toMatch(/Jul.* 14, 2026.*10:30/);
});

it("shows the age in hours, then days", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  const age = (hours: number) => formatAge(new Date(now.getTime() - hours * 3_600_000), now);
  expect([0.5, 5, 47, 48, 240].map(age)).toEqual(["<1h", "5h", "47h", "2d", "10d"]);
});
