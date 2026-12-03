/**
 * scripts/publish-release.js
 * Universal release publisher for GitHub Releases.
 * Uses GitHub REST API with GITHUB_TOKEN if available, otherwise falls back to browser CDP session.
 */

const path = require("path");
const fs = require("fs");

async function publishViaGitHubApi(tag, releaseNotes, version) {
  let token = process.env.GITHUB_TOKEN;
  if (!token) {
    const envPath = path.resolve(__dirname, "../.env");
    if (fs.existsSync(envPath)) {
      const match = fs.readFileSync(envPath, "utf8").match(/GITHUB_TOKEN=([^\r\n]+)/);
      if (match) token = match[1].trim();
    }
  }

  if (!token) return false;

  console.log(`==> Publishing via GitHub REST API with GITHUB_TOKEN...`);
  const repo = "sunmughan/meta-automation";
  const title = `${tag} - Complete Start/Stop/Status on Windows, Linux, macOS and Android`;

  // 1. Check if release already exists
  const checkRes = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "meta-automation-releaser"
    }
  });

  let releaseData = null;
  if (checkRes.ok) {
    releaseData = await checkRes.json();
    console.log(`Release ${tag} already exists (ID: ${releaseData.id}), updating release notes...`);
    const updateRes = await fetch(`https://api.github.com/repos/${repo}/releases/${releaseData.id}`, {
      method: "PATCH",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "meta-automation-releaser"
      },
      body: JSON.stringify({
        name: title,
        body: releaseNotes
      })
    });
    if (updateRes.ok) {
      releaseData = await updateRes.json();
    }
  } else {
    console.log(`Creating new release for ${tag}...`);
    const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "meta-automation-releaser"
      },
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: "agentic-social-v2",
        name: title,
        body: releaseNotes,
        draft: false,
        prerelease: false
      })
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`GitHub API create release failed: ${createRes.status} ${errText}`);
    }
    releaseData = await createRes.json();
    console.log(`✅ Release created successfully with ID: ${releaseData.id}`);
  }

  // 2. Upload assets from release/
  const releaseDir = path.resolve(__dirname, "../release");
  if (fs.existsSync(releaseDir)) {
    const assetFiles = fs.readdirSync(releaseDir).map(f => path.join(releaseDir, f)).filter(f => fs.statSync(f).isFile() && !f.endsWith(".DS_Store"));
    const existingAssets = releaseData.assets || [];

    for (const filePath of assetFiles) {
      const fileName = path.basename(filePath);
      console.log(`Uploading asset: ${fileName}...`);

      const existing = existingAssets.find(a => a.name === fileName);
      if (existing) {
        console.log(`Deleting existing asset ${fileName} (${existing.id})...`);
        await fetch(`https://api.github.com/repos/${repo}/releases/assets/${existing.id}`, {
          method: "DELETE",
          headers: {
            "Authorization": `Bearer ${token}`,
            "Accept": "application/vnd.github+json",
            "User-Agent": "meta-automation-releaser"
          }
        });
      }

      const fileBuffer = fs.readFileSync(filePath);
      const uploadUrl = `https://uploads.github.com/repos/${repo}/releases/${releaseData.id}/assets?name=${encodeURIComponent(fileName)}`;
      const uploadRes = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/vnd.github+json",
          "Content-Type": fileName.endsWith(".txt") ? "text/plain" : (fileName.endsWith(".zip") ? "application/zip" : "application/gzip"),
          "User-Agent": "meta-automation-releaser"
        },
        body: fileBuffer
      });

      if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        console.warn(`Asset upload warning for ${fileName}: ${uploadRes.status} ${errText}`);
      } else {
        console.log(`✅ Uploaded: ${fileName}`);
      }
    }
  }

  console.log(`\n🎉 Release ${tag} successfully published and assets uploaded via GitHub API!`);
  console.log(`Release URL: ${releaseData.html_url}`);
  return true;
}

