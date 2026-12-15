#!/usr/bin/env node
/**
 * Zero-dependency SemVer release helper for ricardobizerra/skills.
 * Reads metadata.version from .claude-plugin/marketplace.json, enforces monotonic
 * SemVer against existing v* git tags, and extracts release notes from CHANGELOG.md.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(raw) {
  const m = String(raw || "").trim().match(SEMVER_RE);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split(".") : [],
  };
}

export function compareSemver(aRaw, bRaw) {
  const a = typeof aRaw === "string" ? parseSemver(aRaw) : aRaw;
  const b = typeof bRaw === "string" ? parseSemver(bRaw) : bRaw;
  if (!a || !b) {
    throw new Error(`Invalid SemVer comparison: "${String(aRaw)}" vs "${String(bRaw)}"`);
  }

  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
  }

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ap = a.prerelease[i];
    const bp = b.prerelease[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;
    const aNum = /^\d+$/.test(ap);
    const bNum = /^\d+$/.test(bp);
    if (aNum && bNum) {
      const diff = Number(ap) - Number(bp);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ap !== bp) {
      return ap > bp ? 1 : -1;
    }
  }
  return 0;
}

export function evaluateRelease(versionRaw, existingTags = []) {
  const parsed = parseSemver(versionRaw);
  if (!parsed) {
    throw new Error(`Invalid SemVer in marketplace.json metadata.version: "${String(versionRaw)}"`);
  }
  const version = `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease.length ? `-${parsed.prerelease.join(".")}` : ""}`;
  const tag = `v${version}`;

  const parsedTags = existingTags
    .map((t) => ({ tag: t, parsed: parseSemver(t) }))
    .filter((entry) => entry.parsed !== null)
    .sort((x, y) => compareSemver(x.parsed, y.parsed));

  const latest = parsedTags.length > 0 ? parsedTags[parsedTags.length - 1] : null;
  if (latest && compareSemver(parsed, latest.parsed) < 0) {
    return {
      status: "downgrade",
      shouldRelease: false,
      version,
      tag,
      latestTag: latest.tag,
      isPrerelease: parsed.prerelease.length > 0,
    };
  }

  if (existingTags.includes(tag) || (latest && compareSemver(parsed, latest.parsed) === 0)) {
    return { status: "skip", shouldRelease: false, version, tag, isPrerelease: parsed.prerelease.length > 0 };
  }

  return {
    status: "release",
    shouldRelease: true,
    version,
    tag,
    latestTag: latest ? latest.tag : null,
    isPrerelease: parsed.prerelease.length > 0,
  };
}

export function extractChangelogNotes(changelogText, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRe = new RegExp(`^## \\[${escaped}\\](?:\\s*-.*)?\\r?$`, "m");
  const match = headingRe.exec(changelogText);
  if (!match) return "";

  const afterHeading = changelogText.slice(match.index + match[0].length);
  const nextHeadingMatch = afterHeading.match(/^## \[/m);
  const section = nextHeadingMatch ? afterHeading.slice(0, nextHeadingMatch.index) : afterHeading;
  return section.trim();
}

function readGitTags() {
  const out = execFileSync("git", ["tag", "-l", "v*"], { cwd: ROOT, encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function writeGithubOutput(entries) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(entries).map(([k, v]) => `${k}=${String(v)}`);
  fs.appendFileSync(outputPath, `${lines.join("\n")}\n`, "utf8");
}

function runCheck() {
  const mpPath = path.join(ROOT, ".claude-plugin", "marketplace.json");
  const mp = JSON.parse(fs.readFileSync(mpPath, "utf8"));
  const version = mp?.metadata?.version;
  const tags = readGitTags();
  const result = evaluateRelease(version, tags);

  if (result.status === "downgrade") {
    console.error(
      `Release blocked: marketplace.json version ${result.version} is not greater than latest tag ${result.latestTag}.`,
    );
    writeGithubOutput({ should_release: false });
    process.exit(1);
  }

  if (result.status === "skip") {
    console.log(`Tag ${result.tag} already exists; skipping release.`);
    writeGithubOutput({
      should_release: false,
      tag: result.tag,
      version: result.version,
      is_prerelease: result.isPrerelease,
    });
    return;
  }

  console.log(`Ready to release ${result.tag} (previous: ${result.latestTag ?? "none"}).`);
  writeGithubOutput({
    should_release: true,
    tag: result.tag,
    version: result.version,
    is_prerelease: result.isPrerelease,
  });
}

function runNotes(version) {
  if (!version) {
    console.error("Usage: release-helper.mjs --notes <version>");
    process.exit(1);
  }
  const changelogPath = path.join(ROOT, "CHANGELOG.md");
  if (!fs.existsSync(changelogPath)) return;
  const content = fs.readFileSync(changelogPath, "utf8");
  const notes = extractChangelogNotes(content, version);
  if (notes) {
    process.stdout.write(`${notes}\n`);
  }
}

export function runSelfTest() {
  console.log("Running release-helper self-test...");

  if (compareSemver("1.1.0", "1.0.1") !== 1) throw new Error("Expected 1.1.0 > 1.0.1");
  if (compareSemver("1.1.0", "1.1.0-rc.1") !== 1) throw new Error("Expected 1.1.0 > 1.1.0-rc.1");
  if (compareSemver("v1.0.1", "1.0.1") !== 0) throw new Error("Expected v1.0.1 == 1.0.1");

  const skipRes = evaluateRelease("1.0.1", ["v1.0.0", "v1.0.1"]);
  if (skipRes.status !== "skip" || skipRes.shouldRelease) {
    throw new Error(`Expected skip for existing tag, got ${JSON.stringify(skipRes)}`);
  }

  const downRes = evaluateRelease("1.0.0", ["v1.0.0", "v1.0.1"]);
  if (downRes.status !== "downgrade" || downRes.shouldRelease) {
    throw new Error(`Expected downgrade rejection, got ${JSON.stringify(downRes)}`);
  }

  const relRes = evaluateRelease("1.1.0", ["v1.0.0", "v1.0.1"]);
  if (relRes.status !== "release" || !relRes.shouldRelease || relRes.tag !== "v1.1.0" || relRes.isPrerelease) {
    throw new Error(`Expected release v1.1.0, got ${JSON.stringify(relRes)}`);
  }

  const preRes = evaluateRelease("1.2.0-beta.1", ["v1.1.0"]);
  if (preRes.status !== "release" || !preRes.isPrerelease) {
    throw new Error(`Expected prerelease detection, got ${JSON.stringify(preRes)}`);
  }

  const sampleChangelog = [
    "## [Unreleased]",
    "",
    "## [1.1.0] - 2026-12-15",
    "",
    "### Added",
    "- Linear adapter",
    "",
    "## [1.0.0] - 2026-11-23",
    "",
    "### Added",
    "- Initial release",
  ].join("\n");

  const extracted = extractChangelogNotes(sampleChangelog, "1.1.0");
  if (!extracted.includes("- Linear adapter") || extracted.includes("Initial release")) {
    throw new Error(`Unexpected changelog extraction: ${extracted}`);
  }
  if (extractChangelogNotes(sampleChangelog, "9.9.9") !== "") {
    throw new Error("Expected empty string for missing changelog version");
  }

  console.log("✅ release-helper self-test passed (SemVer ordering, monotonic guard, and changelog extraction verified).");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) {
    runSelfTest();
  } else if (args.includes("--check")) {
    runCheck();
  } else if (args[0] === "--notes") {
    runNotes(args[1]);
  } else {
    console.error("Usage: release-helper.mjs [--check | --notes <version> | --self-test]");
    process.exit(1);
  }
}
