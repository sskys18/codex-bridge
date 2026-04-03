# Git Init + Startup Script Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make codex-bridge a proper git repo with a `bin/start` script so the full superpower workflow (including codex-gate and finishing-a-development-branch) can run.

**Architecture:** Replace the blanket `.gitignore`, `git init`, commit all source/spec files, and add a POSIX shell startup script that backgrounds the bridge server with PID tracking.

**Tech Stack:** Git, POSIX shell (sh), Bun, curl

---

### Task 1: Replace `.gitignore`

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: Replace `.gitignore` contents**

The current `.gitignore` contains only `.omx/` which blanket-ignores all architecture docs. Replace it with a granular version that ignores only runtime artifacts:

```
node_modules/
dist/
.codex-bridge/
.codex/
.omx/
*.log
```

- [ ] **Step 2: Verify the ignore rules are correct**

Run: `git init && git add -n .`
Expected: Should list `src/`, `test/`, `types/`, `package.json`, `tsconfig.json`, `README.md`, `AGENTS.md`, `docs/`, `.gitignore`. Should NOT list `dist/`, `.codex-bridge/`, `.codex/`, `.omx/`.

Note: `git init` is done here because we need it to test the ignore rules. The actual initial commit happens in Task 2.

---

### Task 2: Initial commit

**Files:**
- All tracked files (first commit)

- [ ] **Step 1: Stage all files**

```bash
git add .
```

- [ ] **Step 2: Verify staged files look correct**

Run: `git status`
Expected: All source files, test files, types, config, docs, and `.omx/specs/`, `.omx/plans/`, `.omx/context/` are staged. Nothing from `.codex-bridge/`, `.codex/`, `dist/`, `.omx/state/`, `.omx/logs/`, `.omx/backups/` is staged.

- [ ] **Step 3: Create initial commit**

```bash
git commit -m "Initial commit: codex-bridge scaffold

TypeScript bridge for Claude Code to use Codex as native execution backend.
Includes gateway layer, superpower broker, RPC client, auth adapter,
session management, and architecture specs.

Tested: typecheck clean, 18/18 unit tests pass
Not-tested: end-to-end with live Codex (tested manually, not automated)"
```

- [ ] **Step 4: Verify commit**

Run: `git log --oneline -1`
Expected: Shows the initial commit hash and message.

---

### Task 3: Write `bin/start` script

**Files:**
- Create: `bin/start`

- [ ] **Step 1: Create the `bin/` directory**

```bash
mkdir -p bin
```

- [ ] **Step 2: Write `bin/start`**

```sh
#!/bin/sh
set -eu

BRIDGE_DIR=".codex-bridge"
PID_FILE="$BRIDGE_DIR/bridge.pid"
LOG_FILE="$BRIDGE_DIR/bridge.log"
PORT="${PORT:-8080}"

# Check for existing running instance
if [ -f "$PID_FILE" ]; then
  pid=$(cat "$PID_FILE")
  if kill -0 "$pid" 2>/dev/null; then
    echo "Bridge already running on PID $pid"
    exit 0
  fi
  # Stale PID file — clean up
  rm -f "$PID_FILE"
fi

# Ensure runtime directory exists
mkdir -p "$BRIDGE_DIR"

# Start the bridge in background
PORT="$PORT" bun run src/app.ts >"$LOG_FILE" 2>&1 &
bridge_pid=$!
echo "$bridge_pid" > "$PID_FILE"

# Poll for startup (up to 3 seconds)
attempts=0
while [ "$attempts" -lt 6 ]; do
  # Check if process is still alive
  if ! kill -0 "$bridge_pid" 2>/dev/null; then
    echo "Bridge process died during startup. Check $LOG_FILE"
    rm -f "$PID_FILE"
    exit 1
  fi

  # Check if health endpoint responds
  if curl -sf -o /dev/null "http://127.0.0.1:$PORT/health/live" 2>/dev/null; then
    echo "claude-codex-bridge running on http://127.0.0.1:$PORT (PID $bridge_pid)"
    exit 0
  fi

  sleep 0.5
  attempts=$((attempts + 1))
done

# Timeout — clean up
echo "Bridge failed to start within 3 seconds. Check $LOG_FILE"
kill "$bridge_pid" 2>/dev/null || true
rm -f "$PID_FILE"
exit 1
```

- [ ] **Step 3: Make it executable**

```bash
chmod +x bin/start
```

- [ ] **Step 4: Test the script boots the bridge**

Run: `./bin/start`
Expected: Prints `claude-codex-bridge running on http://127.0.0.1:8080 (PID XXXXX)`

- [ ] **Step 5: Test double-start prevention**

Run: `./bin/start`
Expected: Prints `Bridge already running on PID XXXXX`

- [ ] **Step 6: Test manual stop**

Run: `kill $(cat .codex-bridge/bridge.pid) && echo "stopped"`
Expected: Prints `stopped`

- [ ] **Step 7: Test restart after stop**

Run: `./bin/start`
Expected: Starts fresh, prints URL and new PID.

- [ ] **Step 8: Commit**

```bash
git add bin/start
git commit -m "Add bin/start script for bridge lifecycle

POSIX shell script that backgrounds the bridge server with PID tracking.
Prevents double-start, detects stale PID files, polls health endpoint
on startup, and logs stderr to .codex-bridge/bridge.log.

Tested: start, double-start, stop, restart (manual)
Not-tested: PORT override, Codex auth failure path"
```

---

### Task 4: Update README quick start

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update the Quick Start section**

Replace the current quick start `### Run` section with:

```markdown
### Run

```bash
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
```

Also update the `### Prerequisites` section to add:
- Git (for `codex review` and superpower branch workflows)

And add a note at the end of the Quick Start section:

```markdown
### Git requirement

This project is a git repo. The superpower workflow (`finishing-a-development-branch`),
`codex review`, and the `codex-gate` skill all require git history to function.
```

- [ ] **Step 2: Verify README reads correctly**

Read through the updated README to make sure the quick start flow is coherent.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "Update README quick start to use bin/start

Documents the startup script, manual stop, custom port, and git requirement
for codex review and superpower workflows."
```

---

### Task 5: Verify acceptance criteria

- [ ] **Step 1: Verify AC1 — git log shows initial commit**

Run: `git log --oneline`
Expected: Shows 3 commits (initial, bin/start, README).

- [ ] **Step 2: Verify AC2 — .gitignore excludes runtime, includes specs**

Run: `git ls-files | grep -E '(\.codex-bridge|dist/|\.omx/)' | head -5`
Expected: No output (these are all ignored).

- [ ] **Step 3: Verify AC3 + AC4 — bin/start boots and prevents double-start**

Run: `./bin/start && ./bin/start`
Expected: First prints URL, second prints "already running".

- [ ] **Step 4: Verify AC5 — clean stop**

Run: `kill $(cat .codex-bridge/bridge.pid)`
Expected: Process stops, no orphans.

- [ ] **Step 5: Verify AC6 — codex review works**

Make a trivial change (e.g., add a comment to `src/config.ts`), then:
Run: `codex review --uncommitted --skip-git-repo-check`
Expected: Codex reviews the uncommitted change. Revert the change after.

- [ ] **Step 6: Verify AC7 — README references bin/start**

Run: `grep 'bin/start' README.md`
Expected: Shows the quick start references.

- [ ] **Step 7: Clean up**

Stop the bridge if still running:
```bash
kill $(cat .codex-bridge/bridge.pid) 2>/dev/null || true
```

Revert any test changes:
```bash
git checkout -- src/config.ts
```
