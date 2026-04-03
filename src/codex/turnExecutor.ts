import { BridgeSessionManager } from "./bridgeSession.js";
import { CodexRpcClient, TurnHandler } from "./rpcClient.js";
import { ConversationBinding } from "./sessionStore.js";
import { isStaleThreadError } from "./threadErrors.js";

type StartTurnWithRecoveryOptions = {
  rpc: CodexRpcClient;
  sessions: BridgeSessionManager;
  handler: TurnHandler;
  conversationKey: string;
  publicModel: string;
  cwd: string;
  binding: ConversationBinding;
  initialInputText: string;
  recoveryInputText: string;
};

export async function startTurnWithRecovery(options: StartTurnWithRecoveryOptions): Promise<{ turn: any; binding: ConversationBinding; recovered: boolean }> {
  const { rpc, sessions, handler, conversationKey, publicModel, cwd, binding, initialInputText, recoveryInputText } = options;

  try {
    const result = await rpc.turnStart(binding.codexThreadId, binding.backendModel, initialInputText);
    rpc.attachTurnHandler(handler, result.turn.id);
    return { turn: result.turn, binding, recovered: false };
  } catch (error) {
    if (!isStaleThreadError(error)) {
      throw error;
    }

    const recovered = await sessions.recoverThread(conversationKey, publicModel, cwd, binding.codexThreadId);
    rpc.reassignTurnHandler(handler, recovered.binding.codexThreadId);
    const retry = await rpc.turnStart(recovered.binding.codexThreadId, recovered.binding.backendModel, recoveryInputText);
    rpc.attachTurnHandler(handler, retry.turn.id);
    return { turn: retry.turn, binding: recovered.binding, recovered: true };
  }
}
