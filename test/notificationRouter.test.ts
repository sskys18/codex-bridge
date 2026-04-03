import test from "node:test";
import assert from "node:assert/strict";
import { NotificationRouter } from "../src/codex/rpcClient.js";

test("NotificationRouter routes turn notifications to the correct handler", () => {
  const router = new NotificationRouter();
  const deltas: string[] = [];
  let completed = false;

  router.registerPending({
    threadId: "thread-1",
    createdAt: Date.now(),
    onAgentDelta(delta) {
      deltas.push(delta);
    },
    onTurnCompleted() {
      completed = true;
    }
  });

  router.dispatch({ method: "turn/started", params: { threadId: "thread-1", turn: { id: "turn-1" } } });
  router.dispatch({ method: "item/agentMessage/delta", params: { turnId: "turn-1", delta: "hel" } });
  router.dispatch({ method: "item/agentMessage/delta", params: { turnId: "turn-1", delta: "lo" } });
  router.dispatch({ method: "turn/completed", params: { threadId: "thread-1", turn: { id: "turn-1" } } });

  assert.deepEqual(deltas, ["hel", "lo"]);
  assert.equal(completed, true);
});
