export function isStaleThreadError(error: unknown): boolean {
  const text = typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : JSON.stringify(error);

  const lower = text.toLowerCase();

  return lower.includes("thread") && (
    lower.includes("not found") ||
    lower.includes("not loaded") ||
    lower.includes("invalid") ||
    lower.includes("unknown")
  );
}
