import { createCn } from "cn/config";

/**
 * Class merging that knows the theme's own text sizes (globals.css). Without this,
 * "text-small" counts as a text colour and silently drops e.g. "text-primary-foreground".
 */
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: ["title", "body", "small"] }] } },
});
