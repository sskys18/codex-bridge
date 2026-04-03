import { getNumber, getObject, isObject } from "./decoders.js";

export function extractUsage(turn: unknown): { input_tokens: number; output_tokens: number } {
  if (!isObject(turn)) {
    return { input_tokens: 0, output_tokens: 0 };
  }

  const usage = getObject(turn, "usage");
  if (!usage) {
    return { input_tokens: 0, output_tokens: 0 };
  }

  return {
    input_tokens: getNumber(usage, "input_tokens") || 0,
    output_tokens: getNumber(usage, "output_tokens") || 0
  };
}
