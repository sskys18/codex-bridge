import { randomUUID } from "node:crypto";
import { BridgeSessionManager } from "../codex/bridgeSession.js";
import { CodexRpcClient } from "../codex/rpcClient.js";
import { extractUsage } from "../codex/usage.js";
import { startTurnWithRecovery } from "../codex/turnExecutor.js";
import { CodexExecuteRequest, CodexReviewRequest } from "../types.js";
import { buildExecutorPrompt, buildReviewerPrompt } from "./contracts.js";

export class SuperpowerBroker {
  private rpc: CodexRpcClient;
  private sessions: BridgeSessionManager;

  constructor(rpc: CodexRpcClient, sessions: BridgeSessionManager) {
    this.rpc = rpc;
    this.sessions = sessions;
  }

  async runExecutor(request: CodexExecuteRequest): Promise<Record<string, unknown>> {
    const conversationId = request.conversationId || `exec:${randomUUID()}`;
    const bindingResult = await this.sessions.getOrCreateThread(
      conversationId,
      request.model || "opus",
      request.cwd || process.cwd()
    );
    const prompt = buildExecutorPrompt(request);
    const result = await this.collectLaneResult({
      binding: bindingResult.binding,
      conversationKey: conversationId,
      publicModel: request.model || "opus",
      cwd: request.cwd || process.cwd(),
      prompt,
      lane: "executor"
    });
    return {
      type: "codex_executor_result",
      conversationId,
      lane: "executor",
      threadId: result.threadId,
      model: request.model || "opus",
      output: result.output,
      usage: result.usage
    };
  }

  async runReviewer(request: CodexReviewRequest): Promise<Record<string, unknown>> {
    const reviewConversationId = `review:${randomUUID()}`;
    const bindingResult = await this.sessions.createFreshBinding(
      reviewConversationId,
      request.model || "opus",
      request.cwd || process.cwd()
    );
    const prompt = buildReviewerPrompt(request);
    const result = await this.collectLaneResult({
      binding: bindingResult.binding,
      conversationKey: reviewConversationId,
      publicModel: request.model || "opus",
      cwd: request.cwd || process.cwd(),
      prompt,
      lane: "reviewer"
    });
    return {
      type: "codex_reviewer_result",
      conversationId: reviewConversationId,
      lane: "reviewer",
      threadId: result.threadId,
      model: request.model || "opus",
      output: result.output,
      usage: result.usage
    };
  }

  private async collectLaneResult(options: { binding: any; conversationKey: string; publicModel: string; cwd: string; prompt: string; lane: "executor" | "reviewer" }): Promise<{ output: string; usage: { input_tokens: number; output_tokens: number }; threadId: string }> {
    let output = "";
    let usage = { input_tokens: 0, output_tokens: 0 };

    await new Promise<void>(async (resolve, reject) => {
      const handler = this.rpc.registerTurnHandler({
        threadId: options.binding.codexThreadId,
        createdAt: Date.now(),
        onAgentDelta(delta) {
          output += delta;
        },
        onTurnCompleted(turn) {
          usage = extractUsage(turn);
          resolve();
        },
        onError(error) {
          reject(error);
        }
      });

      try {
        await startTurnWithRecovery({
          rpc: this.rpc,
          sessions: this.sessions,
          handler,
          conversationKey: options.conversationKey,
          publicModel: options.publicModel,
          cwd: options.cwd,
          binding: options.binding,
          initialInputText: options.prompt,
          recoveryInputText: options.prompt
        });
      } catch (error) {
        this.rpc.cancelTurnHandler(handler);
        reject(error);
      }
    });

    return {
      output,
      usage,
      threadId: options.binding.codexThreadId
    };
  }
}
