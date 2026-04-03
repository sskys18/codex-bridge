export type JsonRecord = Record<string, unknown>;

export type AnthropicTextBlock = {
  type: "text";
  text: string;
};

export type AnthropicContentBlock = AnthropicTextBlock | {
  type: string;
  [key: string]: unknown;
};

export type AnthropicMessageInput = {
  role: "user" | "assistant";
  content: string | AnthropicContentBlock[];
};

export type AnthropicMessagesRequest = {
  model: string;
  max_tokens?: number;
  system?: string | AnthropicContentBlock[];
  stream?: boolean;
  messages: AnthropicMessageInput[];
  metadata?: JsonRecord;
};

export type SuperpowerDecisionOption = "inline" | "subagent" | "codex_execute";

export type SuperpowerDecisionRequest = {
  task: string;
  allowInline?: boolean;
  allowSubagent?: boolean;
  allowCodexExecute?: boolean;
  preferred?: SuperpowerDecisionOption | null;
  scope?: string[];
  constraints?: string[];
  acceptanceCriteria?: string[];
};

export type CodexExecuteRequest = {
  conversationId?: string;
  model?: string;
  task: string;
  scope?: string[];
  constraints?: string[];
  acceptanceCriteria?: string[];
  cwd?: string;
};

export type CodexReviewRequest = {
  model?: string;
  task: string;
  diff: string;
  codeContext?: string[];
  reviewCriteria?: string[];
  cwd?: string;
  fixNarrative?: never;
};
