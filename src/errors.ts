import { normalizeRpcError } from "./codex/rpcErrors.js";

export class BridgeError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function edgeErrorType(code: string): string {
  if (code === "gateway_unauthorized" || code === "codex_auth_required") {
    return "authentication_error";
  }

  if (code === "invalid_request" || code === "unsupported_model") {
    return "invalid_request_error";
  }

  return "api_error";
}

export function anthropicErrorResponse(error: unknown): { status: number; body: Record<string, unknown> } {
  if (error instanceof BridgeError) {
    return {
      status: error.status,
      body: {
        type: "error",
        error: {
          type: edgeErrorType(error.code),
          message: error.message
        }
      }
    };
  }

  const normalized = normalizeRpcError(error);
  return {
    status: normalized.status,
    body: {
      type: "error",
      error: {
        type: edgeErrorType(normalized.code),
        message: normalized.message
      }
    }
  };
}
