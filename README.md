# Claude Code ↔ Codex Bridge

A local bridge that lets Claude Code use Codex as a native execution backend. Claude stays the planner, Codex does the work.

## Start here

Choose the surface that matches what you are trying to do:

- **Use Codex through a Claude Code-compatible conversation API:** start the bridge and send Anthropic Messages requests to `POST /v1/messages`.
- **Ask for an explicit Codex task or review:** call `POST /v1/codex/execute` or `POST /v1/codex/review`. These are bridge-specific routes, not Anthropic Messages endpoints.
- **Check startup problems:** query `/health/live`, then `/health/auth` and `/health/ready`. The latter checks Codex authentication and app-server readiness.
- **Keep a conversation going:** send the same `x-bridge-conversation-id` on later requests. Send `x-bridge-reset: true` to start it on a fresh Codex thread.

The gateway supports text content only. It does not translate tools, images, or other multimodal content.

## What this is

One system with two layers:

```
Claude Code (you)
    |
    |  Anthropic-compatible HTTP
    v
+-------------------------------------------+
|           codex-bridge (local)            |
|                                           |
|  Gateway Layer                            |
|    POST /v1/messages                      |
|    (Anthropic request/response format)    |
|                                           |
|  Superpower Broker Layer                  |
|    POST /v1/superpower/decision           |
|    POST /v1/codex/execute                 |
|    POST /v1/codex/review                  |
|                                           |
+-------------------------------------------+
    |
    |  JSON-RPC over stdio
    v
  codex app-server
```

**Gateway layer** — translates Anthropic API format to Codex App Server JSON-RPC. Claude Code thinks it's talking to Anthropic, but Codex is executing.

**Superpower broker layer** — gives Claude explicit control. At decision points, Claude chooses: handle it inline, delegate to a subagent, or send to Codex. Plus an independent Codex reviewer lane that never sees the executor's reasoning.

Both layers share the same transport: one `codex app-server` subprocess, one RPC client, one session store.

## Architecture

### Module map

```
src/
  app.ts              Server entrypoint — boots RPC client, wires all layers
  config.ts           Environment-based configuration
  errors.ts           Anthropic-compatible error formatting
  types.ts            Shared type definitions

  codex/              Transport layer — talks to Codex App Server
    rpcClient.ts      JSON-RPC client over stdio + NotificationRouter
    authAdapter.ts    Auth readiness detection via getAuthStatus + account/read
    bridgeSession.ts  Conversation-to-thread binding manager
    sessionStore.ts   JSON file-backed persistent binding store
    turnExecutor.ts   Turn start with stale-thread recovery
    threadErrors.ts   Stale thread error detection
    rpcErrors.ts      RPC error normalization to bridge error classes
    decoders.ts       Safe JSON field extraction helpers
    usage.ts          Token usage extraction from turn results

  core/               Shared logic
    modelRegistry.ts  Public model name -> Codex backend model mapping

  gateway/            Anthropic-compatible HTTP surface
    messagesRoute.ts  POST /v1/messages — streaming + non-streaming
    sseAdapter.ts     Anthropic SSE event formatting
    authMiddleware.ts Gateway client-header handling; see Local security boundary
    healthRoutes.ts   Health/readiness/internal diagnostics routes
    httpUtils.ts      JSON body parsing + response helpers
    superpowerRoutes.ts  Broker route handlers

  superpower/         Claude-native orchestration
    broker.ts         Executor + reviewer lane execution
    contracts.ts      Decision point model, request validation, prompt builders
```

### How modules connect

```
app.ts
  |
  +-- CodexRpcClient (spawns codex app-server, handles JSON-RPC)
  |     |
  |     +-- NotificationRouter (routes turn/started, item/*, turn/completed)
  |
  +-- CodexAuthAdapter (wraps getAuthStatus + account/read)
  |     |
  |     +-- CodexRpcClient
  |
  +-- JsonSessionStore (reads/writes .codex-bridge/sessions.json)
  |
  +-- BridgeSessionManager (binds conversations to Codex threads)
  |     |
  |     +-- JsonSessionStore
  |     +-- CodexRpcClient.threadStart()
  |     +-- modelRegistry.resolveModel()
  |
  +-- SuperpowerBroker (runs executor/reviewer lanes)
  |     |
  |     +-- CodexRpcClient.registerTurnHandler()
  |     +-- BridgeSessionManager
  |     +-- turnExecutor.startTurnWithRecovery()
  |     +-- contracts.buildExecutorPrompt() / buildReviewerPrompt()
  |
  +-- HTTP Server
        |
        +-- healthRoutes (GET /health/live, /health/auth, /health/ready, /internal/*)
        +-- superpowerRoutes (POST /v1/superpower/decision, /v1/codex/execute, /v1/codex/review)
        +-- messagesRoute (POST /v1/messages)
```

