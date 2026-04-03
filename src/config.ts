export type BridgeConfig = {
  port: number;
  gatewayApiKey: string;
  codexBin: string;
  sessionsFile: string;
  defaultBackendModel: string;
};

function toPort(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(): BridgeConfig {
  const env = process.env ?? {};

  return {
    port: toPort(env.PORT, 8080),
    gatewayApiKey: env.GATEWAY_API_KEY || "",
    codexBin: env.CODEX_BIN || "codex",
    sessionsFile: env.BRIDGE_SESSIONS_FILE || ".codex-bridge/sessions.json",
    defaultBackendModel: env.BRIDGE_DEFAULT_MODEL || "gpt-5.4"
  };
}

export const config = loadConfig();
