import type { Hook } from "@hono/zod-validator";

function formatPath(path: (string | number | symbol)[]): string {
  return path.reduce<string>((acc, seg, i) => {
    if (typeof seg === "number") return `${acc}[${seg}]`;
    const s = typeof seg === "symbol" ? String(seg) : seg;
    return i === 0 ? s : `${acc}.${s}`;
  }, "");
}

/**
 * Shared zValidator hook — turns Zod errors into a readable list of issues.
 *
 * Response on failure:
 * {
 *   "error": "Validation error",
 *   "issues": [{ "field": "placements[0].x", "message": "Expected number, received string" }]
 * }
 */
// biome-ignore lint/suspicious/noExplicitAny: hook must be generic across all schemas
export const zodHook: Hook<any, any, any, any, any, any> = (result, c) => {
  if (!result.success) {
    // biome-ignore lint/suspicious/noExplicitAny: Zod issue shape varies by version
    const issues = (result.error?.issues ?? []).map((issue: any) => ({
      field: formatPath(issue.path ?? []) || "(root)",
      message: String(issue.message),
    }));
    return c.json({ error: "Validation error", issues }, 400);
  }
};