### Data flow: request lifecycle

#### Gateway path (POST /v1/messages)

```
1. Client sends Anthropic-format request
   { model: "opus", messages: [...], stream: true/false }

2. If `GATEWAY_API_KEY` is configured, the client must send its exact value in the `x-api-key` header. Without a configured key, local gateway requests do not require this header.

3. CodexAuthAdapter.ensureReady() checks Codex login state
   - calls getAuthStatus via RPC
   - checks auth.json file presence
   - calls account/read for enrichment
   - throws 503 if not authenticated

4. validateMessagesRequest() validates body structure
   - enforces text-only content blocks
   - rejects non-user/assistant roles

5. BridgeSessionManager.getOrCreateThread()
   - looks up existing binding by x-bridge-conversation-id
   - or creates new Codex thread via thread/start RPC
   - handles x-bridge-reset: true (force new thread)
   - persists binding to sessions.json

6. buildTurnInputText() normalizes messages
   - "full" mode: system + all messages as transcript
   - "incremental" mode: last user message only (for continued threads)

7. CodexRpcClient.registerTurnHandler() sets up notification routing
   - binds to threadId, waits for turn/started to get turnId
   - routes item/agentMessage/delta, item/completed, turn/completed
   - 120s timeout auto-cancel

8. startTurnWithRecovery() sends turn/start RPC
   - on success: attaches turnId to handler
   - on stale thread: creates fresh thread, reassigns handler, retries once

9a. STREAMING: SSE events write directly to response
    message_start -> content_block_start -> content_block_delta* ->
    content_block_stop -> message_delta -> message_stop

9b. NON-STREAMING: accumulates deltas, returns complete message object

10. Client disconnect triggers turn/interrupt cleanup
```

#### Superpower path (POST /v1/codex/execute)

```
1. Client sends executor request
   { task: "...", scope: [...], constraints: [...], acceptanceCriteria: [...] }

2. Auth check (same as gateway)

3. contracts.validateExecuteRequest() validates fields

4. SuperpowerBroker.runExecutor()
   - creates/reuses conversation binding
   - builds executor prompt from structured request
   - runs collectLaneResult() (same turn handler pattern as gateway)
   - returns { type: "codex_executor_result", output, usage }
```

#### Superpower path (POST /v1/codex/review)

```
1. Client sends reviewer request
   { task: "...", diff: "...", codeContext: [...], reviewCriteria: [...] }
   - fixNarrative field is REJECTED (enforced at type + validation level)

2. Auth check

3. contracts.validateReviewRequest()

4. SuperpowerBroker.runReviewer()
   - ALWAYS creates fresh thread (reviewer independence)
   - builds reviewer prompt (task + diff + code only, no fix narrative)
   - runs in separate context from any executor lane
   - returns { type: "codex_reviewer_result", output, usage }
```

#### Decision point (POST /v1/superpower/decision)

```
1. Client sends decision request
   { task: "...", allowInline: true, allowSubagent: true, allowCodexExecute: true }

2. contracts.buildDecisionPoint() returns choice menu
   { type: "decision_point", choices: [...], recommended: "codex_execute" }

3. Claude presents choices to user, user picks, Claude routes accordingly
```

### Codex App Server communication

The bridge spawns `codex app-server --listen stdio://` as a child process. All communication is newline-delimited JSON over stdin/stdout.

**Request/response** (correlated by `id`):
```json
-> {"id":1,"method":"initialize","params":{...}}
<- {"id":1,"result":{...}}
```

