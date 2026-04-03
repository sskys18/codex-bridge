import test from "node:test";
import assert from "node:assert/strict";
import { applyAuthSourceHint, enrichAuthReport, parseAuthStatus } from "../src/codex/authAdapter.js";

test("parseAuthStatus treats auth token as ready", () => {
  const report = parseAuthStatus({ authMethod: "chatgpt", authToken: "token", requiresOpenaiAuth: true });
  assert.equal(report.state, "ready");
});

test("parseAuthStatus detects login-needed shape", () => {
  const report = parseAuthStatus({ authMethod: "chatgpt", authToken: null, requiresOpenaiAuth: true });
  assert.equal(report.state, "needs_login");
});

test("applyAuthSourceHint upgrades chatgpt auth when auth file is present", () => {
  const auth = parseAuthStatus({ authMethod: "chatgpt", authToken: null, requiresOpenaiAuth: true });
  const upgraded = applyAuthSourceHint(auth, { present: true, path: "/tmp/auth.json" });
  assert.equal(upgraded.state, "ready");
  assert.equal(upgraded.authSource?.path, "/tmp/auth.json");
});

test("parseAuthStatus treats apikey without openai auth requirement as ready", () => {
  const report = parseAuthStatus({ authMethod: "apikey", authToken: null, requiresOpenaiAuth: false });
  assert.equal(report.state, "ready");
});

test("enrichAuthReport upgrades auth state when account/read returns a chatgpt account", () => {
  const auth = parseAuthStatus({ authMethod: "chatgpt", authToken: null, requiresOpenaiAuth: true });
  const enriched = enrichAuthReport(auth, { type: "chatgpt", email: "user@example.com", planType: "pro" });
  assert.equal(enriched.state, "ready");
  assert.equal(enriched.account?.email, "user@example.com");
  assert.equal(enriched.account?.planType, "pro");
});
