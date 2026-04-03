import { BridgeError } from "../errors.js";

export async function readJsonBody(request: any, maxBytes = 1024 * 1024): Promise<unknown> {
  const chunks: any[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      throw new BridgeError(413, "invalid_request", "Request body too large.");
    }
    chunks.push(chunk);
  }

  const text = Buffer.concat(chunks).toString("utf8");

  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new BridgeError(400, "invalid_request", "Request body must be valid JSON.");
  }
}

export function sendJson(response: any, status: number, body: unknown, headers?: Record<string, string>): void {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      response.setHeader(key, value);
    }
  }
  response.end(JSON.stringify(body));
}
