import { BridgeError } from "../errors.js";

function extractHeader(request: any, name: string): string | undefined {
  const headers = request.headers || {};
  const value = headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return typeof value === "string" ? value : undefined;
}

export function requireGatewayAuth(request: any, expectedApiKey: string): void {
  if (!expectedApiKey) {
    return;
  }

  const headers = request.headers || {};
  const providedApiKey = headers["x-api-key"];
  if (typeof providedApiKey !== "string" || providedApiKey !== expectedApiKey) {
    throw new BridgeError(401, "gateway_unauthorized", "Invalid or missing gateway API key.");
  }
}

export function getOptionalHeader(request: any, name: string): string | undefined {
  return extractHeader(request, name);
}
