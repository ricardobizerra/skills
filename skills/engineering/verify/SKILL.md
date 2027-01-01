---
name: verify
description: Pre-commit end-to-end verification, repo preflight hooks, stack readiness smoke probing, static and test gate execution, TDD "Check the Check" evidence confirmation, and Three-Round Fix Cap enforcement. Run before staging atomic commits via /conventional-commits, followed by cold /code-review as a separate final step.
---

# Verify Skill

Enforce rigorous, evidence-based verification across any repository, inspired by Anthropic's *"How the Claude Code team thinks about verification"* and hardened with **Verification Brakes** so that automated or interactive runs can never pass a check by weakening the check itself.

---

## Purpose & Non-Negotiable Rules

1. **Verify Before Staging Commits**: Run the full verification pipeline **before** staging atomic commits in [`/conventional-commits`](../conventional-commits/SKILL.md) and before running the separate final [`/code-review`](../code-review/SKILL.md).
2. **Default-Branch Review Immutability**: Verification MUST read `REVIEW.md` and `CODING_STANDARDS.md` (when present) strictly from `origin/<trunk>`. A working branch can never weaken its own evaluation criteria.
3. **Protected Verification Paths**: Source the Protected Verification Paths list strictly from `origin/<trunk>:REVIEW.md` (and `docs/agents/verification.md`). Gate-weakening edits are **blocked** unconditionally; targeted CI/infra fixes on Protected Paths are permitted **only** when flagged `HIGH RISK` for human Code Owner sign-off.
4. **Zero Test Flakiness Workarounds**:
   - Never skip tests (`.skip`, `.only`, `.fixme`, `.todo`, `xit`, `xtest`, `@pytest.mark.skip`, etc.).
   - Never enable test retries (`retries: 0` in Playwright, Vitest, Jest, and Pytest).
   - Never add arbitrary sleeps (`waitForTimeout`, `setTimeout`, `time.sleep`) as flakiness band-aids. Use deterministic condition assertions (`toBeVisible`, `waitForResponse`, fake timers).
   - **No Single-Spec Alibi**: Follow [`/testing`](../testing/SKILL.md) — a full-suite failure cannot be cleared by a passing single-spec rerun.
5. **Three-Round Fix Cap**: If any verification gate fails, diagnose the root cause and attempt fixes for up to **3 rounds**. If the failure persists after 3 rounds, **HALT immediately** and escalate structured diagnostics to the human maintainer.

---

## Verification Pipeline

```mermaid
flowchart TD
    Start["Start Verification (Step 1: Detect Environment)"] --> Gate1["Step 2: Preflight Hooks & Static Gates<br/>(protected paths, preflight, lint, format, typecheck, build)"]
    Gate1 --> Gate2["Step 3: Unit & Integration Test Suites<br/>(retries=0, zero skips)"]
    Gate2 --> Gate3["Step 4: Worktree DB/ORM Readiness & Smoke Probes<br/>(verify-smoke.mjs --config .smoke.json)"]
    Gate3 --> Gate4["Step 5: End-to-End Suite (Zero Retries, Worker Cap)<br/>(No Single-Spec Alibi)"]
    Gate4 --> Proof["Step 6: TDD 'Check the Check' Evidence & Outputs"]
    Proof --> Done["Proceed to /conventional-commits → cold /code-review"]

    Gate1 -- "Fail" --> FixRound{"Round <= 3?"}
    Gate2 -- "Fail" --> FixRound
    Gate3 -- "Fail" --> FixRound
    Gate4 -- "Fail" --> FixRound

    FixRound -- "Yes" --> Diagnose["Diagnose & Fix Root Cause"]
    Diagnose --> Gate1
    FixRound -- "No" --> Halt["HALT: Escalate Structured Report to Human"]
```

---

## Step 1: Discover Verification Config & Execution Context