**Notifications** (no `id`, routed by NotificationRouter):
```json
<- {"method":"turn/started","params":{"threadId":"...","turn":{"id":"..."}}}
<- {"method":"item/agentMessage/delta","params":{"turnId":"...","delta":"hello"}}
<- {"method":"item/completed","params":{"turnId":"...","item":{...}}}
<- {"method":"turn/completed","params":{"turnId":"...","turn":{...}}}
```

**RPC methods used**:
| Method | Purpose |
|---|---|
| `initialize` | Handshake on startup |
| `initialized` | Notification after handshake |
| `getAuthStatus` | Check if Codex is logged in |
| `account/read` | Get account details |
| `account/login/start` | Trigger login flow |
| `thread/start` | Create new conversation thread |
| `turn/start` | Send a message and start execution |
| `turn/interrupt` | Cancel an in-progress turn |

### NotificationRouter internals

The router handles concurrent turns safely:

```
registerPending(handler)     -- binds handler to threadId, waits for turnId
  |
  v
turn/started notification    -- attachTurnByThread() promotes pending -> active
  |
  v
item/agentMessage/delta      -- routed by turnId to handler.onAgentDelta
item/completed               -- routed by turnId to handler.onItemCompleted
  |
  v
turn/completed               -- handler.onTurnCompleted, then cleanup
```

Each handler has a 120s timeout. On Codex process exit or error, `failAll()` rejects every pending and active handler.

### Session continuity model

```
One Claude conversation  =  One Codex thread
One Claude request       =  One Codex turn

Binding stored in .codex-bridge/sessions.json:
{
  "bindings": [
    {
      "conversationKey": "demo-1",
      "codexThreadId": "thread_abc123",
      "publicModel": "opus",
      "backendModel": "gpt-5.4",
      "createdAt": 1712000000000,
      "updatedAt": 1712000001000
    }
  ]
}
```

- Same `x-bridge-conversation-id` header reuses the same Codex thread
- `x-bridge-reset: true` forces a new thread
- Stale thread errors trigger automatic recovery: new thread, reassign handler, retry once

### Model mapping

| Public name (Claude Code sends) | Backend model (Codex receives) |
|---|---|
| `opus` | `gpt-5.4` |
| `sonnet` | `gpt-5.4-mini` |
| `haiku` | `gpt-5.3-codex` |

Configurable via environment variables: `PUBLIC_MODEL_OPUS`, `PUBLIC_MODEL_SONNET`, `PUBLIC_MODEL_HAIKU`.

### Auth flow

The bridge does NOT implement login. Codex owns authentication entirely.

```
Bridge startup
  |
  +-- CodexRpcClient spawns codex app-server
  +-- initialize handshake
  |
  v
On each request:
  CodexAuthAdapter.ensureReady()
    |
    +-- getAuthStatus RPC -> parse auth method + token presence
    +-- detectAuthSource() -> check auth.json file candidates:
    |     $CODEX_HOME/auth.json
    |     $CWD/.codex/auth.json
    |     $HOME/.codex/auth.json
    +-- account/read RPC -> enrich with account type/email/plan
    |
    +-- State resolution:
         "ready"                  -> proceed
         "needs_login"            -> 503 with auth error
         "expired_or_unavailable" -> 503 with auth error
         "unknown"                -> 503 with auth error
```

The bridge also exposes `POST /internal/codex/login` to trigger login flows (chatgpt browser, device code, or API key) through the app server, with a fallback to spawning `codex login` CLI.

### Error handling

All errors are normalized to Anthropic API format:

```json
{
  "type": "error",
  "error": {
    "type": "authentication_error | invalid_request_error | api_error",
    "message": "..."
  }
}
```

RPC errors are classified by `rpcErrors.ts`:
| Pattern | Bridge error | HTTP status |
|---|---|---|
| overloaded / retry later | `codex_overloaded` | 503 |
| not authenticated | `codex_auth_required` | 503 |
| timeout | `upstream_timeout` | 504 |
| spawn / app-server exited | `codex_unavailable` | 503 |
| everything else | `codex_execution_failed` | 502 |

### Superpower contracts

**Executor prompt** is structured:
```
You are Codex executor lane inside a Claude-led superpower workflow.
Execute the requested task directly and return the result for Claude.

Task: <task>
Scope: <scope items>
Constraints: <constraint items>
Acceptance Criteria: <criteria items>
```