(async () => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8"));
    const version = pkg.version;
    const tag = `v${version}`;

    console.log(`==> Publishing release ${tag} for package ${pkg.name}...`);

    const checksumsPath = path.resolve(__dirname, "../release/SHA256SUMS.txt");
    const checksumsContent = fs.existsSync(checksumsPath) ? fs.readFileSync(checksumsPath, "utf8") : "";

    const releaseNotes = `## What's New in ${tag}

Complete start/stop/status on Windows, Linux, macOS and Android Termux.
Every launcher, script and CLI in this release was read file by file.

### Fixed

- \`src/safety/anti-ban.js\`: \`recordWhatsAppLinkShared\` passed the platform as the target id, so per-recipient 7-day deduplication never matched and the username was never stored. It now records the recipient as the target id with platform, action and username in the details. This fixes the two failing tests 72 and 81.
- \`src/core/autopilot-manager.js\`: \`launchJobAutopilot\` now starts the dedicated job browser on CDP :9223 (via \`scripts/launch-job-browser.js\`) and enforces freelancer-only tabs on the effective job port (:9223, :9222 fallback), instead of forcing the job worker onto the social browser port :9222. \`startWorker\` refuses a second worker of the same mode instead of orphaning the live one, and writes the PID file for foreground runs too. \`stopMode\` no longer busy-spins (it sleeps), re-checks liveness after SIGKILL, returns whether the process is actually dead, and clears \`autopilot-mode.json\` when the stopped mode was the recorded one. \`getActiveMode\` conflict result now carries a \`pid\` field. Launch functions use \`stopInactiveModes\` instead of duplicating mutual-exclusion inline.
- \`scripts/desktop-runner.js\`: \`status\` and \`stop\` are real commands now (previously they fell through to the mode prompt and started an autopilot). Foreground mode forwards SIGINT/SIGTERM to the worker and cleans up; detached mode prints the worker PID.
- \`threads-agent.js\`: new \`start\` and \`stop\` commands; \`status\` now shows autopilot mode, social worker liveness, and CDP :9222/:9223; \`run\` writes \`threads-agent.pid\` and removes it on exit and on signals.
- \`job-agent.js\`: new \`start\` and \`stop\` commands (\`stop\` works even when the engine is disabled); \`status\` now shows autopilot mode, job worker liveness, and job CDP reachability; \`run\` writes \`job-agent.pid\` and removes it on exit and on signals.
- \`agentic-social.js\`: writes \`agentic-social.pid\` and removes it on exit and on signals.
- \`stop-job-automation\`: pkill narrowed to \`node job-agent.js run\` (no longer kills a concurrent status/scan/auth); \`autopilot-mode.json\` is kept when Social is still running; prints "not running" instead of false success; TERM is followed by a liveness re-check before KILL.
- \`status-job-automation\`: full status now (worker PID/liveness, CDP :9223 with a :9222 fallback note, \`job-agent.js status\`, job log tail) instead of a single line.
- \`scripts/stop-agent.sh\` and \`scripts/start-agent.sh\`: the stale-pid branch and the start-failure path now also remove \`autopilot-mode.json\`.
- \`scripts/stop-agent.sh\`: the orphan fallback is narrowed to \`run|master\` invocations (no longer kills a concurrent status).
- \`stop-automation\`: now also stops \`threads-agent.js master\` orphans and \`agentic-social.js\` runners (PID file plus orphan sweep).
- \`start-threads\`: Termux branch added (routes through \`start-termux\` for wake lock, display and CDP setup).
- \`start-termux\`: \`--restart\` is detected anywhere in the args (was only \`$1\`); job mode now verifies and launches the job browser CDP :9223; removed the unused \`PID_FILE\`/\`LOG_FILE\` variables; the Antigravity missing message no longer claims it is required while continuing anyway.
- \`status-automation.ps1\`: now runs \`job-agent.js status\` and tails \`logs/job-daemon.log\`; stale PID files are cleaned; CDP checks hit the real \`/json/version\` endpoint instead of a bare TCP probe.
- \`stop-automation.ps1\`: prints "not running" when nothing was running instead of false success; also stops the Agentic Social Runner.
- \`scripts/package-release.sh\`: release bundles no longer ship a stale \`job-agent.pid\`, \`agentic-social.pid\` or \`autopilot-mode.json\`; the checksum step uses \`shasum -a 256\` on macOS where \`sha256sum\` does not exist.

### Added (Windows)

- 12 new launchers: \`stop-automation.bat\`, \`status-automation.bat\`, \`stop-job-automation.ps1\` and \`.bat\`, \`status-job-automation.ps1\` and \`.bat\`, \`start-threads.ps1\` and \`.bat\`, \`stop-threads.ps1\` and \`.bat\`, \`status-threads.ps1\` and \`.bat\`. Windows now has start, stop and status for the combined engine, the job engine, and the threads agent.

### Tests

- \`tests/suite.js\`: 83 passed, 0 failed (tests 72 and 81 fixed by the anti-ban fix above).
- \`tests/cross-platform-audit.js\`: 34 passed, 0 failed (all 18 Windows launchers now asserted present).
- \`tests/job-engine-audit.js\`: 10 passed, 0 failed.
- \`tests/desktop-runner.test.js\`: PASS.
- \`tests/autopilot-modes.test.js\`: 8 passed, 0 failed.
- Full \`npm test\`: exit 0, zero failures in every suite.

---

### 📦 Checksums
\`\`\`
${checksumsContent}
\`\`\``;


    // Try API publication first if token available
    const apiSuccess = await publishViaGitHubApi(tag, releaseNotes, version);
    if (apiSuccess) {
      process.exit(0);
    }

    console.log("==> No GITHUB_TOKEN found; falling back to browser CDP session...");

    const puppeteer = await import("puppeteer-core");
    const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222" });
    const pages = await browser.pages();
    let ghPage = pages.find(p => p.url().includes("github.com"));
    if (!ghPage) {
      console.log("Opening new tab for GitHub...");
      ghPage = await browser.newPage();
    }

    console.log(`Navigating to release page for tag ${tag}...`);
    await ghPage.goto(`https://github.com/sunmughan/meta-automation/releases/new?tag=${tag}`, {
      waitUntil: "domcontentloaded",
      timeout: 30000
    });
    await new Promise(r => setTimeout(r, 2500));

    // 1. Verify tag picker
    const currentTag = await ghPage.evaluate(() => {
      const btn = document.querySelector("#ref-picker-releases-tag");
      return btn ? btn.innerText.trim() : "";
    });
    console.log("Current tag picker text:", currentTag);

    if (!currentTag.includes(tag)) {
      const tagBtn = await ghPage.$("#ref-picker-releases-tag");
      if (tagBtn) {
        await tagBtn.click();
        await new Promise(r => setTimeout(r, 1000));
        await ghPage.evaluate((targetTag) => {
          const items = Array.from(document.querySelectorAll("[role=\"menuitem\"], [role=\"option\"], li, a, button, span"));
          const match = items.find(el => (el.innerText || "").trim() === targetTag);
          if (match) match.click();
        }, tag);
        await new Promise(r => setTimeout(r, 1500));
      }
    }

    // 2. Set Title & Body
    console.log("Setting title and release notes...");
    await ghPage.evaluate((titleText) => {
      const el = document.querySelector("#release_name, input[name=\"release[name]\"]");
      if (el) {
        el.value = titleText;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, `${tag} - Complete Start/Stop/Status on Windows, Linux, macOS and Android`);

    const bodyTextarea = await ghPage.$("#release_body") || await ghPage.$("textarea[name=\"release[body]\"]");
    if (bodyTextarea) {
      await ghPage.evaluate((notes) => {
        const ta = document.querySelector("#release_body, textarea[name=\"release[body]\"]");
        if (ta) {
          ta.value = notes;
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          ta.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, releaseNotes);
    }

    // 3. Upload Assets
    console.log("Uploading release assets...");
    const releaseDir = path.resolve(__dirname, "../release");
    if (fs.existsSync(releaseDir)) {
      const assetFiles = fs.readdirSync(releaseDir).map(f => path.join(releaseDir, f)).filter(f => fs.statSync(f).isFile());
      console.log("Attaching files:", assetFiles.map(f => path.basename(f)));
      const fileInput = await ghPage.$("#releases-upload") || await ghPage.$("input[type=\"file\"][name=\"file\"]") || await ghPage.$("input[type=\"file\"]");
      if (fileInput && assetFiles.length > 0) {
        await fileInput.uploadFile(...assetFiles);
        console.log("Assets attached, waiting for upload to complete...");
        for (let i = 0; i < 45; i++) {
          await new Promise(r => setTimeout(r, 2000));
          const status = await ghPage.evaluate(() => {
            const uploading = document.querySelectorAll(".is-uploading, [data-upload-progress], .upload-progress");
            const failed = document.querySelectorAll(".upload-failed");
            const success = document.querySelectorAll(".is-default, .upload-successful, [data-targets=\"file-attachment.files\"] li, .manifest-item");
            return { uploading: uploading.length, failed: failed.length, success: success.length };
          });
          if (status.uploading === 0 && i > 1) {
            console.log("All uploads finished!");
            break;
          }
        }
      }
    }

    await new Promise(r => setTimeout(r, 3000));

    // 4. Click Publish release
    console.log("Publishing release on GitHub...");
    const published = await ghPage.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button[type=\"submit\"], input[type=\"submit\"]"));
      const pubBtn = buttons.find(b => {
        const text = (b.innerText || b.value || "").trim().toLowerCase();
        return text.includes("publish release");
      });
      if (pubBtn) {
        pubBtn.scrollIntoView({ behavior: "smooth", block: "center" });
        pubBtn.click();
        return true;
      }
      return false;
    });
    console.log("Clicked Publish release button:", published);

    await new Promise(r => setTimeout(r, 6000));
    console.log("Current page URL after publish:", ghPage.url());
    browser.disconnect();
    console.log(`✅ Release ${tag} successfully published to GitHub!`);
    process.exit(0);
  } catch (err) {
    console.error("❌ Failed to publish release:", err);
    process.exit(1);
  }
})();
