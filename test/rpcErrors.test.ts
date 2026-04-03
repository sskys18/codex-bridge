import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRpcError } from "../src/codex/rpcErrors.js";

test("normalizeRpcError maps overload errors", () => {
  const normalized = normalizeRpcError({ code: -32001, message: "Server overloaded; retry later." });
  assert.equal(normalized.code, "codex_overloaded");
  assert.equal(normalized.status, 503);
});

test("normalizeRpcError maps auth errors", () => {
  const normalized = normalizeRpcError(new Error("Not authenticated, run codex login"));
  assert.equal(normalized.code, "codex_auth_required");
});
