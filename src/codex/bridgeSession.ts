import { resolveModel } from "../core/modelRegistry.js";
import { CodexRpcClient } from "./rpcClient.js";
import { ConversationBinding, JsonSessionStore } from "./sessionStore.js";

export type ThreadBindingResult = {
  binding: ConversationBinding;
  createdFresh: boolean;
};

export class BridgeSessionManager {
  private store: JsonSessionStore;
  private rpc: CodexRpcClient;

  constructor(store: JsonSessionStore, rpc: CodexRpcClient) {
    this.store = store;
    this.rpc = rpc;
  }

  async getOrCreateThread(
    conversationKey: string,
    publicModel: string,
    cwd: string,
    options?: { forceReset?: boolean }
  ): Promise<ThreadBindingResult> {
    const resolved = resolveModel(publicModel);
    const existing = await this.store.get(conversationKey);

    if (existing && !options?.forceReset) {
      const updated: ConversationBinding = {
        ...existing,
        publicModel,
        backendModel: resolved.backendModel,
        updatedAt: Date.now()
      };
      await this.store.put(updated);
      return { binding: updated, createdFresh: false };
    }

    return this.createFreshBinding(conversationKey, publicModel, cwd, existing?.codexThreadId);
  }

  async createFreshBinding(
    conversationKey: string,
    publicModel: string,
    cwd: string,
    previousThreadId?: string
  ): Promise<ThreadBindingResult> {
    const resolved = resolveModel(publicModel);
    const result = await this.rpc.threadStart(cwd);

    const binding: ConversationBinding = {
      conversationKey,
      codexThreadId: result.thread.id,
      publicModel,
      backendModel: resolved.backendModel,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...(previousThreadId ? { recoveredFromThreadId: previousThreadId } : {})
    };

    await this.store.put(binding);
    return { binding, createdFresh: true };
  }

  async recoverThread(
    conversationKey: string,
    publicModel: string,
    cwd: string,
    previousThreadId?: string
  ): Promise<ThreadBindingResult> {
    return this.createFreshBinding(conversationKey, publicModel, cwd, previousThreadId);
  }
}
