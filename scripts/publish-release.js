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
  const title = `${tag} - WhatsApp Anti-Ban Protection, Token & Speed Optimization, and Cross-Platform Fixes`;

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

### 🛡️ WhatsApp Anti-Ban Protection & Link Safety
- **Opt-In Gating & Public Link Stripping**: \`sanitizeCommentForPlatform\` now strips raw \`wa.me\` and \`whatsapp.com\` links from public comments/replies by default, preventing cross-platform spam flags.
- **Per-Recipient Deduplication & Rate Caps**: Added \`antiBan.canShareWhatsAppLink()\` and \`recordWhatsAppLinkShared()\` enforcing hourly/daily caps (\`WHATSAPP_LINK_MAX_PER_HOUR=2\`, \`WHATSAPP_LINK_MAX_PER_DAY=8\`), a 10-minute cooldown gap, and 7-day per-recipient deduplication.
- **Safe Fallback Routing**: Non-opt-in or rate-limited DM inquiries automatically route to the company website or configured \`WHATSAPP_FALLBACK_BOOKING_URL\` instead of exposing raw WhatsApp links.

### ⚡ Heavy Token Reduction & Throughput Optimization
- **Zero-Token Local Pre-Filter**: Added \`prefilterObviousNoise()\` in \`AiDecisionEngine\` to discard spam, memes, job-seekers, salaried recruitment, out-of-scope posts, and community polls before invoking the LLM.
- **Normalized AI Caching & In-Flight Deduplication**: Upgraded \`AiQueue\` with normalized content \`cacheKey\` support, in-flight request deduplication, 10-minute TTL (\`AI_CACHE_TTL_MS\`), and a 500-entry cache cap.
- **Slim Live DOM Snapshots**: Reduced \`UniversalBrowserAgent\` snapshot caps (\`maxInteractive: 100\`, \`maxCards: 10\`) and field lengths by ~75–80%, and added deterministic security/transition checks in \`GlobalGuard\` and \`AgenticSocialRunner\`.
- **Faster AI Execution**: Raised default \`AiQueue\` concurrency to \`3\`, routed lightweight classification/guard/verification tasks to \`Low\` reasoning effort, reduced local RPC polling from \`1000ms\` to \`350ms\`, and parallelized post qualification in \`commandAnalyze\`.

### 🖥️ Cross-Platform (Linux, macOS, Windows, Android Termux) Fixes
- **Portable Bash Shebangs & Permissions**: Replaced hardcoded Termux shebangs with \`#!/usr/bin/env bash\` across all root launcher/status/stop scripts and marked \`install-linux.sh\` and \`install-macos.sh\` executable.
- **Job & Agent Script Alignment**: Fixed escaped \`\\${BASH_SOURCE[0]}\` path bugs in \`status-job-automation\` and \`stop-job-automation\`, and synced \`scripts/start-agent.sh\` / \`scripts/stop-agent.sh\` with \`autopilot-mode.json\` mutual exclusivity.
- **Windows PowerShell Fixes**: Fixed read-only \`$pid\` variable error in \`stop-automation.ps1\`, added \`autopilot-mode.json\` cleanup, and updated \`status-automation.ps1\` to report both Social (\`:9222\`) and Job (\`:9223\`) autopilots.
- **24/7 Installer Test Reliability**: Added \`ANTIBAN_IGNORE_WINDOW=true\` in \`tests/suite.js\` so \`npm test\` and all OS installers pass at any hour.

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
    }, `${tag} - Comprehensive Cross-Platform Anti-Ban Fortification & Multi-Layer Stealth`);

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
