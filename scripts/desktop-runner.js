#!/usr/bin/env node
/**
 * Standalone Meta Automation desktop launcher.
 *
 * Divided into 2 mutually exclusive runtime modes:
 *   [1] Social Autopilot -> threads-agent.js (CDP :9222)
 *   [2] Job Autopilot    -> job-agent.js (Freelancer.com ONLY, CDP :9223, fallback :9222)
 *
 * Exactly ONE mode is active at any time.
 * On every launch, prompts the user to select the desired autopilot mode.
 * In Job Autopilot, all non-freelancer tabs are automatically purged.
 */

const fs = require("fs");
const path = require("path");
const CONFIG = require("../config");
const { isCdpActive } = require("./launch-browser-cdp");
const {
  MODES,
  PID_FILES,
  LOG_FILES,
  getActiveMode,
  stopAllModes,
  promptModeSelection,
  launchSocialAutopilot,
  launchJobAutopilot
} = require("../src/core/autopilot-manager");

const ROOT = CONFIG.ROOT_DIR;
const LOG_DIR = CONFIG.LOGS_DIR;

function ensureDirectories() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

async function printStatus() {
  const active = getActiveMode();
  console.log("==================================================");
  console.log("  META AUTOMATION — AUTOPILOT STATUS");
  console.log("==================================================");
  if (active.mode === "social") {
    console.log(`  ACTIVE MODE : SOCIAL AUTOPILOT (PID ${active.pid})`);
  } else if (active.mode === "job") {
    console.log(`  ACTIVE MODE : JOB AUTOPILOT (PID ${active.pid})`);
  } else if (active.mode === "conflict") {
    console.log(`  ACTIVE MODE : CONFLICT (Social PID ${active.socialPid}, Job PID ${active.jobPid})`);
  } else {
    console.log("  ACTIVE MODE : NONE (IDLE)");
  }
  // Ports come from config, not hardcoded: Conzyx points social at the
  // visible-tab bridge port and jobs at the dedicated job browser port.
  const socialPort = Number(new URL(CONFIG.CDP_URL).port || 9222);
  const jobPort = Number(new URL(CONFIG.JOB_BROWSER_CDP_URL).port || 9223);
  console.log(`  Social Browser CDP :${socialPort} : ${(await isCdpActive(socialPort)) ? "ACTIVE" : "OFFLINE"}`);
  console.log(`  Job Browser CDP :${jobPort}    : ${(await isCdpActive(jobPort)) ? "ACTIVE" : "OFFLINE"}`);
  console.log(`  Log files : ${LOG_FILES.social}, ${LOG_FILES.job}`);
}

async function main() {
  ensureDirectories();

  const args = process.argv.slice(2);

  // status/stop are real commands: never fall through to the mode prompt.
  if (args.includes("status")) {
    await printStatus();
    return;
  }
  if (args.includes("stop")) {
    const stopped = stopAllModes();
    console.log(stopped ? "✅ Autopilot stopped." : "⚪ No active autopilot workers found.");
    return;
  }

  const foreground = args.includes("--foreground") || args.includes("-f");

  // Interactive mode selection every time start is executed
  const selectedMode = await promptModeSelection();

  console.log("==================================================");
  console.log("  META AUTOMATION — AUTOPILOT RUNTIME");
  console.log("==================================================");
  console.log(`  SELECTED MODE: ${selectedMode === MODES.SOCIAL ? "SOCIAL AUTOPILOT (CDP :9222)" : "JOB AUTOPILOT (FREELANCER.COM ONLY, CDP :9223, fallback :9222)"}`);
  console.log("  MUTUAL EXCLUSIVITY: EXACTLY ONE ACTIVE ENGINE");
  console.log("==================================================");

  let worker = null;
  if (selectedMode === MODES.SOCIAL) {
    worker = await launchSocialAutopilot({ foreground });
  } else if (selectedMode === MODES.JOB) {
    worker = await launchJobAutopilot({ foreground });
  }

  if (!worker || !worker.started) {
    console.log("ℹ️ Selected autopilot is already running. Use ./status-automation to check it.");
    return;
  }

  if (!foreground) {
    console.log("\n✅ Autopilot is running detached in background.");
    console.log(`   Active Mode: ${selectedMode === MODES.SOCIAL ? "Social Autopilot" : "Job Autopilot (Freelancer)"}`);
    console.log(`   PID        : ${worker.pid}`);
    console.log(`   Log file   : ${selectedMode === MODES.SOCIAL ? "logs/daemon.log" : "logs/job-daemon.log"}`);
    console.log("   Status     : ./status-automation");
    console.log("   Stop       : ./stop-automation");
    return;
  }

  if (worker && worker.child) {
    console.log("\nForeground mode active. Press Ctrl+C to stop the worker.");
    const shutdown = async () => {
      try { worker.child.kill("SIGTERM"); } catch (_) {}
      await new Promise(resolve => {
        worker.child.on("exit", resolve);
        setTimeout(resolve, 3000);
      });
      stopAllModes();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    await new Promise(resolve => {
      worker.child.on("exit", () => resolve());
    });
  }
}

main().catch(err => {
  console.error(`\n❌ Standalone runtime failed: ${err.message}`);
  process.exit(1);
});
