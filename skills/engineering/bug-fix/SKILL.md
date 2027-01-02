---
name: bug-fix
description: Diagnose defects through a tight reproduction feedback loop, write a failing regression spec first, apply a surgical root-cause fix without scope creep, synchronize generated artifacts and docs, and validate through staged atomic commits and full verification. Make sure to use this skill whenever investigating or fixing a bug, regression, error report, or broken behavior.
---

# Bug Fix Workflow Skill

## Purpose

Resolve defects with **minimal blast radius** and **permanent regression protection**. Every bug fix follows a strict sequence: pre-flight branch gate → failing reproduction spec (tight feedback loop) → surgical root-cause fix → artifact/doc alignment → staged atomic commits → full verification.

---

## Execution Steps

### Step 0: Pre-Flight Branch Verification ([`/git-branching`](../git-branching/SKILL.md))

Before editing any file, follow [`/git-branching`](../git-branching/SKILL.md) to run the Repository State Gate, Clean Working Tree Gate, worktree isolation (`wt`) check, cut `fix/<topic>` from verified local `<trunk>`, and honor `docs/agents/issue-tracker.md` (when present) for create-if-missing, thread-linking, and `In Progress` issue transitions. Read optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` if present. For High-Risk or CI/infra fixes, run [`/code-review`](../code-review/SKILL.md) in **Mode 1 (Plan Review)** first.

### Step 1: Establish a Tight Feedback Loop & Failing Reproduction Spec ([`/testing`](../testing/SKILL.md))

Never guess at a fix or edit production code before you can reliably reproduce the defect:
1. Isolate the fault to its owning layer (database/schema, backend domain service, API resolver/controller, client cache/state, or UI component).
2. Write a **focused reproduction test** (unit, integration, or Playwright E2E spec) that exercises the exact broken scenario.
3. Run **only** that focused spec (using `wt` / container-relative paths per `docs/agents/stack.md` and [`/testing`](../testing/SKILL.md)) and confirm it **fails on the exact bug** (TDD **"Check the Check"** upfront).
   - If diagnosing a full-suite E2E or CI failure, never dismiss it as a "transient flake" or clear it with a single-spec rerun (**No Single-Spec Alibi** in [`/testing`](../testing/SKILL.md)).
   - If the bug cannot be reproduced in a test yet, add minimal diagnostic instrumentation to confirm the root cause—never stack speculative "maybe this fixes it" edits on top of each other.

### Step 2: Apply a Surgical Root-Cause Fix

1. Fix the root cause at the owning module boundary—do not paper over symptoms at call sites.
   - **Targeted CI/Infra Fixes**: If the root cause is a broken CI workflow or verification script on a **Protected Verification Path** (`origin/<trunk>:REVIEW.md`), you may apply a targeted fix (never weaken the gate) and flag the PR as **`HIGH RISK`** for human Code Owner sign-off.
2. **Restraint & Scope Discipline**:
   - Keep the diff strictly scoped to the defect. Do **not** bundle unrelated formatting cleanups, renames, or opportunistic refactors into a `fix/` branch.
   - If you uncover an unrelated bug while investigating, leave it out of this diff and note it separately for the user or issue tracker.
3. **Data-Level Defect Check**:
   - Ask: *"Did this bug corrupt or mis-seed existing database rows?"* If so, check whether a data-repair migration or seeder update is required via [`/database-migration`](../database-migration/SKILL.md).
4. Re-run the focused reproduction spec from Step 1 and confirm it now **passes**.
5. **Retry Hypothesis Guardrail (Three-Round Fix Cap)**: If the fix fails and you enter Round 2 or 3 (per [`/verify`](../verify/SKILL.md)), explicitly record before editing again:
   - **Previous hypothesis**: What the last attempt tested.
   - **Why it failed**: Concrete evidence from the output.
   - **What is different**: Why the new hypothesis addresses a different root cause (never repeat a disproven guess or patch symptoms).
   Halt and escalate to the human maintainer immediately after Round 3.

### Mid-Flight Reflection Checkpoint

Pause for a 3–4 bullet check (distinct from an end-of-session `retro`) **before a large multi-file refactor** or **after hitting an unexpected blocker**:
- **Assumptions vs. facts**: What is proven by code/output vs. assumed?
- **Scope drift**: Is the diff expanding beyond the defect boundary?
- **Simpler root-cause path**: Is there a smaller fix at the owning layer?
- **Next concrete step**: One minimal action to confirm or unblock.

### Step 3: Synchronize Generated Artifacts & Documentation

1. **Schema / Codegen Alignment**:
   - If the fix modified database models, API inputs/types, or frontend GraphQL documents, run [`/database-migration`](../database-migration/SKILL.md) and/or [`/graphql-codegen`](../graphql-codegen/SKILL.md) so generated files stay 100% synchronized.
2. **Documentation Alignment**:
   - If the fix corrects a previously misdocumented contract, command, or domain invariant, update the relevant documentation via [`/documentation-update`](../documentation-update/SKILL.md).

### Step 4: Verify → Commit → Cold Review → Ship

1. **Pre-Commit Verification**: Run [`/verify`](../verify/SKILL.md) (preflight hooks, static gates, unit/integration, worktree DB/ORM + smoke probes, zero-retry E2E).
2. **Staged Atomic Commits**: Stage and commit the fix and any regenerated artifacts/docs via [`/conventional-commits`](../conventional-commits/SKILL.md) (never `git commit --no-verify`).
3. **Cold Code Review**: Run [`/code-review`](../code-review/SKILL.md) in **Mode 2 (Cold Code Review)** against `origin/<trunk>` as the distinct final step.
4. **Sync & Ship**: If `origin/<trunk>` advanced, follow [`/git-branching`](../git-branching/SKILL.md) (`--no-rebase` sync + re-verify), push, and format the PR via [`/pr`](../pr/SKILL.md).
