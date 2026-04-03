import { randomUUID } from "node:crypto";
import { CodexAuthAdapter } from "../codex/authAdapter.js";
import { BridgeSessionManager, ThreadBindingResult } from "../codex/bridgeSession.js";
import { CodexRpcClient } from "../codex/rpcClient.js";
import { startTurnWithRecovery } from "../codex/turnExecutor.js";
import { extractUsage } from "../codex/usage.js";
import { BridgeConfig } from "../config.js";
import { BridgeError } from "../errors.js";
import { AnthropicMessagesRequest, AnthropicContentBlock, AnthropicMessageInput } from "../types.js";
import { getOptionalHeader, requireGatewayAuth } from "./authMiddleware.js";
import { readJsonBody, sendJson } from "./httpUtils.js";
import { AnthropicSseAdapter } from "./sseAdapter.js";

export type MessageRouteDependencies = {
  config: BridgeConfig;
  auth: CodexAuthAdapter;
  rpc: CodexRpcClient;
  sessions: BridgeSessionManager;
};

export function extractTextContent(content: string | AnthropicContentBlock[] | undefined): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  const textBlocks = content.filter((block) => block && block.type === "text" && typeof block.text === "string");
  const unsupportedBlocks = content.filter((block) => !block || block.type !== "text");

  if (unsupportedBlocks.length > 0) {
    throw new BridgeError(400, "invalid_request", "Only text content blocks are supported.");
  }

  return textBlocks.map((block) => block.text).join("\n");
}

export function validateMessagesRequest(value: unknown): AnthropicMessagesRequest {
  if (!value || typeof value !== "object") {
    throw new BridgeError(400, "invalid_request", "Request body must be an object.");
  }

  const body = value as AnthropicMessagesRequest;

  if (typeof body.model !== "string" || body.model.length === 0) {
    throw new BridgeError(400, "invalid_request", "`model` is required.");
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new BridgeError(400, "invalid_request", "`messages` must be a non-empty array.");
  }

  for (const message of body.messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) {
      throw new BridgeError(400, "invalid_request", "Messages must have role `user` or `assistant`.");
    }
    extractTextContent(message.content);
  }

  extractTextContent(body.system);
  return body;
}

function toTranscriptLine(message: AnthropicMessageInput): string {
  return `${message.role}:\n${extractTextContent(message.content)}`;
}

function getLastUserMessage(messages: AnthropicMessageInput[]): AnthropicMessageInput | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") {
      return messages[index];
    }
  }
  return undefined;
}

export function buildTurnInputText(body: AnthropicMessagesRequest, mode: "full" | "incremental"): string {
  if (mode === "full") {
    const parts = [] as string[];
    const systemText = extractTextContent(body.system);
    if (systemText) {
      parts.push(`System:\n${systemText}`);
    }
    for (const message of body.messages) {
      parts.push(toTranscriptLine(message));
    }
    return parts.join("\n\n");
  }

  const lastUserMessage = getLastUserMessage(body.messages);
  if (!lastUserMessage) {
    throw new BridgeError(400, "invalid_request", "Incremental requests require at least one user message.");
  }

  return `user:\n${extractTextContent(lastUserMessage.content)}`;
}

export async function handleMessagesRequest(request: any, response: any, dependencies: MessageRouteDependencies): Promise<void> {
  requireGatewayAuth(request, dependencies.config.gatewayApiKey);
  await dependencies.auth.ensureReady();

  const body = validateMessagesRequest(await readJsonBody(request));
  const conversationKey = getOptionalHeader(request, "x-bridge-conversation-id") || randomUUID();
  const forceReset = (getOptionalHeader(request, "x-bridge-reset") || "").toLowerCase() === "true";

  const threadResult: ThreadBindingResult = await dependencies.sessions.getOrCreateThread(
    conversationKey,
    body.model,
    process.cwd(),
    { forceReset }
  );

  const fullInputText = buildTurnInputText(body, "full");
  const incrementalInputText = buildTurnInputText(body, threadResult.createdFresh ? "full" : "incremental");

  if (body.stream) {
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-bridge-conversation-id": conversationKey,
      "x-bridge-thread-reset": String(threadResult.createdFresh)
    });

    const adapter = new AnthropicSseAdapter();
    response.write(adapter.messageStart(body.model));

    let currentTurnId = "";
    let settled = false;

    const handler = dependencies.rpc.registerTurnHandler({
      threadId: threadResult.binding.codexThreadId,
      createdAt: Date.now(),
      onAgentDelta(delta) {
        const contentStart = adapter.ensureContentStart();
        if (contentStart) {
          response.write(contentStart);
        }
        response.write(adapter.textDelta(delta));
      },
      onTurnCompleted(turn) {
        settled = true;
        response.write(adapter.messageStop(extractUsage(turn)));
        response.end();
      },
      onError() {
        if (!settled) {
          settled = true;
          response.end();
        }
      }
    });

    try {
      const startResult = await startTurnWithRecovery({
        rpc: dependencies.rpc,
        sessions: dependencies.sessions,
        handler,
        conversationKey,
        publicModel: body.model,
        cwd: process.cwd(),
        binding: threadResult.binding,
        initialInputText: incrementalInputText,
        recoveryInputText: fullInputText
      });
      currentTurnId = startResult.turn.id;
    } catch (error) {
      dependencies.rpc.cancelTurnHandler(handler);
      throw error;
    }

    request.on("close", async () => {
      if (!settled && currentTurnId) {
        try {
          await dependencies.rpc.turnInterrupt(handler.threadId, currentTurnId);
        } catch {
          // Ignore interrupt failures during disconnect cleanup.
        }
      }
    });

    return;
  }

  let finalText = "";
  let finalUsage = { input_tokens: 0, output_tokens: 0 };

  await new Promise<void>(async (resolve, reject) => {
    const handler = dependencies.rpc.registerTurnHandler({
      threadId: threadResult.binding.codexThreadId,
      createdAt: Date.now(),
      onAgentDelta(delta) {
        finalText += delta;
      },
      onTurnCompleted(turn) {
        finalUsage = extractUsage(turn);
        resolve();
      },
      onError(error) {
        reject(error);
      }
    });

    try {
      await startTurnWithRecovery({
        rpc: dependencies.rpc,
        sessions: dependencies.sessions,
        handler,
        conversationKey,
        publicModel: body.model,
        cwd: process.cwd(),
        binding: threadResult.binding,
        initialInputText: incrementalInputText,
        recoveryInputText: fullInputText
      });
    } catch (error) {
      dependencies.rpc.cancelTurnHandler(handler);
      reject(error);
    }
  });

  sendJson(response, 200, {
    id: `msg_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: body.model,
    content: [{ type: "text", text: finalText }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: finalUsage
  }, {
    "x-bridge-conversation-id": conversationKey,
    "x-bridge-thread-reset": String(threadResult.createdFresh)
  });
}
