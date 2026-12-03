#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { AgenticSocialRunner } = require("./src/social/agentic-social-runner");

function args() {
  const out = {};
  for (const item of process.argv.slice(2)) {
    if (!item.startsWith("--")) continue;
    const body = item.slice(2);
    const split = body.indexOf("=");
    if (split < 0) {
      out[body] = true;
    } else {
      out[body.slice(0, split)] = body.slice(split + 1);
    }
  }
  return out;
}

async function main() {
  // Track this runner so stop-automation can find and stop it.
  const pidFile = path.join(__dirname, "agentic-social.pid");
  fs.writeFileSync(pidFile, String(process.pid), "utf8");
  const cleanupPid = () => {
    try { fs.rmSync(pidFile, { force: true }); } catch (_) {}
  };
  process.on("SIGINT", () => { cleanupPid(); process.exit(0); });
  process.on("SIGTERM", () => { cleanupPid(); process.exit(0); });

  const options = args();
  const runner = new AgenticSocialRunner({
    maxIterations: Number(options.iterations || process.env.SOCIAL_AGENT_MAX_ITERATIONS || 8)
  });

  if (options.resume) runner.guard.resume();

  const results = await runner.runContinuous({
    once: Boolean(options.once),
    platform: options.platform,
    goal: options.goal,
    intervalMs: Number(options.interval || 0) || undefined
  });

  cleanupPid();
  console.log(JSON.stringify(results, null, 2));
}

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { main, args };
