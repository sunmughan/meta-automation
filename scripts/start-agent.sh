#!/usr/bin/env bash
# start-agent.sh
# Starts CodeAir Threads + Instagram Agent as a persistent background daemon

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_DIR="$(dirname "$SCRIPT_DIR")"
PID_FILE="$AGENT_DIR/threads-agent.pid"
LOG_FILE="$AGENT_DIR/logs/daemon.log"

mkdir -p "$AGENT_DIR/logs"

# Check if already running
if [ -f "$PID_FILE" ]; then
    PID=$(cat "$PID_FILE" 2>/dev/null)
    if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
        echo "=================================================="
        echo "  Threads Agent is ALREADY running (PID: $PID)"
        echo "=================================================="
        echo "Live activity : tail -f $LOG_FILE"
        echo "Stop command  : ./scripts/stop-agent.sh"
        echo "Status command: ./scripts/status-agent.sh"
        exit 0
    fi
    rm -f "$PID_FILE"
fi

cd "$AGENT_DIR" || exit 1
# Enforce mutual exclusivity: stop any active Job Autopilot before starting Social Autopilot
if [ -f "$AGENT_DIR/job-agent.pid" ]; then
    JOB_PID=$(cat "$AGENT_DIR/job-agent.pid" 2>/dev/null || true)
    if [ -n "$JOB_PID" ] && kill -0 "$JOB_PID" 2>/dev/null; then
        kill -TERM "$JOB_PID" 2>/dev/null || true
        sleep 1
        kill -9 "$JOB_PID" 2>/dev/null || true
    fi
    rm -f "$AGENT_DIR/job-agent.pid"
fi

nohup node threads-agent.js run < /dev/null >> "$LOG_FILE" 2>&1 &
AGENT_PID=$!
echo "$AGENT_PID" > "$PID_FILE"
node -e 'try { const fs = require("fs"); fs.writeFileSync("autopilot-mode.json", JSON.stringify({ activeMode: "social", updatedAt: new Date().toISOString(), pid: Number(process.argv[1]) }, null, 2)); } catch (_) {}' "$AGENT_PID" 2>/dev/null || true

sleep 1

if kill -0 "$AGENT_PID" 2>/dev/null; then
    echo "=================================================="
    echo "  🚀 CODEAIR THREADS + INSTAGRAM AGENT STARTED"
    echo "=================================================="
    echo "  Status        : RUNNING IN BACKGROUND"
    echo "  PID           : $AGENT_PID"
    echo "  Mode          : Safe Dry Run (APPROVAL_MODE=true)"
    echo "  Live Logs     : tail -f $LOG_FILE"
    echo "  Stop Script   : ./scripts/stop-agent.sh"
    echo "  Status Script : ./scripts/status-agent.sh"
    echo "=================================================="
else
    echo "❌ Failed to start agent. Check $LOG_FILE for details."
    rm -f "$PID_FILE" "$AGENT_DIR/autopilot-mode.json"
    exit 1
fi
