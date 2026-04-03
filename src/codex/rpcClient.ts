import { spawn } from "node:child_process";
import readline from "node:readline";

type JsonRpcRequest = {
  id?: number;
  method: string;
  params?: unknown;
};

type JsonRpcMessage = {
  id?: number;
  result?: unknown;
  error?: unknown;
  method?: string;
  params?: any;
};

export type TurnHandler = {
  threadId: string;
  turnId?: string;
  createdAt: number;
  timeout?: NodeJS.Timeout;
  onAgentDelta?: (delta: string) => void;
  onItemCompleted?: (item: unknown) => void;
  onTurnCompleted?: (turn: unknown) => void;
  onError?: (error: unknown) => void;
};

export class NotificationRouter {
  private byTurnId = new Map<string, TurnHandler>();
  private pendingByThreadId = new Map<string, TurnHandler[]>();

  registerPending(handler: TurnHandler): TurnHandler {
    const list = this.pendingByThreadId.get(handler.threadId) || [];
    list.push(handler);
    this.pendingByThreadId.set(handler.threadId, list);
    return handler;
  }

  reassignThread(handler: TurnHandler, newThreadId: string): void {
    this.removePending(handler.threadId, handler);
    handler.threadId = newThreadId;
    const list = this.pendingByThreadId.get(newThreadId) || [];
    list.push(handler);
    this.pendingByThreadId.set(newThreadId, list);
  }

  attachTurn(handler: TurnHandler, turnId: string): void {
    this.removePending(handler.threadId, handler);
    handler.turnId = turnId;
    this.byTurnId.set(turnId, handler);
  }

  attachTurnByThread(threadId: string, turnId: string): void {
    const list = this.pendingByThreadId.get(threadId) || [];
    const handler = list.find((entry) => !entry.turnId);
    if (!handler) {
      return;
    }
    this.attachTurn(handler, turnId);
  }

  cancel(handler: TurnHandler, error?: unknown): void {
    if (handler.timeout) {
      clearTimeout(handler.timeout);
    }

    if (handler.turnId) {
      this.byTurnId.delete(handler.turnId);
    }

    this.removePending(handler.threadId, handler);

    if (typeof error !== "undefined") {
      handler.onError?.(error);
    }
  }

  failThread(threadId: string, error: unknown): void {
    const pending = this.pendingByThreadId.get(threadId) || [];
    for (const handler of pending) {
      this.cancel(handler, error);
    }

    for (const [turnId, handler] of this.byTurnId.entries()) {
      if (handler.threadId === threadId) {
        this.byTurnId.delete(turnId);
        if (handler.timeout) {
          clearTimeout(handler.timeout);
        }
        handler.onError?.(error);
      }
    }
  }

  failAll(error: unknown): void {
    for (const handler of this.pendingByThreadId.values()) {
      for (const entry of handler) {
        this.cancel(entry, error);
      }
    }

    for (const turnId of [...this.byTurnId.keys()]) {
      const handler = this.byTurnId.get(turnId);
      if (handler) {
        this.cancel(handler, error);
      }
    }
  }

  dispatch(message: JsonRpcMessage): void {
    const method = message.method;
    const params = message.params || {};

    if (!method) {
      return;
    }

    if (method === "turn/started" && params.threadId && params.turn?.id) {
      this.attachTurnByThread(params.threadId, params.turn.id);
      return;
    }

    if (method === "error") {
      if (params.turnId && this.byTurnId.has(params.turnId)) {
        const handler = this.byTurnId.get(params.turnId);
        if (handler) {
          this.cancel(handler, params);
        }
      } else if (params.threadId) {
        this.failThread(params.threadId, params);
      }
      return;
    }

    const turnId = params.turnId || params.turn?.id;
    if (!turnId) {
      return;
    }

    const handler = this.byTurnId.get(turnId);
    if (!handler) {
      return;
    }

    if (method === "item/agentMessage/delta") {
      handler.onAgentDelta?.(params.delta || "");
      return;
    }

    if (method === "item/completed") {
      handler.onItemCompleted?.(params.item);
      return;
    }

    if (method === "turn/completed") {
      handler.onTurnCompleted?.(params.turn);
      this.cancel(handler);
    }
  }

