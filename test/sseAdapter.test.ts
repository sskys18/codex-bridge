import test from "node:test";
import assert from "node:assert/strict";
import { AnthropicSseAdapter } from "../src/gateway/sseAdapter.js";

test("AnthropicSseAdapter emits expected event sequence", () => {
  const adapter = new AnthropicSseAdapter("msg_test");
  const output = [
    adapter.messageStart("opus"),
    adapter.ensureContentStart(),
    adapter.textDelta("hello"),
    adapter.messageStop({ input_tokens: 1, output_tokens: 2 })
  ].filter(Boolean).join("");

  assert.match(output, /event: message_start/);
  assert.match(output, /event: content_block_start/);
  assert.match(output, /event: content_block_delta/);
  assert.match(output, /event: content_block_stop/);
  assert.match(output, /event: message_stop/);
});
