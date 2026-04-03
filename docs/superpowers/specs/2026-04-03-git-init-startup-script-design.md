# Design: Git Init + Startup Script

## Purpose

Make codex-bridge a proper git repository with a startup script so that:
- The superpower workflow can finish branches (`superpowers:finishing-a-development-branch` requires git)
- `codex review` can run diff-based reviews (requires git history)
- The codex-gate skill can run `/codex:review` as the final quality gate
- The project has a clean, repeatable way to start the bridge server

## Scope

Two deliverables:

1. **Git initialization** — `.gitignore`, initial commit with all existing code
2. **`bin/start` script** — boots the bridge, tracks PID, prevents double-start

## Design

### 1. Git initialization

Replaces the existing `.gitignore`. The `.omx/` directory is deleted from this project — it was OMX workflow state, not source code.

**`.gitignore`:**
```
node_modules/
dist/
.codex-bridge/
.codex/
.omx/
*.log
```

What gets committed:
- All `src/` TypeScript source files
- All `test/` test files
- `types/` type declarations
- `package.json`, `tsconfig.json`
- `.gitignore`
- `README.md`, `AGENTS.md`
- `docs/` directory
- `bin/` directory

What stays untracked:
- `dist/` — compiled output, rebuilt from source
- `node_modules/` — not present (bun, no install needed)
- `.codex-bridge/` — entire runtime directory (sessions, PID file, any future runtime artifacts)
- `.codex/` — Codex CLI local state
- `.omx/` — OMX workflow state (deleted from project)

### 2. `bin/start`

A POSIX shell script (`set -eu`). Dependencies: `bun`, `curl` (for health poll).

**Behavior:**

1. Check if `.codex-bridge/bridge.pid` exists AND the PID is alive via `kill -0 $pid 2>/dev/null`
   - If yes: print "Bridge already running on PID {pid}" and exit 0
   - If PID file exists but process is dead: remove stale PID file, continue
2. Create `.codex-bridge/` directory if missing
3. Read `$PORT` (default 8080) for the listen port
4. Run `bun run src/app.ts` as a background process, redirect stderr to `.codex-bridge/bridge.log`
5. Write PID to `.codex-bridge/bridge.pid`
6. Poll up to 3 seconds: on each iteration, check PID is still alive (`kill -0`), then `curl` the health endpoint
   - If PID dies during polling: print error (likely Codex auth or app-server issue), clean up PID file, exit 1
   - If health responds: print URL and PID, exit 0
7. If 3 seconds elapse with no response: print timeout error, clean up PID file, kill the process, exit 1

**Usage:**
```bash
./bin/start                              # boot the bridge
curl http://127.0.0.1:8080/health/live   # verify
kill $(cat .codex-bridge/bridge.pid)     # stop manually
```

**No stop script.** `kill` is sufficient for a local dev tool. No health checks beyond the startup wait. No watch mode, no auto-restart.

### 3. README updates

Update the Quick Start section in `README.md` to reference `bin/start`:

```bash
# start the bridge
./bin/start

# verify
curl http://127.0.0.1:8080/health/live

# stop
kill $(cat .codex-bridge/bridge.pid)
```

Document that `codex review`, `codex-gate`, and the superpower finish-branch flow all require the project to be a git repo (which it now is after this change).

## Non-goals

- No `bin/stop` script
- No `bin/dev` watch mode
- No pre-commit hooks
- No CI/CD configuration
- No npm/bun dependency installation step (project is dependency-free, uses bun built-ins)

## Acceptance criteria

1. `git log` shows an initial commit with all source files
2. `.gitignore` excludes runtime artifacts but includes specs/plans
3. `./bin/start` boots the bridge in the background and prints the URL
4. Running `./bin/start` again says "already running" instead of double-starting
5. `kill $(cat .codex-bridge/bridge.pid)` cleanly stops the bridge
6. `codex review --uncommitted` works after making a change (git repo exists)
7. README Quick Start references `bin/start`
