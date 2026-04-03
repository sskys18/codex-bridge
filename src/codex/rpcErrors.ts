import { getNumber, getString, isObject } from "./decoders.js";

export type NormalizedRpcError = {
  code: string;
  message: string;
  retryable: boolean;
  status: number;
};

export function normalizeRpcError(error: unknown): NormalizedRpcError {
  let message = "Codex execution failed.";
  let numericCode: number | undefined;

  if (typeof error === "string") {
    message = error;
  } else if (error instanceof Error) {
    message = error.message;
  } else if (isObject(error)) {
    message = getString(error, "message") || JSON.stringify(error);
    numericCode = getNumber(error, "code");
  } else if (typeof error !== "undefined") {
    message = JSON.stringify(error);
  }

  const lower = message.toLowerCase();

  if (numericCode === -32001 || lower.includes("overloaded") || lower.includes("retry later")) {
    return {
      code: "codex_overloaded",
      message: "Codex app-server is overloaded. Retry later.",
      retryable: true,
      status: 503
    };
  }

  if (lower.includes("not authenticated") || lower.includes("codex login") || lower.includes("login required")) {
    return {
      code: "codex_auth_required",
      message: "Codex is not authenticated. Run `codex` or `codex login`.",
      retryable: false,
      status: 503
    };
  }

  if (lower.includes("timeout")) {
    return {
      code: "upstream_timeout",
      message: "Codex request timed out.",
      retryable: true,
      status: 504
    };
  }

  if (lower.includes("spawn") || lower.includes("app-server exited")) {
    return {
      code: "codex_unavailable",
      message: "Codex app-server is unavailable.",
      retryable: true,
      status: 503
    };
  }

  return {
    code: "codex_execution_failed",
    message,
    retryable: false,
    status: 502
  };
}
