import { readFileSync } from "node:fs";
import { z } from "zod";

const ScenarioPieceSchema = z.object({
  pieceW: z.number().positive(),
  pieceH: z.number().positive(),
  qty: z.number().int().min(1),
  gainPerPiece: z.number(),
});

export const ScenarioOrderSchema = z.object({
  at: z.number().min(0).describe("Seconds from scheduler start when this order is injected"),
  category: z.enum(["premium", "normal"]),
  supportW: z.number().positive(),
  supportH: z.number().positive(),
  unit: z.string().min(1),
  pieces: z.array(ScenarioPieceSchema).min(1),
  deadlineSecs: z.number().positive().describe("Deadline in seconds from injection time"),
  errorPenalty: z.number(),
  delayPenalty: z.number(),
});

export const ScenarioSchema = z.array(ScenarioOrderSchema).min(1);

export type ScenarioOrder = z.infer<typeof ScenarioOrderSchema>;
export type Scenario = z.infer<typeof ScenarioSchema>;

export function loadScenario(path: string): Scenario | null {
  try {
    const text = readFileSync(path, "utf-8");
    return ScenarioSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}
