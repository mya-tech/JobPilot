import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { getDataDir, getRepoRoot } from "./paths";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("doesn't depend on the folder the process starts from", () => {
  vi.stubEnv("JOBPILOT_DATA_DIR", "");
  vi.spyOn(process, "cwd").mockReturnValue("/somewhere/else");
  expect(getDataDir()).toBe(join(getRepoRoot(), "storage"));
});

it("uses JOBPILOT_DATA_DIR, resolving relative paths from the repo root", () => {
  vi.stubEnv("JOBPILOT_DATA_DIR", "/data/jobpilot");
  expect(getDataDir()).toBe("/data/jobpilot");
  vi.stubEnv("JOBPILOT_DATA_DIR", "my-data");
  expect(getDataDir()).toBe(join(getRepoRoot(), "my-data"));
});
