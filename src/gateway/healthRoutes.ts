import { spawn } from "node:child_process";
import { CodexAuthAdapter } from "../codex/authAdapter.js";
import { JsonSessionStore } from "../codex/sessionStore.js";
import { BridgeError, anthropicErrorResponse } from "../errors.js";
import { readJsonBody, sendJson } from "./httpUtils.js";

export type HealthRouteDependencies = {
  auth: CodexAuthAdapter;
  sessions: JsonSessionStore;
  codexBin: string;
};

export async function handleHealthAndInternalRequest(
  request: any,
  response: any,
  pathname: string,
  dependencies: HealthRouteDependencies
): Promise<boolean> {
  if (request.method === "GET" && pathname === "/health/live") {
    sendJson(response, 200, { ok: true });
    return true;
  }

  if (request.method === "GET" && pathname === "/health/auth") {
    const report = await dependencies.auth.getReport();
    sendJson(response, 200, {
      auth_state: report.state,
      mode: report.mode || null,
      requires_openai_auth: report.requiresOpenaiAuth ?? null,
      account: report.account || null,
      raw: report.raw
    });
    return true;
  }

  if (request.method === "GET" && pathname === "/health/ready") {
    const report = await dependencies.auth.getReport();
    const appServerState = report.state === "expired_or_unavailable" ? "down" : "up";
    sendJson(response, report.state === "ready" ? 200 : 503, {
      ok: report.state === "ready",
      codex_app_server: appServerState,
      auth_state: report.state,
      account: report.account || null
    });
    return true;
  }

  if (request.method === "GET" && pathname === "/internal/sessions") {
    const bindings = await dependencies.sessions.list();
    sendJson(response, 200, { bindings });
    return true;
  }

  if (request.method === "GET" && pathname === "/internal/codex/account") {
    const account = await dependencies.auth.getAccountReport();
    sendJson(response, 200, { account });
    return true;
  }

  if (request.method === "DELETE" && pathname.startsWith("/internal/sessions/")) {
    const conversationKey = decodeURIComponent(pathname.slice("/internal/sessions/".length));
    await dependencies.sessions.delete(conversationKey);
    sendJson(response, 200, { ok: true });
    return true;
  }

  if (request.method === "POST" && pathname === "/internal/codex/login") {
    const body = (await readJsonBody(request)) as { mode?: string; apiKey?: string; fallbackToCli?: boolean };
    const mode = body.mode || "chatgpt";

    try {
      if (mode === "chatgpt" || mode === "chatgptDeviceCode" || mode === "apiKey") {
        const login = await dependencies.auth.startLogin(mode, body.apiKey);
        sendJson(response, 202, { ok: true, login });
        return true;
      }

      throw new BridgeError(400, "invalid_request", "Unsupported login mode.");
    } catch (error) {
      if (body.fallbackToCli) {
        const child = spawn(dependencies.codexBin, ["login"], {
          detached: true,
          stdio: "ignore"
        });
        child.unref();
        sendJson(response, 202, { ok: true, login: { type: "cli" }, message: "Codex CLI login launched." });
        return true;
      }

      const failure = anthropicErrorResponse(error);
      sendJson(response, failure.status, failure.body);
      return true;
    }
  }

  return false;
}