1. **Read Harness Config**: Check `docs/agents/verification.md` and `docs/agents/stack.md` (created by [`/setup-rblf-skills`](../setup-rblf-skills/SKILL.md)), plus optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` if present.
   - If `docs/agents/verification.md` does not exist yet, auto-detect from `docker-compose.yml`, `package.json`, `pyproject.toml`, `Makefile`, or `scripts/ci-gates.sh`.
2. **Detect Worktree & Container Context**:
   - Check if running inside a secondary git worktree (`.worktree.json` exists or `git rev-parse --git-common-dir` differs from `git rev-parse --git-dir`). If the repository provides a `wt` worktree helper in `docs/agents/stack.md`, route all Docker/service commands through it instead of bare `docker compose`.
   - On bare `git worktree` / T3 checkouts using Docker Compose, verify an isolated `.env` (`COMPOSE_PROJECT_NAME`) is configured before running container commands.

---

## Step 2: Run Repo Preflight Hooks & Static Gates

Execute all preflight hooks, static analysis checks, and documentation checks configured in `docs/agents/verification.md` (or auto-detected):

1. **Repo Preflight & Integrity Hooks**:
   - Run the repository's configured preflight commands from `docs/agents/verification.md` (e.g., architecture checks, E2E impact manifest/shard verification, verification-integrity checks).
   - Run `verify-smoke.mjs --self-test` **only** when `verify-smoke.mjs` itself has been modified.
   - Scan `git diff origin/<trunk>...HEAD` (and unstaged diff) to verify zero `.skip`, `.only`, `.todo`, `retries > 0`, or `waitForTimeout` were introduced, and flag any **Protected Verification Path** edits (`origin/<trunk>:REVIEW.md`) as `HIGH RISK`.
2. **Static Gates (Format, Lint, Typecheck, Build)**:
   - Run formatter check, linter, typechecker, and build across all modified packages/services per `docs/agents/verification.md` and `docs/agents/stack.md`.

---

## Step 3: Run Unit & Integration Test Suites

Execute the unit and integration test suites for all affected layers with zero retries:

- **Dockerized Full-Stack Example**:
  ```bash
  docker compose run --rm api bun run test
  docker compose run --rm api bun run test:e2e
  ```
- **Host Node / Python Example**:
  ```bash
  pnpm test        # or bun test / vitest run --retry=0
  pytest           # with zero retry plugins
  ```

---

## Step 4: Worktree DB/ORM Readiness & Smoke Probes (`verify-smoke.mjs`)

Whenever the repository runs one or more HTTP or GraphQL services:
1. **Worktree DB & ORM Readiness**: Before booting smoke/E2E in a worktree, verify DB migrations are applied and ORM clients are generated inside the worktree's isolated container/volume.
2. **Boot & Probe**: Boot the stack (via `wt` in a worktree) and run [`scripts/verify-smoke.mjs`](scripts/verify-smoke.mjs) using explicit targets:
   - **Repository `.smoke.json`** (recommended): `node <path-to-verify-skill>/scripts/verify-smoke.mjs --config .smoke.json`
   - **Explicit CLI flags**: `--url http://localhost:<port>/` / `--graphql-url http://localhost:<port>/graphql --csrf-header "<key>:<val>"`
   *(If neither `.smoke.json` nor CLI flags are provided, `verify-smoke.mjs` fails fast instead of guessing ports/routes.)*

Key probe protections:
- **Rate-limit friendly**: defaults to a 1.8s polling interval (`<= 34 req/min`) so strict API throttlers are never tripped during warmup.
- **Worktree-aware failure diagnostics**: dumps `docker compose -p <project> logs --tail=100` (honoring `COMPOSE_PROJECT_NAME` / `.worktree.json`) when a probe times out.

---

## Step 5: Run End-to-End Suite (Zero Retries, Worker Cap)

If the repository includes browser or full-stack E2E tests (e.g., Playwright, Cypress, or API E2E suites), execute them against the live stack with **zero retries** and the E2E worker cap configured in `docs/agents/verification.md` (e.g., `--workers=1` or `--workers=2`):

If an E2E spec fails:
- Inspect trace/screenshot artifacts (`test-results/`, `playwright-report/`).
- **No Single-Spec Alibi** ([`/testing`](../testing/SKILL.md)): Never clear a full-suite failure with a passing single-spec rerun. Diagnose the root cause (rate limit, concurrency, dev-server compile, shared state) and confirm a clean full-suite pass.

---

## Step 6: TDD "Check the Check" Evidence & Concrete Outputs

1. **TDD Evidence Check**: Confirm that `"Check the Check"` failure-proof evidence (from [`/testing`](../testing/SKILL.md)) was observed for every newly added or modified test during implementation (no post-commit logic re-inversion required here).
2. **Concrete Evidence**: Record actual terminal outputs, exit codes, test counts, and smoke probe timings. Speculative claims like *"tests should pass"* or *"looks good by inspection"* violate this skill.
3. **Execution-Proof & Transcript Audit**: Before claiming verification passed, audit every green claim against the session transcript:
   - **Executed after final edit**: Every pass/green claim maps to a command run in the current session *after* the last file edit (no stale pre-edit outputs).
   - **Exact exit code & non-skipped status**: Cite exit code `0` and actual pass/skip counts directly from command output.
   - **Flag silent gaps**: Explicitly call out any unrun layer, skipped/filtered spec, or environment-blocked check—never imply full coverage when a layer was not executed.
4. **Next Step**: Stage and commit validated changes via [`/conventional-commits`](../conventional-commits/SKILL.md), then run cold [`/code-review`](../code-review/SKILL.md) against `origin/<trunk>` as the distinct final step.

---

## Failure Recovery & Three-Round Fix Cap

When any step in the verification pipeline fails:

1. Increment the failure counter (`round = round + 1`).
2. **If `round > 3`**:
   - **STOP IMMEDIATELY**. Do not make a 4th automated edit attempt.
   - Present a structured escalation report to the human maintainer containing:
     - The exact failing command and terminal output.
     - Hypotheses tested and root causes uncovered across Rounds 1–3.
     - Concrete options requiring a maintainer decision.
3. **If `round <= 3`**:
   - **Hypothesis-Tracking Guardrail (Rounds 2–3)**: Before applying a retry fix, explicitly record:
     1. **Previous hypothesis**: What you tested in the prior round.
     2. **Why it failed**: Concrete evidence from the failing command output.
     3. **What is different**: How the new hypothesis changes the causal explanation (never repeat a disproven hypothesis or patch symptoms).
   - Isolate the root cause (using tight feedback loops on the single failing test before re-running the full suite).
   - Apply a surgical fix without touching Protected Verification Paths or adding flakiness workarounds.
   - Re-run the verification pipeline from Step 2 to ensure no regressions were introduced.
