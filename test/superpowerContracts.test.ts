import test from "node:test";
import assert from "node:assert/strict";
import { buildDecisionPoint, buildReviewerPrompt, validateExecuteRequest, validateReviewRequest } from "../src/superpower/contracts.js";

test("decision point includes inline, subagent, and codex_execute options", () => {
  const decision = buildDecisionPoint({ task: "Implement feature" }) as any;
  assert.equal(decision.type, "decision_point");
  assert.deepEqual(decision.choices.map((choice: any) => choice.id), ["inline", "subagent", "codex_execute"]);
  assert.equal(decision.recommended, "codex_execute");
});

test("validateExecuteRequest requires task and normalizes arrays", () => {
  const request = validateExecuteRequest({ task: "Do work", scope: ["src/a.ts"], constraints: ["No deps"] });
  assert.equal(request.task, "Do work");
  assert.deepEqual(request.scope, ["src/a.ts"]);
});

test("validateReviewRequest rejects fixNarrative", () => {
  assert.throws(() => validateReviewRequest({ task: "Review", diff: "diff --git", fixNarrative: "secret" }));
});

test("buildReviewerPrompt includes diff and avoids narrative dependency language", () => {
  const prompt = buildReviewerPrompt({ task: "Review changes", diff: "diff --git a/file b/file", codeContext: ["src/file.ts"] });
  assert.match(prompt, /Diff:/);
  assert.match(prompt, /Do not assume any implementer fix narrative/);
});
