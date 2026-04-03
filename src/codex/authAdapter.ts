import { readFile } from "node:fs/promises";
import { BridgeError } from "../errors.js";
import { getBoolean, getObject, getString, isObject } from "./decoders.js";
import { CodexRpcClient } from "./rpcClient.js";

export type BridgeAuthState = "ready" | "needs_login" | "expired_or_unavailable" | "unknown";

export type BridgeAccountReport = {
  type?: string;
  email?: string;
  planType?: string;
  raw: unknown;
};

export type AuthSourceCheck = {
  present: boolean;
  path?: string;
};

export type BridgeAuthReport = {
  state: BridgeAuthState;
  mode?: string;
  requiresOpenaiAuth?: boolean;
  account?: BridgeAccountReport | null;
  authSource?: AuthSourceCheck;
  raw: unknown;
};

function parseAccount(raw: unknown): BridgeAccountReport | null {
  if (!isObject(raw)) {
    return null;
  }

  return {
    type: getString(raw, "type"),
    email: getString(raw, "email"),
    planType: getString(raw, "planType"),
    raw
  };
}

function uniquePaths(paths: string[]): string[] {
  return [...new Set(paths.filter(Boolean))];
}

export function getAuthSourceCandidates(): string[] {
  const codeXHome = process.env.CODEX_HOME;
  const home = process.env.HOME;
  return uniquePaths([
    codeXHome ? `${codeXHome}/auth.json` : "",
    `${process.cwd()}/.codex/auth.json`,
    home ? `${home}/.codex/auth.json` : ""
  ]);
}

export async function detectAuthSource(): Promise<AuthSourceCheck> {
  for (const candidate of getAuthSourceCandidates()) {
    try {
      const content = await readFile(candidate, "utf8");
      if (String(content).trim().length > 0) {
        return { present: true, path: candidate };
      }
    } catch {
      // Try next candidate.
    }
  }

  return { present: false };
}

export function parseAuthStatus(raw: unknown): BridgeAuthReport {
  if (!isObject(raw)) {
    return { state: "unknown", raw };
  }

  const authMethod = getString(raw, "authMethod");
  const authToken = getString(raw, "authToken");
  const requiresOpenaiAuth = getBoolean(raw, "requiresOpenaiAuth");

  if (authToken && authToken.length > 0) {
    return { state: "ready", mode: authMethod, requiresOpenaiAuth, raw };
  }

  if (authMethod === "apikey" && requiresOpenaiAuth !== true) {
    return { state: "ready", mode: authMethod, requiresOpenaiAuth, raw };
  }

  if (requiresOpenaiAuth === false) {
    return { state: "ready", mode: authMethod, requiresOpenaiAuth, raw };
  }

  if (requiresOpenaiAuth === true || authMethod === "chatgpt" || authMethod === "chatgptAuthTokens") {
    return { state: "needs_login", mode: authMethod, requiresOpenaiAuth, raw };
  }

  return { state: "unknown", mode: authMethod, requiresOpenaiAuth, raw };
}

export function applyAuthSourceHint(authReport: BridgeAuthReport, authSource: AuthSourceCheck): BridgeAuthReport {
  const next: BridgeAuthReport = {
    ...authReport,
    authSource
  };

  if (
    next.state !== "ready" &&
    authSource.present &&
    (next.mode === "chatgpt" || next.mode === "chatgptAuthTokens")
  ) {
    return {
      ...next,
      state: "ready"
    };
  }

  return next;
}

export function enrichAuthReport(authReport: BridgeAuthReport, accountRaw: unknown): BridgeAuthReport {
  const account = parseAccount(accountRaw);
  if (!account) {
    return authReport;
  }

  if (authReport.state !== "ready" && (account.type === "chatgpt" || account.type === "apiKey")) {
    return {
      ...authReport,
      state: "ready",
      mode: authReport.mode || account.type,
      account
    };
  }

  return {
    ...authReport,
    account,
    mode: authReport.mode || account.type
  };
}

export class CodexAuthAdapter {
  private rpc: CodexRpcClient;

  constructor(rpc: CodexRpcClient) {
    this.rpc = rpc;
  }

  async getAccountReport(): Promise<BridgeAccountReport | null> {
    try {
      const raw = await this.rpc.accountRead();
      if (!isObject(raw)) {
        return null;
      }
      return parseAccount(getObject(raw, "account") || raw);
    } catch {
      return null;
    }
  }

  async getReport(): Promise<BridgeAuthReport> {
    try {
      const raw = await this.rpc.getAuthStatus();
      let report = parseAuthStatus(raw);
      report = applyAuthSourceHint(report, await detectAuthSource());
      const accountRaw = await this.rpc.accountRead();
      if (isObject(accountRaw)) {
        report = enrichAuthReport(report, getObject(accountRaw, "account") || accountRaw);
      }
      return report;
    } catch (error) {
      return {
        state: "expired_or_unavailable",
        raw: {
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }

  async startLogin(mode: "chatgpt" | "chatgptDeviceCode" | "apiKey", apiKey?: string): Promise<unknown> {
    if (mode === "apiKey") {
      if (!apiKey) {
        throw new BridgeError(400, "invalid_request", "`apiKey` is required for apiKey login mode.");
      }
      return this.rpc.loginAccount({ type: "apiKey", apiKey });
    }

    return this.rpc.loginAccount({ type: mode });
  }

  async ensureReady(): Promise<BridgeAuthReport> {
    const report = await this.getReport();
    if (report.state !== "ready") {
      throw new BridgeError(503, "codex_auth_required", "Codex is not authenticated. Run `codex` or `codex login`.");
    }
    return report;
  }
}
