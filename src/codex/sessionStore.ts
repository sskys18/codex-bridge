import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export type ConversationBinding = {
  conversationKey: string;
  codexThreadId: string;
  publicModel: string;
  backendModel: string;
  createdAt: number;
  updatedAt: number;
  recoveredFromThreadId?: string;
};

type SessionFileShape = {
  bindings: ConversationBinding[];
};

export class JsonSessionStore {
  private writeQueue: Promise<unknown> = Promise.resolve();
  private filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private async ensureFile(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });

    try {
      await readFile(this.filePath, "utf8");
    } catch {
      const initial: SessionFileShape = { bindings: [] };
      await writeFile(this.filePath, JSON.stringify(initial, null, 2), "utf8");
    }
  }

  private async readAllUnsafe(): Promise<SessionFileShape> {
    await this.ensureFile();

    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(String(raw));
      if (parsed && Array.isArray(parsed.bindings)) {
        return { bindings: parsed.bindings };
      }
    } catch {
      // Fall through to reset malformed state.
    }

    return { bindings: [] };
  }

  private async writeAllUnsafe(data: SessionFileShape): Promise<void> {
    await this.ensureFile();
    await writeFile(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  private async serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(operation, operation);
    this.writeQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  async get(conversationKey: string): Promise<ConversationBinding | null> {
    const data = await this.readAllUnsafe();
    return data.bindings.find((binding) => binding.conversationKey === conversationKey) || null;
  }

  async put(binding: ConversationBinding): Promise<void> {
    await this.serialize(async () => {
      const data = await this.readAllUnsafe();
      const index = data.bindings.findIndex((entry) => entry.conversationKey === binding.conversationKey);
      if (index >= 0) {
        data.bindings[index] = binding;
      } else {
        data.bindings.push(binding);
      }
      await this.writeAllUnsafe(data);
    });
  }

  async delete(conversationKey: string): Promise<void> {
    await this.serialize(async () => {
      const data = await this.readAllUnsafe();
      data.bindings = data.bindings.filter((entry) => entry.conversationKey !== conversationKey);
      await this.writeAllUnsafe(data);
    });
  }

  async list(): Promise<ConversationBinding[]> {
    const data = await this.readAllUnsafe();
    return data.bindings;
  }

  async pruneOlderThan(maxAgeMs: number): Promise<void> {
    await this.serialize(async () => {
      const cutoff = Date.now() - maxAgeMs;
      const data = await this.readAllUnsafe();
      data.bindings = data.bindings.filter((entry) => entry.updatedAt >= cutoff);
      await this.writeAllUnsafe(data);
    });
  }
}
