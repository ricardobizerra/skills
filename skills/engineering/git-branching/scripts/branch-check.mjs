#!/usr/bin/env node
/**
 * Read-only preflight checker for /git-branching (Step 0 + Step 3 assertions).
 *
 * Usage:
 *   node skills/engineering/git-branching/scripts/branch-check.mjs \
 *     [--trunk main] \
 *     [--allow-automated agent/skills-update,chore/dependency-security-updates] \
 *     [--assert-base] \
 *     [--json]
 *
 *   node skills/engineering/git-branching/scripts/branch-check.mjs --self-test
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ALLOWED_PREFIXES = [
  "feature/",
  "fix/",
  "chore/",
  "refactor/",
  "docs/",
  "test/",
  "perf/",
];

const IN_PROGRESS_MARKERS = [
  ["rebase-merge", "rebase"],
  ["rebase-apply", "rebase"],
  ["MERGE_HEAD", "merge"],
  ["CHERRY_PICK_HEAD", "cherry-pick"],
  ["REVERT_HEAD", "revert"],
  ["BISECT_LOG", "bisect"],
];

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function checkRepoState({
  cwd = process.cwd(),
  trunk = "main",
  allowedAutomated = [],
  assertBase = false,
} = {}) {
  const issues = [];
  const gitDir = path.resolve(cwd, git(["rev-parse", "--git-dir"], cwd));
  const commonDir = path.resolve(cwd, git(["rev-parse", "--git-common-dir"], cwd));
  const isWorktree = gitDir !== commonDir;

  // Step 0.1: Active git state machines
  const activeOps = IN_PROGRESS_MARKERS
    .filter(([file]) => fs.existsSync(path.join(gitDir, file)))
    .map(([, label]) => label);
  if (activeOps.length > 0) {
    issues.push({
      code: "IN_PROGRESS_OP",
      message: `Active git operation: ${[...new Set(activeOps)].join(", ")}`,
    });
  }

  // Step 0.1: Detached HEAD
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (!branch || branch === "HEAD") {
    issues.push({
      code: "DETACHED_HEAD",
      message: "HEAD is detached",
    });
    return { ok: false, branch: null, trunk, isWorktree, issues };
  }

  // Step 1 / Taxonomy: Trunk vs. canonical topic branch vs. whitelisted automated branch
  const isTrunk = branch === trunk;
  const isAutomated = allowedAutomated.includes(branch);
  const hasAllowedPrefix = ALLOWED_PREFIXES.some((prefix) => branch.startsWith(prefix));
  if (!isTrunk && !isAutomated && !hasAllowedPrefix) {
    issues.push({
      code: "NON_CANONICAL_BRANCH",
      message: `Branch "${branch}" must use one of: ${ALLOWED_PREFIXES.join(", ")}`,
    });
  }

  // Step 3.2: Topic branch must never track <trunk>
  if (!isTrunk) {
    let upstream = null;
    try {
      upstream = git(["rev-parse", "--abbrev-ref", `${branch}@{upstream}`], cwd);
    } catch {
      // No upstream configured -> expected for newly cut topic branches
    }
    if (upstream && (upstream === `origin/${trunk}` || upstream === trunk)) {
      issues.push({
        code: "TRACKS_TRUNK",
        message: `Branch "${branch}" tracks "${upstream}". Run: git branch --unset-upstream`,
      });
    }
  }

  // Optional Step 3.2: Verify HEAD == origin/<trunk>
  if (assertBase && !isTrunk) {
    let trunkSha = null;
    try {
      trunkSha = git(["rev-parse", `origin/${trunk}`], cwd);
    } catch {
      issues.push({
        code: "MISSING_ORIGIN_TRUNK",
        message: `Ref "origin/${trunk}" not found. Run: git fetch origin ${trunk}`,
      });
    }
    if (trunkSha) {
      const headSha = git(["rev-parse", "HEAD"], cwd);
      if (headSha !== trunkSha) {
        issues.push({
          code: "BASE_MISMATCH",
          message: `HEAD (${headSha.slice(0, 7)}) != origin/${trunk} (${trunkSha.slice(0, 7)})`,
        });
      }
    }
  }

  return { ok: issues.length === 0, branch, trunk, isWorktree, issues };
}

function runSelfTest() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "branch-check-selftest-"));
  const repoDir = path.join(tmpRoot, "repo");
  const bareDir = path.join(tmpRoot, "origin.git");

  try {
    fs.mkdirSync(repoDir, { recursive: true });
    git(["init", "--bare", bareDir], tmpRoot);
    git(["init", "-b", "main"], repoDir);
    git(["config", "user.email", "test@example.com"], repoDir);
    git(["config", "user.name", "Test User"], repoDir);

    fs.writeFileSync(path.join(repoDir, "README.md"), "# demo\n", "utf8");
    git(["add", "README.md"], repoDir);
    git(["commit", "-m", "chore: initial"], repoDir);
    git(["remote", "add", "origin", bareDir], repoDir);
    git(["push", "-u", "origin", "main"], repoDir);

    // 1. Trunk itself passes
    const onTrunk = checkRepoState({ cwd: repoDir, trunk: "main" });
    assert.equal(onTrunk.ok, true, "main branch should pass");

    // 2. Canonical topic branch with no upstream passes (including --assert-base)
    git(["checkout", "-b", "feature/demo", "main"], repoDir);
    const onFeature = checkRepoState({ cwd: repoDir, trunk: "main", assertBase: true });
    assert.equal(onFeature.ok, true, "canonical feature/ branch with no upstream should pass");

    // 3. Base mismatch fails when --assert-base is set
    fs.writeFileSync(path.join(repoDir, "a.txt"), "hi\n", "utf8");
    git(["add", "a.txt"], repoDir);
    git(["commit", "-m", "feat: add a"], repoDir);
    const baseMismatch = checkRepoState({ cwd: repoDir, trunk: "main", assertBase: true });
    assert.equal(baseMismatch.ok, false, "moved HEAD must fail --assert-base");
    assert.equal(
      baseMismatch.issues.some((i) => i.code === "BASE_MISMATCH"),
      true,
      "expected BASE_MISMATCH issue",
    );

    // 4. Topic branch tracking origin/main fails TRACKS_TRUNK
    git(["checkout", "-b", "fix/bad-track", "origin/main"], repoDir);
    const badTrack = checkRepoState({ cwd: repoDir, trunk: "main" });
    assert.equal(badTrack.ok, false, "topic branch tracking origin/main must fail");
    assert.equal(
      badTrack.issues.some((i) => i.code === "TRACKS_TRUNK"),
      true,
      "expected TRACKS_TRUNK issue",
    );
    git(["branch", "--unset-upstream"], repoDir);

    // 5. Non-canonical prefix fails unless whitelisted
    git(["checkout", "-b", "wip/scratch", "main"], repoDir);
    const badPrefix = checkRepoState({ cwd: repoDir, trunk: "main" });
    assert.equal(badPrefix.ok, false, "wip/ prefix must fail");
    assert.equal(
      badPrefix.issues.some((i) => i.code === "NON_CANONICAL_BRANCH"),
      true,
      "expected NON_CANONICAL_BRANCH issue",
    );

    const whitelisted = checkRepoState({
      cwd: repoDir,
      trunk: "main",
      allowedAutomated: ["wip/scratch"],
    });
    assert.equal(whitelisted.ok, true, "whitelisted automated branch should pass");

    // 6. Active MERGE_HEAD marker fails IN_PROGRESS_OP
    git(["checkout", "feature/demo"], repoDir);
    const mergeHead = path.join(repoDir, ".git", "MERGE_HEAD");
    fs.writeFileSync(mergeHead, "0000000000000000000000000000000000000000\n", "utf8");
    const inMerge = checkRepoState({ cwd: repoDir, trunk: "main" });
    fs.unlinkSync(mergeHead);
    assert.equal(inMerge.ok, false, "active MERGE_HEAD must fail");
    assert.equal(
      inMerge.issues.some((i) => i.code === "IN_PROGRESS_OP"),
      true,
      "expected IN_PROGRESS_OP issue",
    );

    // 7. Detached HEAD fails DETACHED_HEAD
    git(["checkout", "--detach", "HEAD"], repoDir);
    const detached = checkRepoState({ cwd: repoDir, trunk: "main" });
    assert.equal(detached.ok, false, "detached HEAD must fail");
    assert.equal(
      detached.issues.some((i) => i.code === "DETACHED_HEAD"),
      true,
      "expected DETACHED_HEAD issue",
    );

    console.log("PASS  branch-check.mjs self-test passed (trunk, canonical, base, tracking, prefix, whitelist, merge-head, detached)");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["self-test"]) {
    runSelfTest();
    return;
  }

  const trunk = typeof args.trunk === "string" ? args.trunk : "main";
  const allowedAutomated =
    typeof args["allow-automated"] === "string"
      ? args["allow-automated"]
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

  const result = checkRepoState({
    cwd: process.cwd(),
    trunk,
    allowedAutomated,
    assertBase: Boolean(args["assert-base"]),
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `PASS  branch="${result.branch}" trunk="${result.trunk}" worktree=${result.isWorktree}`,
    );
  } else {
    console.error(`FAIL  branch="${result.branch ?? "HEAD"}" trunk="${result.trunk}"`);
    for (const issue of result.issues) {
      console.error(` - [${issue.code}] ${issue.message}`);
    }
  }

  if (!result.ok) {
    process.exit(1);
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`ERROR  ${err.message}`);
    process.exit(1);
  }
}
