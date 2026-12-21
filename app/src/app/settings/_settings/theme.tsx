"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Row, Rows } from "@/components/rows";
import { Select } from "@/components/ui/select";

const noSubscribe = () => () => {};

/** Saved in this browser by next-themes, not in the database. */
export function ThemeSetting() {
  const { theme, setTheme } = useTheme();
  // The saved theme is only known in the browser: until then, show nothing chosen.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  return (
    <Rows>
      <Row label={<label htmlFor="theme">Theme</label>} description="Saved in this browser.">
        <Select id="theme" disabled={!mounted} value={mounted ? (theme ?? "system") : "system"} onChange={(e) => setTheme(e.target.value)}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </Select>
      </Row>
    </Rows>
  );
}