  private removePending(threadId: string, handler: TurnHandler): void {
    const list = this.pendingByThreadId.get(threadId);
    if (!list) {
      return;
    }

    const next = list.filter((entry) => entry !== handler);
    if (next.length > 0) {
      this.pendingByThreadId.set(threadId, next);
    } else {
      this.pendingByThreadId.delete(threadId);
    }
  }
}

export class CodexRpcClient {
  private child: any;
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (reason?: unknown) => void }>();
  readonly router = new NotificationRouter();

  constructor(codexBin = "codex") {
    this.child = spawn(codexBin, ["app-server", "--listen", "stdio://"], {
      stdio: ["pipe", "pipe", "inherit"]
    });

    const reader = readline.createInterface({ input: this.child.stdout });
    reader.on("line", (line: string) => {
      if (!line) {
        return;
      }

      const message = JSON.parse(line) as JsonRpcMessage;

      if (typeof message.id === "number" && this.pending.has(message.id)) {
        const resolver = this.pending.get(message.id)!;
        this.pending.delete(message.id);
        if (typeof message.error !== "undefined") {
          resolver.reject(message.error);
        } else {
          resolver.resolve(message.result);
        }
        return;
      }

      this.router.dispatch(message);
    });

    this.child.on("error", (error: unknown) => {
      for (const pending of this.pending.values()) {
        pending.reject(error);
      }
      this.pending.clear();
      this.router.failAll(error);
    });

    this.child.on("exit", (code: number, signal: string) => {
      const error = new Error(`Codex app-server exited: code=${code} signal=${signal}`);
      for (const pending of this.pending.values()) {
        pending.reject(error);
      }
      this.pending.clear();
      this.router.failAll(error);
    });
  }

  async initialize(): Promise<unknown> {
    const result = await this.request("initialize", {
      clientInfo: {
        name: "claude_codex_bridge",
        title: "Claude Codex Bridge",
        version: "0.1.0"
      },
      capabilities: {
        experimentalApi: false
      }
    });

    this.notify("initialized", {});
    return result;
  }

  request(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++;
    const payload: JsonRpcRequest = { id, method, params };

    this.child.stdin.write(JSON.stringify(payload) + "\n");

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  notify(method: string, params?: unknown): void {
    const payload: JsonRpcRequest = { method, params };
    this.child.stdin.write(JSON.stringify(payload) + "\n");
  }

  registerTurnHandler(handler: Omit<TurnHandler, "timeout">): TurnHandler {
    const entry: TurnHandler = { ...handler };
    entry.timeout = setTimeout(() => {
      this.router.cancel(entry, new Error("Turn timeout"));
    }, 120_000);
    return this.router.registerPending(entry);
  }

  reassignTurnHandler(handler: TurnHandler, newThreadId: string): void {
    this.router.reassignThread(handler, newThreadId);
  }

  attachTurnHandler(handler: TurnHandler, turnId: string): void {
    this.router.attachTurn(handler, turnId);
  }

  cancelTurnHandler(handler: TurnHandler, error?: unknown): void {
    this.router.cancel(handler, error);
  }

  async threadStart(cwd: string): Promise<any> {
    return this.request("thread/start", {
      cwd,
      ephemeral: false,
      experimentalRawEvents: false
    });
  }

  async turnStart(threadId: string, model: string, text: string): Promise<any> {
    return this.request("turn/start", {
      threadId,
      model,
      input: [
        {
          type: "text",
          text,
          text_elements: []
        }
      ]
    });
  }

  async turnInterrupt(threadId: string, turnId: string): Promise<any> {
    return this.request("turn/interrupt", { threadId, turnId });
  }

  async getAuthStatus(): Promise<any> {
    return this.request("getAuthStatus", {});
  }

  async accountRead(): Promise<any> {
    return this.request("account/read", {});
  }

  async loginAccount(params: { type: "apiKey"; apiKey: string } | { type: "chatgpt" } | { type: "chatgptDeviceCode" }): Promise<any> {
    return this.request("account/login/start", params);
  }
}
