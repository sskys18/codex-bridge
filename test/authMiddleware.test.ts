import test from "node:test";
import assert from "node:assert/strict";
import { BridgeError } from "../src/errors.js";
import { requireGatewayAuth } from "../src/gateway/authMiddleware.js";

test("gateway auth is optional when no API key is configured", () => {
  assert.doesNotThrow(() => requireGatewayAuth({ headers: {} }, ""));
});

test("gateway auth accepts the configured x-api-key", () => {
  assert.doesNotThrow(() => requireGatewayAuth({ headers: { "x-api-key": "configured-key" } }, "configured-key"));
});

test("gateway auth rejects missing, incorrect, and ambiguous keys with 401", () => {
  const invalidRequests = [
    { headers: {} },
    { headers: { "x-api-key": "incorrect-key" } },
    { headers: { "x-api-key": ["configured-key", "incorrect-key"] } }
  ];

  for (const request of invalidRequests) {
    assert.throws(
      () => requireGatewayAuth(request, "configured-key"),
      (error: unknown) => error instanceof BridgeError
        && error.status === 401
        && error.code === "gateway_unauthorized"
        && error.message === "Invalid or missing gateway API key."
    );
  }
});