**Reviewer prompt** enforces independence:
```
You are Codex reviewer lane inside a Claude-led superpower workflow.
Review independently using only the task, diff, and code context below.
Do not assume any implementer fix narrative beyond the actual diff and code.

Task: <task>
Diff: <diff>
Code Context: <context items>
Review Criteria: <criteria items>
```

Key design: reviewer gets a **fresh thread** every time. Executor can reuse threads. Reviewer never receives `fixNarrative` — rejected at both TypeScript type level (`fixNarrative?: never`) and runtime validation.

## Configuration

All via environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | Bridge listen port |
| `GATEWAY_API_KEY` | unset | When set, require an exact match in `x-api-key`; when unset, gateway key validation is disabled for local use |
| `CODEX_BIN` | `codex` | Path to codex CLI binary |
| `BRIDGE_SESSIONS_FILE` | `.codex-bridge/sessions.json` | Session binding store path |
| `PUBLIC_MODEL_OPUS` | `gpt-5.4` | Backend model for "opus" |
| `PUBLIC_MODEL_SONNET` | `gpt-5.4-mini` | Backend model for "sonnet" |
| `PUBLIC_MODEL_HAIKU` | `gpt-5.3-codex` | Backend model for "haiku" |

## API reference

### Gateway

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/messages` | Anthropic-compatible messages endpoint |

Headers:
- `x-api-key`  -  required and validated when `GATEWAY_API_KEY` is set; optional otherwise
- `x-bridge-conversation-id` — reuse a Codex thread (optional)
- `x-bridge-reset: true` — force new thread (optional)

### Superpower broker

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/superpower/decision` | Get decision point choices |
| `POST` | `/v1/codex/execute` | Run Codex executor lane |
| `POST` | `/v1/codex/review` | Run Codex reviewer lane |

