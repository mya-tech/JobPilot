import { expect, it } from "vitest";
import { formatDateTime } from "./time";

it("shows UTC timestamps in Toronto time, in winter and summer", () => {
  expect(formatDateTime(new Date("2026-01-15T02:30:00Z"))).toMatch(/Jan.* 14, 2026.*9:30/);
  expect(formatDateTime(new Date("2026-07-15T02:30:00Z"))).toMatch(/Jul.* 14, 2026.*10:30/);
});
