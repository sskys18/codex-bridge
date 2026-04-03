import test from "node:test";
import assert from "node:assert/strict";
import { resolveModel } from "../src/core/modelRegistry.js";

test("resolveModel always returns default backend model", () => {
  assert.equal(resolveModel("opus").backendModel, "gpt-5.4");
  assert.equal(resolveModel("sonnet").backendModel, "gpt-5.4");
  assert.equal(resolveModel("anything").backendModel, "gpt-5.4");
});
