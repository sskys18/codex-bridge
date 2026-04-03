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
}

export function getOptionalHeader(request: any, name: string): string | undefined {
  return extractHeader(request, name);
}
