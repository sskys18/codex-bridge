import { randomUUID } from "node:crypto";
import { BridgeError } from "../errors.js";
import {
  CodexExecuteRequest,
  CodexReviewRequest,
  SuperpowerDecisionOption,
  SuperpowerDecisionRequest
} from "../types.js";

type Choice = {
  id: SuperpowerDecisionOption;
  label: string;
  description: string;
};

function ensureNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new BridgeError(400, "invalid_request", `\`${field}\` is required.`);
  }
  return value.trim();
}

function ensureStringArray(value: unknown, field: string): string[] {
  if (typeof value === "undefined") {
    return [];
  }

  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new BridgeError(400, "invalid_request", `\`${field}\` must be an array of strings.`);
  }

  return value.map((item) => item.trim()).filter(Boolean);
}

export function validateDecisionRequest(value: unknown): SuperpowerDecisionRequest {
  if (!value || typeof value !== "object") {
    throw new BridgeError(400, "invalid_request", "Decision request must be an object.");
  }

  const request = value as SuperpowerDecisionRequest;
  request.task = ensureNonEmptyString(request.task, "task");
  request.scope = ensureStringArray(request.scope, "scope");
  request.constraints = ensureStringArray(request.constraints, "constraints");
  request.acceptanceCriteria = ensureStringArray(request.acceptanceCriteria, "acceptanceCriteria");
  return request;
}

export function buildDecisionPoint(request: SuperpowerDecisionRequest): Record<string, unknown> {
  const allowInline = request.allowInline !== false;
  const allowSubagent = request.allowSubagent !== false;
  const allowCodexExecute = request.allowCodexExecute !== false;

  const choices: Choice[] = [];
  if (allowInline) {
    choices.push({
      id: "inline",
      label: "inline",
      description: "Claude handles the work directly in the current flow."
    });
  }
  if (allowSubagent) {
    choices.push({
      id: "subagent",
      label: "subagent",
      description: "Claude delegates to a regular subagent lane."
    });
  }
  if (allowCodexExecute) {
    choices.push({
      id: "codex_execute",
      label: "Codex execute",
      description: "Claude delegates execution to the Codex worker lane."
    });
  }

  if (choices.length === 0) {
    throw new BridgeError(400, "invalid_request", "At least one decision-point choice must be enabled.");
  }

  const recommended = request.preferred || (allowCodexExecute ? "codex_execute" : choices[0].id);

  return {
    type: "decision_point",
    decisionId: randomUUID(),
    task: request.task,
    choices,
    recommended,
    scope: request.scope || [],
    constraints: request.constraints || [],
    acceptanceCriteria: request.acceptanceCriteria || []
  };
}

export function validateExecuteRequest(value: unknown): CodexExecuteRequest {
  if (!value || typeof value !== "object") {
    throw new BridgeError(400, "invalid_request", "Execute request must be an object.");
  }

  const request = value as CodexExecuteRequest;
  request.task = ensureNonEmptyString(request.task, "task");
  request.scope = ensureStringArray(request.scope, "scope");
  request.constraints = ensureStringArray(request.constraints, "constraints");
  request.acceptanceCriteria = ensureStringArray(request.acceptanceCriteria, "acceptanceCriteria");
  return request;
}

export function validateReviewRequest(value: unknown): CodexReviewRequest {
  if (!value || typeof value !== "object") {
    throw new BridgeError(400, "invalid_request", "Review request must be an object.");
  }

  if (Object.prototype.hasOwnProperty.call(value, "fixNarrative")) {
    throw new BridgeError(400, "invalid_request", "Reviewer requests must not include fixNarrative.");
  }

  const request = value as CodexReviewRequest;
  request.task = ensureNonEmptyString(request.task, "task");
  request.diff = ensureNonEmptyString(request.diff, "diff");
  request.codeContext = ensureStringArray(request.codeContext, "codeContext");
  request.reviewCriteria = ensureStringArray(request.reviewCriteria, "reviewCriteria");
  return request;
}

export function buildExecutorPrompt(request: CodexExecuteRequest): string {
  const lines = [
    "You are Codex executor lane inside a Claude-led superpower workflow.",
    "Execute the requested task directly and return the result for Claude.",
    `Task:\n${request.task}`
  ];

  if (request.scope && request.scope.length) {
    lines.push(`Scope:\n- ${request.scope.join("\n- ")}`);
  }
  if (request.constraints && request.constraints.length) {
    lines.push(`Constraints:\n- ${request.constraints.join("\n- ")}`);
  }
  if (request.acceptanceCriteria && request.acceptanceCriteria.length) {
    lines.push(`Acceptance Criteria:\n- ${request.acceptanceCriteria.join("\n- ")}`);
  }

  return lines.join("\n\n");
}

export function buildReviewerPrompt(request: CodexReviewRequest): string {
  const lines = [
    "You are Codex reviewer lane inside a Claude-led superpower workflow.",
    "Review independently using only the task, diff, and code context below.",
    "Do not assume any implementer fix narrative beyond the actual diff and code.",
    `Task:\n${request.task}`,
    `Diff:\n${request.diff}`
  ];

  if (request.codeContext && request.codeContext.length) {
    lines.push(`Code Context:\n- ${request.codeContext.join("\n- ")}`);
  }
  if (request.reviewCriteria && request.reviewCriteria.length) {
    lines.push(`Review Criteria:\n- ${request.reviewCriteria.join("\n- ")}`);
  }

  return lines.join("\n\n");
}
