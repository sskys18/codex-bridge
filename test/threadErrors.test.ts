import test from "node:test";
import assert from "node:assert/strict";
import { isStaleThreadError } from "../src/codex/threadErrors.js";

test("isStaleThreadError detects stale thread failures", () => {
  assert.equal(isStaleThreadError(new Error("Thread not loaded")), true);
  assert.equal(isStaleThreadError(new Error("Socket timeout")), false);
});
