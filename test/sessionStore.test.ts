import test from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { JsonSessionStore } from "../src/codex/sessionStore.js";

const filePath = `.tmp-session-store-${Date.now()}.json`;

test("JsonSessionStore persists and retrieves bindings", async () => {
  const store = new JsonSessionStore(filePath);
  await store.put({
    conversationKey: "conv-1",
    codexThreadId: "thread-1",
    publicModel: "opus",
    backendModel: "gpt-5.4",
    createdAt: 1,
    updatedAt: 1
  });

  const binding = await store.get("conv-1");
  assert.equal(binding?.codexThreadId, "thread-1");

  const bindings = await store.list();
  assert.equal(bindings.length, 1);

  await store.delete("conv-1");
  assert.equal(await store.get("conv-1"), null);

  await rm(filePath, { force: true });
});
