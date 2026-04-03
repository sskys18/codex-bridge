export function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export class AnthropicSseAdapter {
  private contentStarted = false;
  private contentStopped = false;
  private messageId: string;

  constructor(messageId?: string) {
    this.messageId = messageId || `msg_${Date.now()}`;
  }

  messageStart(model: string): string {
    return formatSse("message_start", {
      type: "message_start",
      message: {
        id: this.messageId,
        type: "message",
        role: "assistant",
        content: [],
        model,
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 0,
          output_tokens: 0
        }
      }
    });
  }

  ensureContentStart(): string | null {
    if (this.contentStarted) {
      return null;
    }

    this.contentStarted = true;
    return formatSse("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: {
        type: "text",
        text: ""
      }
    });
  }

  textDelta(text: string): string {
    return formatSse("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: {
        type: "text_delta",
        text
      }
    });
  }

  ensureContentStop(): string | null {
    if (!this.contentStarted || this.contentStopped) {
      return null;
    }

    this.contentStopped = true;
    return formatSse("content_block_stop", {
      type: "content_block_stop",
      index: 0
    });
  }

  messageStop(usage?: { input_tokens: number; output_tokens: number }): string {
    const chunks: string[] = [];
    const contentStop = this.ensureContentStop();
    if (contentStop) {
      chunks.push(contentStop);
    }

    chunks.push(formatSse("message_delta", {
      type: "message_delta",
      delta: {
        stop_reason: "end_turn",
        stop_sequence: null
      },
      usage: usage || {
        input_tokens: 0,
        output_tokens: 0
      }
    }));

    chunks.push(formatSse("message_stop", { type: "message_stop" }));
    return chunks.join("");
  }
}
