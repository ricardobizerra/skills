#!/usr/bin/env node
/**
 * Zero-dependency SemVer release helper for ricardobizerra/skills.
 * Reads metadata.version from .claude-plugin/marketplace.json, enforces monotonic
 * SemVer against existing v* git tags, computes next SemVer versions from
 * Conventional Commits (with skills/** path sensitivity), stamps CHANGELOG.md
 * (preserving hand-written ## [Unreleased] bullets), and extracts release notes.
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

const CC_RE = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/;
const BOT_AUTHOR_RE = /\[bot\]$|^github-actions$/i;
const BUMP_RANK = { none: 0, patch: 1, minor: 2, major: 3 };
const VALID_BUMP_OVERRIDES = new Set(["auto", "patch", "minor", "major", "prerelease"]);
const CHANGELOG_SECTION_ORDER = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];

function normalizeVersion(parsed) {
  return `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease.length ? `-${parsed.prerelease.join(".")}` : ""}`;
}

export function getLatestTag(existingTags = []) {
  const parsedTags = existingTags
    .map((t) => ({ tag: t, parsed: parseSemver(t) }))
    .filter((entry) => entry.parsed !== null)
    .sort((x, y) => compareSemver(x.parsed, y.parsed));
  return parsedTags.length > 0 ? parsedTags[parsedTags.length - 1] : null;
}

export function parseConventionalCommit(subject, body = "", files = []) {
  const cleanSubject = String(subject || "").trim();
  const match = cleanSubject.match(CC_RE);
  if (!match) return null;

  const type = match[1];
  const scope = match[2] ? match[2].trim() : null;
  const description = match[4].trim();

  // Ignore automated release-prep commits to avoid self-triggering bumps.
  if (type === "chore" && scope === "release") return null;

  const cleanBody = String(body || "");
  const breaking = Boolean(match[3]) || /(?:^|\n)BREAKING[ -]CHANGE:/m.test(cleanBody);
  const normalizedFiles = (Array.isArray(files) ? files : [])
    .map((f) => String(f || "").trim().replace(/^\/+/, ""))
    .filter(Boolean);
  const touchesSkills = normalizedFiles.some((f) => f.startsWith("skills/"));

  return {
    type,
    scope,
    breaking,
    description,
    touchesSkills,
    files: normalizedFiles,
  };
}

export function bumpSemver(versionRaw, bumpType) {
  const parsed = typeof versionRaw === "string" ? parseSemver(versionRaw) : versionRaw;
  if (!parsed) {
    throw new Error(`Invalid SemVer for bump: "${String(versionRaw)}"`);
  }

  if (bumpType === "major") {
    return `${parsed.major + 1}.0.0`;
  }
  if (bumpType === "minor") {
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }
  if (bumpType === "patch") {
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  }
  if (bumpType === "prerelease") {
    if (parsed.prerelease.length > 0) {
      const nextPre = [...parsed.prerelease];
      const lastIdx = nextPre.length - 1;
      if (/^\d+$/.test(nextPre[lastIdx])) {
        nextPre[lastIdx] = String(Number(nextPre[lastIdx]) + 1);
      } else {
        nextPre.push("1");
      }
      return `${parsed.major}.${parsed.minor}.${parsed.patch}-${nextPre.join(".")}`;
    }
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}-rc.1`;
  }

  throw new Error(`Unsupported bump type: "${String(bumpType)}"`);
}

function commitBumpLevel(commit) {
  if (!commit) return "none";
  if (commit.breaking) return "major";
  if (commit.type === "feat") return commit.touchesSkills ? "minor" : "patch";
  if (commit.type === "fix" || commit.type === "perf") return "patch";
  if (
    (commit.type === "refactor" || commit.type === "docs" || commit.type === "chore") &&
    commit.touchesSkills
  ) {
    return "patch";
  }
  return "none";
}

export function classifyBump(commits = []) {
  let highest = "none";
  for (const commit of commits) {
    const level = commitBumpLevel(commit);
    if (BUMP_RANK[level] > BUMP_RANK[highest]) {
      highest = level;
    }
  }
  return highest;
}

export function computeNextVersion(currentVersionRaw, commits = [], options = {}) {
  const currentParsed = parseSemver(currentVersionRaw);
  if (!currentParsed) {
    throw new Error(`Invalid current SemVer in marketplace.json metadata.version: "${String(currentVersionRaw)}"`);
  }
  const currentVersion = normalizeVersion(currentParsed);
  const bumpOption = String(options.bump || "auto").trim() || "auto";
  const versionOption = String(options.version || "").trim();

  if (!VALID_BUMP_OVERRIDES.has(bumpOption)) {
    throw new Error(`Invalid --bump value: "${bumpOption}". Expected one of: ${[...VALID_BUMP_OVERRIDES].join(", ")}`);
  }

  const parsedCommits = [];
  for (const raw of commits) {
    if (!raw) continue;
    if (raw.author && BOT_AUTHOR_RE.test(String(raw.author).trim())) continue;
    const parsed =
      typeof raw.type === "string" && typeof raw.description === "string"
        ? raw
        : parseConventionalCommit(raw.subject, raw.body, raw.files);
    if (parsed) parsedCommits.push(parsed);
  }

  const entries = parsedCommits.filter((c) => commitBumpLevel(c) !== "none");

  if (versionOption) {
    const explicitParsed = parseSemver(versionOption);
    if (!explicitParsed) {
      throw new Error(`Invalid explicit --version SemVer: "${versionOption}"`);
    }
    if (compareSemver(explicitParsed, currentParsed) <= 0) {
      throw new Error(
        `Explicit --version ${normalizeVersion(explicitParsed)} must be strictly greater than current version ${currentVersion}.`,
      );
    }
    const nextVersion = normalizeVersion(explicitParsed);
    return {
      shouldPrepare: true,
      currentVersion,
      nextVersion,
      tag: `v${nextVersion}`,
      bump: "explicit",
      isPrerelease: explicitParsed.prerelease.length > 0,
      entries,
    };
  }

  let effectiveBump = bumpOption;
  if (effectiveBump === "auto") {
    effectiveBump = classifyBump(parsedCommits);
    if (effectiveBump === "none") {
      return {
        shouldPrepare: false,
        currentVersion,
        nextVersion: currentVersion,
        tag: `v${currentVersion}`,
        bump: "none",
        isPrerelease: currentParsed.prerelease.length > 0,
        entries: [],
      };
    }
  }

  const nextVersion = bumpSemver(currentParsed, effectiveBump);
  const nextParsed = parseSemver(nextVersion);
  return {
    shouldPrepare: true,
    currentVersion,
    nextVersion,
    tag: `v${nextVersion}`,
    bump: effectiveBump,
    isPrerelease: nextParsed.prerelease.length > 0,
    entries,
  };
}

function formatChangelogBullet(entry) {
  const prefix = entry.breaking ? "**BREAKING:** " : "";
  const scopePrefix = entry.scope ? `**${entry.scope}**: ` : "";
  return `- ${prefix}${scopePrefix}${entry.description}`;
}

function entryChangelogSection(entry) {
  if (entry.breaking) return "Changed";
  if (entry.type === "feat") return "Added";
  if (entry.type === "fix") return "Fixed";
  return "Changed";
}

function parseSubsectionBullets(block) {
  const sections = new Map();
  const lines = block.split(/\r?\n/);
  let currentHeading = null;
  let looseBullets = [];

  for (const line of lines) {
    const headingMatch = line.match(/^###\s+(.+?)\s*$/);
    if (headingMatch) {
      currentHeading = headingMatch[1];
      if (!sections.has(currentHeading)) sections.set(currentHeading, []);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (currentHeading) {
      sections.get(currentHeading).push(line.replace(/\s+$/, ""));
    } else {
      looseBullets.push(line.replace(/\s+$/, ""));
    }
  }

  if (looseBullets.length > 0) {
    if (!sections.has("Changed")) sections.set("Changed", []);
    sections.get("Changed").unshift(...looseBullets);
  }

  return sections;
}

export function renderChangelog(changelogText, version, dateStr, entries = []) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const existingHeadingRe = new RegExp(`^## \\[${escaped}\\](?:\\s*-.*)?\\r?$`, "m");
  if (existingHeadingRe.test(changelogText)) {
    throw new Error(`CHANGELOG.md already contains a section for version ${version}.`);
  }

  const unreleasedRe = /^## \[Unreleased\]\r?$/m;
  const unreleasedMatch = unreleasedRe.exec(changelogText);

  let prefix = changelogText;
  let unreleasedBody = "";
  let remainder = "";

  if (unreleasedMatch) {
    prefix = changelogText.slice(0, unreleasedMatch.index);
    const afterUnreleased = changelogText.slice(unreleasedMatch.index + unreleasedMatch[0].length);
    const nextHeadingMatch = afterUnreleased.match(/^## \[/m);
    if (nextHeadingMatch) {
      unreleasedBody = afterUnreleased.slice(0, nextHeadingMatch.index);
      remainder = afterUnreleased.slice(nextHeadingMatch.index);
    } else {
      unreleasedBody = afterUnreleased;
      remainder = "";
    }
  } else {
    const firstHeadingMatch = changelogText.match(/^## \[/m);
    if (firstHeadingMatch) {
      prefix = changelogText.slice(0, firstHeadingMatch.index);
      remainder = changelogText.slice(firstHeadingMatch.index);
    } else {
      prefix = `${changelogText.trimEnd()}\n\n`;
      remainder = "";
    }
  }

  const sections = parseSubsectionBullets(unreleasedBody);

  for (const entry of entries) {
    const sectionName = entryChangelogSection(entry);
    const bullet = formatChangelogBullet(entry);
    if (!sections.has(sectionName)) sections.set(sectionName, []);
    const list = sections.get(sectionName);
    if (!list.includes(bullet)) {
      list.push(bullet);
    }
  }

  const orderedHeadings = [
    ...CHANGELOG_SECTION_ORDER.filter((h) => sections.has(h) && sections.get(h).length > 0),
    ...[...sections.keys()].filter((h) => !CHANGELOG_SECTION_ORDER.includes(h) && sections.get(h).length > 0),
  ];

  const versionLines = [`## [${version}] - ${dateStr}`];
  for (const heading of orderedHeadings) {
    versionLines.push("", `### ${heading}`);
    for (const item of sections.get(heading)) {
      versionLines.push(item);
    }
  }

  const newBlock = `## [Unreleased]\n\n${versionLines.join("\n")}\n\n`;
  const trimmedRemainder = remainder.replace(/^\r?\n+/, "");
  const output = `${prefix}${newBlock}${trimmedRemainder}`;
  return output.endsWith("\n") ? output : `${output}\n`;
}

export function parseGitLogOutput(raw) {
  if (!raw || !raw.trim()) return [];
  const records = raw.split("\x1e").filter((r) => r.trim());
  const commits = [];

  for (const record of records) {
    const parts = record.split("\x1f");
    if (parts.length < 4) continue;
    const sha = parts[0].trim();
    const author = parts[1].trim();
    const subject = parts[2].trim();
    const body = parts[3].trim();
    const filesPart = parts.slice(4).join("\x1f");
    const files = filesPart
      .split(/\r?\n/)
      .map((f) => f.trim())
      .filter(Boolean);
    commits.push({ sha, author, subject, body, files });
  }

  return commits;
}

function readGitTags() {
  const out = execFileSync("git", ["tag", "-l", "v*"], { cwd: ROOT, encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function readCommitsSince(latestTag) {
  const range = latestTag ? `${latestTag}..HEAD` : "HEAD";
  const out = execFileSync(
    "git",
    ["log", range, "--no-merges", "--format=%x1e%H%x1f%an%x1f%s%x1f%b%x1f", "--name-only"],
    { cwd: ROOT, encoding: "utf8" },
  );
  return parseGitLogOutput(out);
}

function writeGithubOutput(entries) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(entries).map(([k, v]) => `${k}=${String(v)}`);
  fs.appendFileSync(outputPath, `${lines.join("\n")}\n`, "utf8");
}

function parseFlagArgs(args) {
  const opts = { bump: "auto", version: "", date: "" };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--bump" && args[i + 1] !== undefined) {
      opts.bump = args[++i];
    } else if (arg === "--version" && args[i + 1] !== undefined) {
      opts.version = args[++i];
    } else if (arg === "--date" && args[i + 1] !== undefined) {
      opts.date = args[++i];
    }
  }
  return opts;
}

function readMarketplace() {
  const mpPath = path.join(ROOT, ".claude-plugin", "marketplace.json");
  return { mpPath, mp: JSON.parse(fs.readFileSync(mpPath, "utf8")) };
}

function runCheck() {
  const { mp } = readMarketplace();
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

function runPlan(flagArgs) {
  const opts = parseFlagArgs(flagArgs);
  const { mp } = readMarketplace();
  const currentVersion = mp?.metadata?.version;
  const tags = readGitTags();
  const latest = getLatestTag(tags);
  const commits = readCommitsSince(latest ? latest.tag : null);
  const plan = computeNextVersion(currentVersion, commits, opts);

  writeGithubOutput({
    should_prepare: plan.shouldPrepare,
    current_version: plan.currentVersion,
    next_version: plan.nextVersion,
    tag: plan.tag,
    bump: plan.bump,
    is_prerelease: plan.isPrerelease,
    latest_tag: latest ? latest.tag : "",
  });

  if (!plan.shouldPrepare) {
    console.log(
      `No releasable commits since ${latest ? latest.tag : "initial commit"} (current version: ${plan.currentVersion}).`,
    );
    return plan;
  }

  console.log(
    `Planned release ${plan.tag} (${plan.currentVersion} -> ${plan.nextVersion}, bump: ${plan.bump}, entries: ${plan.entries.length}).`,
  );
  return plan;
}

function runPrepare(flagArgs) {
  const opts = parseFlagArgs(flagArgs);
  const plan = runPlan(flagArgs);
  if (!plan.shouldPrepare) return;

  const dateStr = opts.date || new Date().toISOString().slice(0, 10);
  const { mpPath, mp } = readMarketplace();
  mp.metadata.version = plan.nextVersion;
  fs.writeFileSync(mpPath, `${JSON.stringify(mp, null, 2)}\n`, "utf8");

  const changelogPath = path.join(ROOT, "CHANGELOG.md");
  const existingChangelog = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, "utf8")
    : "# Changelog\n\n## [Unreleased]\n";
  const nextChangelog = renderChangelog(existingChangelog, plan.nextVersion, dateStr, plan.entries);
  fs.writeFileSync(changelogPath, nextChangelog, "utf8");

  console.log(`Updated marketplace.json and CHANGELOG.md for ${plan.tag} (${dateStr}).`);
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

  // Conventional commit parsing & skills-path sensitivity
  const featCommit = parseConventionalCommit("feat(verify): add new check", "", ["skills/engineering/verify/SKILL.md"]);
  if (!featCommit || featCommit.type !== "feat" || featCommit.scope !== "verify" || !featCommit.touchesSkills) {
    throw new Error(`Unexpected feat parse: ${JSON.stringify(featCommit)}`);
  }
  const ignoredRelease = parseConventionalCommit("chore(release): prepare v1.2.0", "", [".claude-plugin/marketplace.json"]);
  if (ignoredRelease !== null) {
    throw new Error("Expected chore(release) commit to be ignored");
  }
  const breakingFooter = parseConventionalCommit("refactor(pr): change title rules", "BREAKING CHANGE: drop legacy format", ["skills/engineering/pr/SKILL.md"]);
  if (!breakingFooter || !breakingFooter.breaking) {
    throw new Error("Expected BREAKING CHANGE footer to set breaking=true");
  }

  // Bump computation
  const noopPlan = computeNextVersion("1.3.0", [
    { author: "Ricardo", subject: "chore(agents): update notes", body: "", files: [".agents/skills/triage/SKILL.md"] },
    { author: "Ricardo", subject: "docs(readme): fix typo", body: "", files: ["README.md"] },
  ]);
  if (noopPlan.shouldPrepare || noopPlan.bump !== "none") {
    throw new Error(`Expected no-op for non-skills chore/docs, got ${JSON.stringify(noopPlan)}`);
  }

  const skillsPatch = computeNextVersion("1.3.0", [
    { author: "Ricardo", subject: "docs(verify): clarify wording", body: "", files: ["skills/engineering/verify/SKILL.md"] },
  ]);
  if (!skillsPatch.shouldPrepare || skillsPatch.nextVersion !== "1.3.1" || skillsPatch.bump !== "patch") {
    throw new Error(`Expected patch bump for skills/** docs commit, got ${JSON.stringify(skillsPatch)}`);
  }

  const toolingFeatPatch = computeNextVersion("1.3.0", [
    { author: "Ricardo", subject: "fix(ci): handle empty output", body: "", files: [".github/workflows/ci.yml"] },
    { author: "Ricardo", subject: "feat(scripts): add release plan mode", body: "", files: ["scripts/release-helper.mjs"] },
  ]);
  if (!toolingFeatPatch.shouldPrepare || toolingFeatPatch.nextVersion !== "1.3.1" || toolingFeatPatch.bump !== "patch") {
    throw new Error(`Expected patch bump for non-skills feat, got ${JSON.stringify(toolingFeatPatch)}`);
  }

  const minorPlan = computeNextVersion("1.3.0", [
    { author: "Ricardo", subject: "feat(verify): add new smoke check", body: "", files: ["skills/engineering/verify/SKILL.md"] },
  ]);
  if (!minorPlan.shouldPrepare || minorPlan.nextVersion !== "1.4.0" || minorPlan.bump !== "minor") {
    throw new Error(`Expected minor bump for skills/** feat, got ${JSON.stringify(minorPlan)}`);
  }

  const majorPlan = computeNextVersion("1.3.0", [
    { author: "Ricardo", subject: "feat(skills)!: drop legacy adapter", body: "", files: ["skills/engineering/setup-rblf-skills/SKILL.md"] },
  ]);
  if (!majorPlan.shouldPrepare || majorPlan.nextVersion !== "2.0.0" || majorPlan.bump !== "major") {
    throw new Error(`Expected major bump, got ${JSON.stringify(majorPlan)}`);
  }

  const preStart = computeNextVersion("1.3.0", [], { bump: "prerelease" });
  if (!preStart.shouldPrepare || preStart.nextVersion !== "1.3.1-rc.1" || !preStart.isPrerelease) {
    throw new Error(`Expected prerelease start 1.3.1-rc.1, got ${JSON.stringify(preStart)}`);
  }
  const preNext = computeNextVersion("1.3.1-rc.1", [], { bump: "prerelease" });
  if (!preNext.shouldPrepare || preNext.nextVersion !== "1.3.1-rc.2" || !preNext.isPrerelease) {
    throw new Error(`Expected prerelease increment 1.3.1-rc.2, got ${JSON.stringify(preNext)}`);
  }

  const explicitPlan = computeNextVersion("1.3.0", [], { version: "v1.5.0" });
  if (!explicitPlan.shouldPrepare || explicitPlan.nextVersion !== "1.5.0") {
    throw new Error(`Expected explicit version 1.5.0, got ${JSON.stringify(explicitPlan)}`);
  }

  let downgradeThrew = false;
  try {
    computeNextVersion("1.3.0", [], { version: "1.2.0" });
  } catch {
    downgradeThrew = true;
  }
  if (!downgradeThrew) {
    throw new Error("Expected explicit downgrade version to throw");
  }

  const botIgnored = computeNextVersion("1.3.0", [
    { author: "github-actions[bot]", subject: "feat(release): automated", body: "", files: ["scripts/release-helper.mjs"] },
  ]);
  if (botIgnored.shouldPrepare) {
    throw new Error("Expected bot author commit to be ignored");
  }

  // Git log parser
  const parsedLog = parseGitLogOutput(
    "\x1eabc123\x1fRicardo\x1ffeat(eval): add test\x1fline1\nline2\x1fskills/engineering/verify/SKILL.md\nREADME.md\n",
  );
  if (parsedLog.length !== 1 || parsedLog[0].files.length !== 2 || parsedLog[0].sha !== "abc123") {
    throw new Error(`Unexpected git log parse: ${JSON.stringify(parsedLog)}`);
  }

  // Changelog extraction & rendering (including folding hand-written ## [Unreleased] bullets)
  const sampleChangelog = [
    "# Changelog",
    "",
    "## [Unreleased]",
    "",
    "### Added",
    "- Hand-written feature note",
    "",
    "### Security",
    "- Hardened token check",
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

  const rendered = renderChangelog(sampleChangelog, "1.2.0", "2026-12-31", toolingFeatPatch.entries);
  if (!rendered.includes("## [Unreleased]\n\n## [1.2.0] - 2026-12-31")) {
    throw new Error(`Expected empty Unreleased heading before 1.2.0, got:\n${rendered}`);
  }
  if (
    !rendered.includes("- Hand-written feature note") ||
    !rendered.includes("- **scripts**: add release plan mode") ||
    !rendered.includes("- **ci**: handle empty output") ||
    !rendered.includes("### Security\n- Hardened token check") ||
    !rendered.includes("## [1.1.0] - 2026-12-15")
  ) {
    throw new Error(`Unexpected rendered changelog:\n${rendered}`);
  }

  let dupThrew = false;
  try {
    renderChangelog(sampleChangelog, "1.1.0", "2026-12-31", []);
  } catch {
    dupThrew = true;
  }
  if (!dupThrew) {
    throw new Error("Expected renderChangelog to reject duplicate version heading");
  }

  console.log(
    "✅ release-helper self-test passed (SemVer ordering, bump rules, skills-path sensitivity, changelog folding, and guards verified).",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) {
    runSelfTest();
  } else if (args.includes("--check")) {
    runCheck();
  } else if (args.includes("--plan")) {
    runPlan(args);
  } else if (args.includes("--prepare")) {
    runPrepare(args);
  } else if (args[0] === "--notes") {
    runNotes(args[1]);
  } else {
    console.error(
      "Usage: release-helper.mjs [--check | --plan | --prepare | --notes <version> | --self-test] [--bump <auto|patch|minor|major|prerelease>] [--version <semver>] [--date YYYY-MM-DD]",
    );
    process.exit(1);
  }
}
