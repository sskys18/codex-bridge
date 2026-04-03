import test from "node:test";
import assert from "node:assert/strict";
import { buildTurnInputText } from "../src/gateway/messagesRoute.js";

test("buildTurnInputText includes full transcript in full mode", () => {
  const text = buildTurnInputText({
    model: "opus",
    system: "You are helpful.",
    messages: [
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello" },
      { role: "user", content: "Explain" }
    ]
  }, "full");

  assert.match(text, /System:/);
  assert.match(text, /user:\nHi/);
  assert.match(text, /assistant:\nHello/);
  assert.match(text, /user:\nExplain/);
});

test("buildTurnInputText only sends latest user message in incremental mode", () => {
  const text = buildTurnInputText({
    model: "opus",
    messages: [
      { role: "user", content: "Old" },
      { role: "assistant", content: "Old reply" },
      { role: "user", content: "Newest" }
    ]
  }, "incremental");

  assert.equal(text, "user:\nNewest");
});
