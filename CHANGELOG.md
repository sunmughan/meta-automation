# Changelog

## v2.2.3 — 2026-12-03

Complete start/stop/status on Windows, Linux, macOS and Android Termux. Every
launcher, script and CLI in this release was read file by file; the items below
are only what changed in this release.

### Fixed

- `src/safety/anti-ban.js`: `recordWhatsAppLinkShared` passed the platform as
  the target id, so per-recipient 7-day deduplication never matched and the
  username was never stored. It now records the recipient as the target id
  with platform, action and username in the details. This fixes the two
  failing tests 72 and 81.
- `src/core/autopilot-manager.js`
  - `launchJobAutopilot` now starts the dedicated job browser on CDP :9223
    (via `scripts/launch-job-browser.js`) and enforces freelancer-only tabs
    on the effective job port (:9223, :9222 fallback), instead of forcing the
    job worker onto the social browser port :9222.
  - `startWorker` refuses a second worker of the same mode instead of
    orphaning the live one, and writes the PID file for foreground runs too.
  - `stopMode` no longer busy-spins (it sleeps), re-checks liveness after
    SIGKILL, returns whether the process is actually dead, and clears
    `autopilot-mode.json` when the stopped mode was the recorded one.
  - `getActiveMode` conflict result now carries a `pid` field.
  - Launch functions use `stopInactiveModes` instead of duplicating
    mutual-exclusion inline.
- `scripts/desktop-runner.js`: `status` and `stop` are real commands now
  (previously they fell through to the mode prompt and started an autopilot).
  Foreground mode forwards SIGINT/SIGTERM to the worker and cleans up;
  detached mode prints the worker PID.
- `threads-agent.js`: new `start` and `stop` commands; `status` now shows
  autopilot mode, social worker liveness, and CDP :9222/:9223; `run` writes
  `threads-agent.pid` and removes it on exit and on signals.
- `job-agent.js`: new `start` and `stop` commands (`stop` works even when
  the engine is disabled); `status` now shows autopilot mode, job worker
  liveness, and job CDP reachability; `run` writes `job-agent.pid` and
  removes it on exit and on signals.
- `agentic-social.js`: writes `agentic-social.pid` and removes it on exit
  and on signals.
- `stop-job-automation`: pkill narrowed to `node job-agent.js run` (no longer
  kills a concurrent status/scan/auth); `autopilot-mode.json` is kept when
  Social is still running; prints "not running" instead of false success;
  TERM is followed by a liveness re-check before KILL.
- `status-job-automation`: full status now (worker PID/liveness, CDP :9223
  with a :9222 fallback note, `job-agent.js status`, job log tail) instead
  of a single line.
- `scripts/stop-agent.sh` and `scripts/start-agent.sh`: the stale-pid branch
  and the start-failure path now also remove `autopilot-mode.json`.
- `scripts/stop-agent.sh`: the orphan fallback is narrowed to `run|master`
  invocations (no longer kills a concurrent status).
- `stop-automation`: now also stops `threads-agent.js master` orphans and
  `agentic-social.js` runners (PID file plus orphan sweep).
- `start-threads`: Termux branch added (routes through `start-termux` for
  wake lock, display and CDP setup).
- `start-termux`: `--restart` is detected anywhere in the args (was only
  `$1`); job mode now verifies and launches the job browser CDP :9223;
  removed the unused `PID_FILE`/`LOG_FILE` variables; the Antigravity
  missing message no longer claims it is required while continuing anyway.
- `status-automation.ps1`: now runs `job-agent.js status` and tails
  `logs/job-daemon.log`; stale PID files are cleaned; CDP checks hit the
  real `/json/version` endpoint instead of a bare TCP probe.
- `stop-automation.ps1`: prints "not running" when nothing was running
  instead of false success; also stops the Agentic Social Runner.
- `scripts/package-release.sh`: release bundles no longer ship a stale
  `job-agent.pid`, `agentic-social.pid` or `autopilot-mode.json`; the
  checksum step uses `shasum -a 256` on macOS where `sha256sum` does not
  exist.

### Added (Windows)

- 12 new launchers: `stop-automation.bat`, `status-automation.bat`,
  `stop-job-automation.ps1` and `.bat`, `status-job-automation.ps1` and
  `.bat`, `start-threads.ps1` and `.bat`, `stop-threads.ps1` and `.bat`,
  `status-threads.ps1` and `.bat`. Windows now has start, stop and status
  for the combined engine, the job engine, and the threads agent.

### Tests

- `tests/suite.js`: 83 passed, 0 failed (tests 72 and 81 fixed by the
  anti-ban fix above).
- `tests/cross-platform-audit.js`: 34 passed, 0 failed (all 18 Windows
  launchers now asserted present).
- `tests/job-engine-audit.js`: 10 passed, 0 failed (new: job-agent and
  threads-agent start/stop commands, liveness-aware status, stop-job pkill
  narrowing).
- `tests/desktop-runner.test.js`: PASS (new: status/stop commands,
  foreground PID tracking).
- `tests/autopilot-modes.test.js`: 8 passed, 0 failed (new: conflict result
  carries a pid, job launch uses the dedicated :9223 browser).
- Full `npm test`: exit 0, zero failures in every suite.
