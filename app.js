"use strict";

(() => {
  const DEFAULT_REPO = "henriknyman/gamedev-proto";
  const ALLOWED_HOSTS = new Set(["github.com", "objects.githubusercontent.com"]);
  const RE_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  const RE_SLUG = /^[a-z][a-z0-9-]*$/;
  const RE_PROTO_TAG = /^proto-([a-z][a-z0-9-]*)-([a-z][a-z0-9-]*)$/;
  const RE_SEMVER = /^v?[0-9]+\./;
  const RE_SHA = /^[0-9a-fA-F]{7,40}$/;
  const RE_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
  const RE_PROTO_META = /<!--\s*proto-meta:\s*(\{[\s\S]*?\})\s*-->/;

  function isValidRepo(raw) {
    if (typeof raw !== "string") {
      return false;
    }
    const s = raw.trim();
    if (!RE_REPO.test(s) || s.includes("..")) {
      return false;
    }
    const parts = s.split("/");
    return parts.length === 2 && parts[0] !== "." && parts[1] !== ".";
  }

  function detectVisitorOs() {
    const uaDataPlatform =
      navigator.userAgentData && typeof navigator.userAgentData.platform === "string"
        ? navigator.userAgentData.platform
        : "";
    const raw = `${uaDataPlatform} ${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
    if (raw.includes("win")) {
      return "windows";
    }
    if (raw.includes("mac") && !raw.includes("iphone") && !raw.includes("ipad")) {
      return "macos";
    }
    return "other";
  }

  function isAllowedGitHubUrl(raw) {
    if (typeof raw !== "string") {
      return false;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return false;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") {
        return false;
      }
      if (parsed.username || parsed.password || parsed.port) {
        return false;
      }
      if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
        return false;
      }
      return parsed.pathname.startsWith("/") && parsed.pathname.length > 1;
    } catch {
      return false;
    }
  }

  function formatMegabytes(sizeBytes) {
    if (typeof sizeBytes !== "number" || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return ".zip";
    }
    const mb = sizeBytes / (1024 * 1024);
    if (mb < 0.1) {
      return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
    }
    return `${mb.toFixed(1)} MB`;
  }

  function formatTimestamp(isoString) {
    if (typeof isoString !== "string" || !isoString.trim()) {
      return "Unknown build date";
    }
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) {
      return isoString;
    }
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(parsed);
    } catch {
      return parsed.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    }
  }

  function fallbackTitle(game) {
    return game
      .split("-")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  function sanitizeZipAsset(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!name || !isAllowedGitHubUrl(url)) {
      return null;
    }
    const sizeBytes =
      typeof raw.size_bytes === "number" && Number.isFinite(raw.size_bytes) && raw.size_bytes >= 0
        ? raw.size_bytes
        : 0;
    return { name, url, size_bytes: sizeBytes };
  }

  function sanitizePrototypeEntry(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const tag = typeof raw.tag === "string" ? raw.tag.trim() : "";
    const game = typeof raw.game === "string" ? raw.game.trim() : "";
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (
      !RE_PROTO_TAG.test(tag) ||
      RE_SEMVER.test(tag) ||
      !RE_SLUG.test(game) ||
      !RE_SLUG.test(slug) ||
      tag !== `proto-${game}-${slug}`
    ) {
      return null;
    }
    const releaseUrl = typeof raw.release_url === "string" ? raw.release_url.trim() : "";
    if (!isAllowedGitHubUrl(releaseUrl)) {
      return null;
    }
    const title =
      typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : fallbackTitle(game);
    const branch = `proto/${game}/${slug}`;
    const commitSha =
      typeof raw.commit_sha === "string" && RE_SHA.test(raw.commit_sha.trim())
        ? raw.commit_sha.trim()
        : "";
    const updatedAt = typeof raw.updated_at_utc === "string" ? raw.updated_at_utc.trim() : "";
    const summary =
      typeof raw.vision_summary === "string" && raw.vision_summary.trim()
        ? raw.vision_summary.trim()
        : `Gear 1 rapid prototype for ${title} (${branch}).`;

    return {
      tag,
      game,
      title,
      slug,
      branch,
      commit_sha: commitSha,
      updated_at_utc: updatedAt,
      vision_summary: summary,
      release_url: releaseUrl,
      windows_zip: sanitizeZipAsset(raw.windows_zip),
      macos_zip: sanitizeZipAsset(raw.macos_zip),
    };
  }

  function parseGitHubRelease(rel) {
    if (!rel || typeof rel !== "object") {
      return null;
    }
    if (rel.draft !== false || rel.prerelease !== true) {
      return null;
    }
    const tag = typeof rel.tag_name === "string" ? rel.tag_name.trim() : "";
    if (!RE_PROTO_TAG.test(tag) || RE_SEMVER.test(tag)) {
      return null;
    }
    const releaseUrl = typeof rel.html_url === "string" ? rel.html_url.trim() : "";
    if (!isAllowedGitHubUrl(releaseUrl)) {
      return null;
    }

    const body = typeof rel.body === "string" ? rel.body : "";
    let meta = null;
    const match = body.match(RE_PROTO_META);
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        if (
          parsed &&
          typeof parsed === "object" &&
          typeof parsed.game === "string" &&
          typeof parsed.slug === "string" &&
          `proto-${parsed.game}-${parsed.slug}` === tag
        ) {
          meta = parsed;
        }
      } catch {
        meta = null;
      }
    }

    let game = "";
    let slug = "";
    if (meta) {
      game = meta.game.trim();
      slug = meta.slug.trim();
    } else {
      const tagMatch = tag.match(RE_PROTO_TAG);
      if (!tagMatch) {
        return null;
      }
      game = tagMatch[1];
      slug = tagMatch[2];
    }

    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const pickAsset = (suffix) => {
      for (const item of assets) {
        if (!item || typeof item !== "object") {
          continue;
        }
        const name = typeof item.name === "string" ? item.name.trim() : "";
        const url = typeof item.browser_download_url === "string" ? item.browser_download_url.trim() : "";
        if (!name.endsWith(suffix) || !isAllowedGitHubUrl(url)) {
          continue;
        }
        const sizeBytes =
          typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0 ? item.size : 0;
        return { name, url, size_bytes: sizeBytes };
      }
      return null;
    };

    const candidates = [
      meta && typeof meta.built_at_utc === "string" ? meta.built_at_utc.trim() : "",
      typeof rel.updated_at === "string" ? rel.updated_at.trim() : "",
      typeof rel.published_at === "string" ? rel.published_at.trim() : "",
      typeof rel.created_at === "string" ? rel.created_at.trim() : "",
    ].filter((ts) => RE_ISO_UTC.test(ts));
    candidates.sort();
    const updatedAt = candidates.length > 0 ? candidates[candidates.length - 1] : "";

    return sanitizePrototypeEntry({
      tag,
      game,
      title: meta && typeof meta.title === "string" ? meta.title : fallbackTitle(game),
      slug,
      branch: `proto/${game}/${slug}`,
      commit_sha:
        (meta && typeof meta.commit_sha === "string" ? meta.commit_sha : "") ||
        (typeof rel.target_commitish === "string" ? rel.target_commitish : ""),
      updated_at_utc: updatedAt,
      vision_summary: meta && typeof meta.vision_summary === "string" ? meta.vision_summary : "",
      release_url: releaseUrl,
      windows_zip: pickAsset("-windows-x64.zip"),
      macos_zip: pickAsset("-macos-arm64.zip"),
    });
  }

  function mergePrototypes(baseList, liveList) {
    const byTag = new Map();
    for (const item of baseList) {
      byTag.set(item.tag, item);
    }
    for (const live of liveList) {
      const existing = byTag.get(live.tag);
      if (!existing || live.updated_at_utc >= existing.updated_at_utc) {
        byTag.set(live.tag, live);
      }
    }
    return Array.from(byTag.values()).sort((a, b) => {
      if (a.updated_at_utc !== b.updated_at_utc) {
        return a.updated_at_utc < b.updated_at_utc ? 1 : -1;
      }
      return a.tag < b.tag ? 1 : -1;
    });
  }

  function createDownloadButton(label, asset, variantClass, isRecommended) {
    if (asset && isAllowedGitHubUrl(asset.url)) {
      const link = document.createElement("a");
      link.className = `btn-download ${variantClass}${isRecommended ? " is-recommended" : ""}`;
      link.href = asset.url;
      link.rel = "noopener noreferrer";

      const left = document.createElement("span");
      left.className = "btn-label-group";

      const labelEl = document.createElement("span");
      labelEl.textContent = label;
      left.appendChild(labelEl);

      if (isRecommended) {
        const osTag = document.createElement("span");
        osTag.className = "os-match-tag";
        osTag.textContent = "Your OS";
        left.appendChild(osTag);
      }

      const sizeEl = document.createElement("span");
      sizeEl.className = "btn-size";
      sizeEl.textContent = formatMegabytes(asset.size_bytes);

      link.appendChild(left);
      link.appendChild(sizeEl);
      return link;
    }

    const disabled = document.createElement("span");
    disabled.className = "btn-download is-unavailable";
    disabled.setAttribute("aria-disabled", "true");

    const left = document.createElement("span");
    left.textContent = `${label} (Unavailable)`;
    disabled.appendChild(left);
    return disabled;
  }

  function renderPrototypes(prototypes, visitorOs) {
    const grid = document.getElementById("arcade-grid");
    const countEl = document.getElementById("proto-count");
    const xattrCmdEl = document.getElementById("macos-xattr-cmd");
    if (!grid || !countEl) {
      return;
    }

    while (grid.firstChild) {
      grid.removeChild(grid.firstChild);
    }

    const countLabel = prototypes.length === 1 ? "1 build" : `${prototypes.length} builds`;
    countEl.textContent = countLabel;

    if (xattrCmdEl) {
      const sampleGame = prototypes.length > 0 ? prototypes[0].game : "<game>";
      xattrCmdEl.textContent = `xattr -dr com.apple.quarantine ~/Downloads/${sampleGame}-macos-arm64`;
    }

    if (prototypes.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";

      const heading = document.createElement("h3");
      heading.textContent = "No active prototype builds published yet";

      const msg = document.createElement("p");
      msg.textContent =
        "Run ./scripts/publish-proto.sh --wt wt-proto-<game>-<slug> to publish Windows and macOS playtest builds here.";

      empty.appendChild(heading);
      empty.appendChild(msg);
      grid.appendChild(empty);
      return;
    }

    for (const proto of prototypes) {
      const card = document.createElement("article");
      card.className = "proto-card";

      const top = document.createElement("div");
      top.className = "proto-card-top";

      const titleEl = document.createElement("h3");
      titleEl.className = "proto-title";
      titleEl.textContent = proto.title;

      const branchEl = document.createElement("span");
      branchEl.className = "branch-badge";
      branchEl.textContent = proto.branch;

      top.appendChild(titleEl);
      top.appendChild(branchEl);
      card.appendChild(top);

      const metaRow = document.createElement("div");
      metaRow.className = "proto-meta-row";

      if (proto.commit_sha) {
        const commitWrap = document.createElement("span");
        commitWrap.textContent = "Commit ";
        const commitCode = document.createElement("code");
        commitCode.textContent = proto.commit_sha.slice(0, 7);
        commitWrap.appendChild(commitCode);
        metaRow.appendChild(commitWrap);
      }

      const updatedSpan = document.createElement("span");
      updatedSpan.textContent = `Updated ${formatTimestamp(proto.updated_at_utc)}`;
      metaRow.appendChild(updatedSpan);
      card.appendChild(metaRow);

      const summaryEl = document.createElement("p");
      summaryEl.className = "proto-summary";
      summaryEl.textContent = proto.vision_summary;
      card.appendChild(summaryEl);

      const actions = document.createElement("div");
      actions.className = "download-actions";
      actions.appendChild(
        createDownloadButton("Download for Windows (.zip)", proto.windows_zip, "btn-win", visitorOs === "windows")
      );
      actions.appendChild(
        createDownloadButton("Download for macOS (.zip)", proto.macos_zip, "btn-mac", visitorOs === "macos")
      );
      card.appendChild(actions);

      const footer = document.createElement("div");
      footer.className = "proto-footer";

      const tagSpan = document.createElement("span");
      tagSpan.textContent = proto.tag;

      const notesLink = document.createElement("a");
      notesLink.href = proto.release_url;
      notesLink.target = "_blank";
      notesLink.rel = "noopener noreferrer";
      notesLink.textContent = "Release notes";

      footer.appendChild(tagSpan);
      footer.appendChild(notesLink);
      card.appendChild(footer);

      grid.appendChild(card);
    }
  }

  function setupCopyButton() {
    const btn = document.getElementById("copy-xattr-btn");
    const cmdEl = document.getElementById("macos-xattr-cmd");
    const feedbackEl = document.getElementById("copy-feedback");
    if (!btn || !cmdEl) {
      return;
    }
    btn.addEventListener("click", async () => {
      const text = cmdEl.textContent ? cmdEl.textContent.trim() : "";
      if (!text) {
        return;
      }
      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (feedbackEl) {
        feedbackEl.textContent = copied
          ? "Copied to clipboard. Paste in Terminal to clear quarantine."
          : "Select and copy the command above in Terminal.";
      }
    });
  }

  async function init() {
    const visitorOs = detectVisitorOs();
    const osPill = document.getElementById("detected-os-pill");
    const statusEl = document.getElementById("catalog-status");
    const releasesLink = document.getElementById("repo-releases-link");
    const winSetupLink = document.getElementById("win-setup-download-link");

    if (osPill) {
      if (visitorOs === "windows") {
        osPill.textContent = "Detected OS: Windows";
      } else if (visitorOs === "macos") {
        osPill.textContent = "Detected OS: macOS";
      } else {
        osPill.textContent = "All Platforms Shown";
      }
    }

    setupCopyButton();

    let repo = DEFAULT_REPO;
    let hasRepoOverride = false;
    try {
      const params = new URLSearchParams(window.location.search || "");
      const repoParam = params.get("repo");
      if (typeof repoParam === "string" && isValidRepo(repoParam)) {
        repo = repoParam.trim();
        hasRepoOverride = true;
      }
    } catch {
      hasRepoOverride = false;
    }
    let staticPrototypes = [];

    try {
      const resp = await fetch("./prototypes.json", { cache: "no-store" });
      if (resp.ok) {
        const data = await resp.json();
        if (data && typeof data === "object" && data.schema_version === 1) {
          if (!hasRepoOverride && typeof data.repo === "string" && isValidRepo(data.repo)) {
            repo = data.repo.trim();
          }
          if (Array.isArray(data.prototypes)) {
            staticPrototypes = data.prototypes.map(sanitizePrototypeEntry).filter(Boolean);
          }
        }
      }
    } catch {
      staticPrototypes = [];
    }

    if (releasesLink) {
      const relUrl = `https://github.com/${repo}/releases`;
      if (isAllowedGitHubUrl(relUrl)) {
        releasesLink.href = relUrl;
      }
    }
    if (winSetupLink) {
      const setupUrl = `https://github.com/${repo}/releases/download/setup-windows-prototyper/gamedev-prototyper-setup-windows-x64.zip`;
      if (isAllowedGitHubUrl(setupUrl)) {
        winSetupLink.href = setupUrl;
        if (visitorOs === "windows") {
          winSetupLink.classList.add("is-recommended");
        }
      }
    }

    renderPrototypes(staticPrototypes, visitorOs);
    if (statusEl) {
      statusEl.textContent = "Loaded static catalog";
    }

    const staticSnapshot = JSON.stringify(staticPrototypes);
    try {
      const apiResp = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
        headers: {
          Accept: "application/vnd.github+json",
        },
        cache: "no-cache",
      });
      if (apiResp.ok) {
        const liveRaw = await apiResp.json();
        if (Array.isArray(liveRaw)) {
          const livePrototypes = liveRaw.map(parseGitHubRelease).filter(Boolean);
          const merged = mergePrototypes(staticPrototypes, livePrototypes);
          if (JSON.stringify(merged) !== staticSnapshot) {
            renderPrototypes(merged, visitorOs);
          }
          if (statusEl) {
            statusEl.textContent = "Synced with GitHub Releases";
          }
        }
      }
    } catch {
      // Keep static prototypes.json view cleanly without error banners.
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