### Health and diagnostics

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health/live` | Liveness check |
| `GET` | `/health/auth` | Auth state details |
| `GET` | `/health/ready` | Readiness (auth + app-server) |
| `GET` | `/internal/sessions` | List all session bindings |
| `GET` | `/internal/codex/account` | Codex account info |
| `DELETE` | `/internal/sessions/:key` | Delete a session binding |
| `POST` | `/internal/codex/login` | Trigger Codex login flow |

## Local security boundary

The HTTP server binds to `127.0.0.1`. Keep it local. When `GATEWAY_API_KEY` is set, `/v1/*` gateway and superpower requests must provide its exact value in `x-api-key`; missing or incorrect keys receive HTTP 401. When it is unset, key validation is disabled for local use. `ANTHROPIC_API_KEY` in client examples is not server-side access control. The key does not protect `/health/*` or `/internal/*`; the internal routes include session management, Codex account details, and login controls. Do not expose this port through a public listener, reverse proxy, or port forward.

## Quick start

### Prerequisites

- [Bun](https://bun.sh) installed
- [Codex CLI](https://github.com/openai/codex) installed and logged in (`codex login`)
- Git (for `codex review` and superpower branch workflows)

### Run

```bash
export GATEWAY_API_KEY=local-dev-key
./bin/start
```

This boots the bridge in the background. It will print the URL and PID when ready.

```bash
# verify it's running
curl http://127.0.0.1:8080/health/live

# stop
kill $(cat .codex-bridge/bridge.pid)

# custom port
PORT=9090 ./bin/start
```

### Point Claude Code at it

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080
export ANTHROPIC_API_KEY=local-dev-key
export ANTHROPIC_MODEL=opus
```

### Verify

```bash
# liveness
curl http://127.0.0.1:8080/health/live

# auth state
curl http://127.0.0.1:8080/health/auth

# readiness
curl http://127.0.0.1:8080/health/ready

# send a message (non-streaming)
curl -H 'x-api-key: local-dev-key' \
     -H 'content-type: application/json' \
     -d '{"model":"opus","messages":[{"role":"user","content":"hello"}]}' \
     http://127.0.0.1:8080/v1/messages

# send a message (streaming)
curl -N -H 'x-api-key: local-dev-key' \
     -H 'content-type: application/json' \
     -d '{"model":"opus","stream":true,"messages":[{"role":"user","content":"hello"}]}' \
     http://127.0.0.1:8080/v1/messages

# conversation continuity
curl -H 'x-api-key: local-dev-key' \
     -H 'x-bridge-conversation-id: demo-1' \
     -H 'content-type: application/json' \
     -d '{"model":"opus","messages":[{"role":"user","content":"remember this"}]}' \
     http://127.0.0.1:8080/v1/messages

# force reset
curl -H 'x-api-key: local-dev-key' \
     -H 'x-bridge-conversation-id: demo-1' \
     -H 'x-bridge-reset: true' \
     -H 'content-type: application/json' \
     -d '{"model":"opus","messages":[{"role":"user","content":"fresh start"}]}' \
     http://127.0.0.1:8080/v1/messages

# superpower decision point
curl -H 'x-api-key: local-dev-key' \
     -H 'content-type: application/json' \
     -d '{"task":"fix the login bug","scope":["src/auth.ts"]}' \
     http://127.0.0.1:8080/v1/superpower/decision

# codex executor
curl -H 'x-api-key: local-dev-key' \
     -H 'content-type: application/json' \
     -d '{"task":"add input validation to parseConfig","scope":["src/config.ts"],"constraints":["no new dependencies"]}' \
     http://127.0.0.1:8080/v1/codex/execute

# codex reviewer (independent)
curl -H 'x-api-key: local-dev-key' \
     -H 'content-type: application/json' \
     -d '{"task":"validate config parsing changes","diff":"+ if (!value) throw ...","codeContext":["src/config.ts"]}' \
     http://127.0.0.1:8080/v1/codex/review
```

### Git requirement

This project is a git repo. The superpower workflow (`finishing-a-development-branch`),
`codex review`, and the `codex-gate` skill all require git history to function.

## Build and test

```bash
bun run build       # compile TypeScript
bun run typecheck   # type-check without emitting
bun run test        # build + run tests via node --test
```

## Tests

Unit tests cover the core modules:

| Test file | What it covers |
|---|---|
| `authAdapter.test.ts` | Auth status parsing, source detection, enrichment |
| `modelRegistry.test.ts` | Model name resolution |
| `notificationRouter.test.ts` | Turn handler binding, routing, cleanup |
| `requestNormalization.test.ts` | Anthropic request validation + text extraction |
| `rpcErrors.test.ts` | RPC error classification |
| `sessionStore.test.ts` | Session CRUD + serialization |
| `sseAdapter.test.ts` | SSE event formatting + ordering |
| `superpowerContracts.test.ts` | Decision point, executor/reviewer validation |
| `threadErrors.test.ts` | Stale thread detection |

## Design decisions

**Why a local bridge, not a cloud proxy?**
Codex auth is local (CLI login, auth.json). A cloud proxy would need to handle auth forwarding, token management, and multi-tenancy. The bridge stays intentionally simple.

**Why stdio JSON-RPC, not HTTP?**
Codex App Server's official deep integration surface is `--listen stdio://`. This gives direct subprocess control, no port conflicts, and the cleanest auth boundary.

**Why separate executor and reviewer threads?**
Reviewer independence. If the reviewer shares context with the executor, it's biased by the executor's reasoning. Fresh thread + no fix narrative = honest review.

**Why text-only in v1?**
Scope control. Tools, images, and multimodal require substantial translation work. Text-only covers the primary use case (Claude Code conversations) and keeps the bridge small enough to verify.

## Specs and plans

Full design specs and implementation plans live in `.omx/`:

```
.omx/
  specs/
    deep-interview-anthropic-codex-gateway.md    # Gateway design interview
    deep-interview-native-claude-spawn-codex.md  # Superpower design interview
  plans/
    prd-anthropic-codex-gateway.md               # Gateway PRD + implementation steps
    prd-native-claude-spawn-codex.md             # Superpower PRD + implementation steps
    test-spec-anthropic-codex-gateway.md         # Gateway test specification
    test-spec-native-claude-spawn-codex.md       # Superpower test specification
  context/
    anthropic-codex-gateway-*.md                 # Gateway context snapshot
    native-claude-spawn-codex-*.md               # Superpower context snapshot
```

## License

[MIT](./LICENSE)
