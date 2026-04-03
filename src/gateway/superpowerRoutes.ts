import { CodexAuthAdapter } from "../codex/authAdapter.js";
import { SuperpowerBroker } from "../superpower/broker.js";
import { buildDecisionPoint, validateDecisionRequest, validateExecuteRequest, validateReviewRequest } from "../superpower/contracts.js";
import { getOptionalHeader, requireGatewayAuth } from "./authMiddleware.js";
import { readJsonBody, sendJson } from "./httpUtils.js";

export type SuperpowerRouteDependencies = {
  gatewayApiKey: string;
  auth: CodexAuthAdapter;
  broker: SuperpowerBroker;
};

export async function handleSuperpowerRequest(request: any, response: any, pathname: string, deps: SuperpowerRouteDependencies): Promise<boolean> {
  if (request.method !== "POST") {
    return false;
  }

  if (!["/v1/superpower/decision", "/v1/codex/execute", "/v1/codex/review"].includes(pathname)) {
    return false;
  }

  requireGatewayAuth(request, deps.gatewayApiKey);
  await deps.auth.ensureReady();
  const body = await readJsonBody(request);

  if (pathname === "/v1/superpower/decision") {
    const decision = buildDecisionPoint(validateDecisionRequest(body));
    sendJson(response, 200, decision);
    return true;
  }

  if (pathname === "/v1/codex/execute") {
    const result = await deps.broker.runExecutor(validateExecuteRequest(body));
    sendJson(response, 200, result, {
      "x-superpower-lane": "executor",
      "x-bridge-conversation-id": String((result as any).conversationId || getOptionalHeader(request, "x-bridge-conversation-id") || "")
    });
    return true;
  }

  if (pathname === "/v1/codex/review") {
    const result = await deps.broker.runReviewer(validateReviewRequest(body));
    sendJson(response, 200, result, {
      "x-superpower-lane": "reviewer"
    });
    return true;
  }

  return false;
}
