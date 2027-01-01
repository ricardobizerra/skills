---
name: feature-development
description: Implement a new user-visible capability end-to-end across database schema, backend domain logic, API/GraphQL codegen, frontend UI, automated tests, and domain documentation/ADRs using the staged atomic commit pipeline and pre-promotion verification gates. Make sure to use this skill whenever building a new feature, endpoint, UI flow, or multi-layer capability.
---

# End-to-End Feature Development Workflow

## Purpose

Deliver new capabilities across one or more architectural layers while keeping domain vocabulary (`GLOSSARY.md`), database schemas, backend services, generated API/client types, frontend UI, automated tests, and documentation synchronized at every commit boundary.

---

## 1. Pre-Flight & Domain Alignment

### Step 0: Pre-Flight Branch Gate ([`/git-branching`](../git-branching/SKILL.md))
Before modifying any file, follow [`/git-branching`](../git-branching/SKILL.md) to run the Repository State Gate, Clean Working Tree Gate, worktree isolation (`wt`) check, cut `feature/<topic>` from verified local `<trunk>`, and honor `docs/agents/issue-tracker.md` (when present) for create-if-missing, thread-linking, and `In Progress` issue transitions.

### Step 1: Domain Vocabulary, Standards & Optional Plan Review
1. Read `GLOSSARY.md` (or `GLOSSARY-MAP.md` per `docs/agents/domain.md`) and relevant `docs/adr/` records so new models, endpoints, and UI labels use canonical ubiquitous language.
2. Read `CODING_STANDARDS.md`, `REVIEW.md` (from `origin/<trunk>`), `docs/agents/stack.md` / `docs/agents/commit-pipeline.md` (routing Docker commands through `wt` when `.worktree.json` is present), and optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` if present.
3. **Pre-Execution Plan Review** (recommended for High-Risk or multi-layer features): Run [`/code-review`](../code-review/SKILL.md) in **Mode 1 (Plan Review)** before writing code to catch Protected Path edits, missing guards, or scope drift early.

---

## 2. Layered Implementation (Dependency Order)

Build and validate the feature in dependency order (skipping any layer not touched by the feature), running all container commands through `docs/agents/stack.md` (`wt` in secondary worktrees):

1. **Database Schema & Backend Domain**:
   - Evolve schema and inspect SQL migrations via [`/database-migration`](../database-migration/SKILL.md).
   - **Test-First Path (Domain Logic)**: For non-trivial domain/business logic, pure calculations, and service invariants, write a failing unit/integration spec first, run it to confirm it fails for the expected reason ([`/testing`](../testing/SKILL.md) **"Check the Check"**), implement the minimal code to pass, and refactor while green. Do not force TDD for pure UI layout/styling tweaks or generated artifacts.
   - Implement domain logic with proper auth/authz guards and transactions.
2. **Backend Generated Artifacts** (if applicable):
   - Regenerate ORM clients and API/GraphQL schemas via [`/graphql-codegen`](../graphql-codegen/SKILL.md) with zero manual edits.
3. **Frontend UI, State & Client Operations** (if applicable):
   - Implement UI components, routes, client operations, unit specs, and E2E specs (`retries: 0`, zero sleeps) via [`/testing`](../testing/SKILL.md).
4. **Frontend Generated Client Types** (if applicable):
   - Regenerate client types and run frontend typecheck via [`/graphql-codegen`](../graphql-codegen/SKILL.md).
5. **Documentation, Glossary & ADRs**:
   - Update `GLOSSARY.md` / `docs/adr/` and verify links via [`/documentation-update`](../documentation-update/SKILL.md).

### Mid-Flight Reflection Checkpoint

Pause for a 3–4 bullet check (distinct from an end-of-session `retro`) **before a large multi-file refactor** or **after hitting an unexpected blocker**:
- **Assumptions vs. facts**: What is confirmed by code/output vs. assumed?
- **Scope drift**: Is the implementation growing beyond the feature contract?
- **Simpler path**: Is there a smaller design at the owning layer?
- **Next concrete step**: One minimal move to unblock or proceed.

---

## 3. Verify → Commit → Cold Review → Ship

1. **Pre-Commit Verification**: Run [`/verify`](../verify/SKILL.md) across the clean working changes (preflight hooks, static gates, unit/integration suites, worktree DB/ORM + smoke probes, zero-retry E2E suite).
2. **Staged Atomic Commits**: Stage and commit layer-by-layer via [`/conventional-commits`](../conventional-commits/SKILL.md) (never `git commit --no-verify`).
3. **Cold Code Review**: Run [`/code-review`](../code-review/SKILL.md) in **Mode 2 (Cold Code Review)** against `origin/<trunk>` as the distinct final step.
4. **In-Flight Sync & Ship**: If `origin/<trunk>` advanced, follow [`/git-branching`](../git-branching/SKILL.md) (`--no-rebase` sync + re-verify), push, and format the PR via [`/pr`](../pr/SKILL.md).
