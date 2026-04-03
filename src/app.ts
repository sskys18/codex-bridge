import { createServer } from "node:http";
import { BridgeSessionManager } from "./codex/bridgeSession.js";
import { CodexAuthAdapter } from "./codex/authAdapter.js";
import { CodexRpcClient } from "./codex/rpcClient.js";
import { JsonSessionStore } from "./codex/sessionStore.js";
import { config } from "./config.js";
import { anthropicErrorResponse } from "./errors.js";
import { handleHealthAndInternalRequest } from "./gateway/healthRoutes.js";
import { sendJson } from "./gateway/httpUtils.js";
import { handleMessagesRequest } from "./gateway/messagesRoute.js";
import { handleSuperpowerRequest } from "./gateway/superpowerRoutes.js";
import { SuperpowerBroker } from "./superpower/broker.js";

async function main(): Promise<void> {
  const rpc = new CodexRpcClient(config.codexBin);
  await rpc.initialize();

  const auth = new CodexAuthAdapter(rpc);
  const sessionStore = new JsonSessionStore(config.sessionsFile);
  const sessions = new BridgeSessionManager(sessionStore, rpc);
  const broker = new SuperpowerBroker(rpc, sessions);

  const server = createServer(async (request: any, response: any) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || `127.0.0.1:${config.port}`}`);

    try {
      const handledHealth = await handleHealthAndInternalRequest(request, response, url.pathname, {
        auth,
        sessions: sessionStore,
        codexBin: config.codexBin
      });
      if (handledHealth) {
        return;
      }

      const handledSuperpower = await handleSuperpowerRequest(request, response, url.pathname, {
        gatewayApiKey: config.gatewayApiKey,
        auth,
        broker
      });
      if (handledSuperpower) {
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/messages") {
        await handleMessagesRequest(request, response, {
          config,
          auth,
          rpc,
          sessions
        });
        return;
      }

      sendJson(response, 404, {
        type: "error",
        error: {
          type: "not_found_error",
          message: "Route not found."
        }
      });
    } catch (error) {
      const failure = anthropicErrorResponse(error);
      if (!response.headersSent) {
        sendJson(response, failure.status, failure.body as Record<string, unknown>);
      } else if (!response.writableEnded) {
        response.end();
      }
    }
  });

  server.listen(config.port, "127.0.0.1", () => {
    console.log(`claude-codex-bridge listening on http://127.0.0.1:${config.port}`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
