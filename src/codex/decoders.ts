export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function getString(object: Record<string, unknown>, key: string): string | undefined {
  const value = object[key];
  return typeof value === "string" ? value : undefined;
}

export function getBoolean(object: Record<string, unknown>, key: string): boolean | undefined {
  const value = object[key];
  return typeof value === "boolean" ? value : undefined;
}

export function getNumber(object: Record<string, unknown>, key: string): number | undefined {
  const value = object[key];
  return typeof value === "number" ? value : undefined;
}

export function getObject(object: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = object[key];
  return isObject(value) ? value : undefined;
}
