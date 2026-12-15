# Stack Adapter: Dockerized Full-Stack (API + Web + ORM + Codegen)

Loaded lazily by `/setup-rblf-skills` when `docker-compose.yml` (or `compose.yaml`) is present alongside backend (`api/`), frontend (`web/`), ORM (Prisma/Drizzle/TypeORM), or GraphQL/OpenAPI codegen signals.

---

## 1. Template for `docs/agents/stack.md`

```markdown
# Stack & Execution Environment

## Execution Runner
- **Mode**: Dockerized (`docker compose`)
- **Rule**: Always run build, test, migration, and codegen commands inside Docker containers from the repository root.
- **Worktree (`wt`) Contract**: If `.worktree.json` is present or a worktree helper script exists (`<wt-runner>`, e.g., `<pkg-manager> run wt`), route service execution through it instead of bare `docker compose`. On bare `git worktree` / T3 checkouts, ensure an isolated `.env` (`COMPOSE_PROJECT_NAME`) exists before running containers, and verify DB migrations + ORM client generation are current before smoke/E2E.

## Service & Tooling Matrix
- **Backend Service (`<backend-service>`)**: `docker compose run --rm <backend-service> <command>`
- **Frontend Service (`<frontend-service>`)**: `docker compose run --rm <frontend-service> <command>`
- **E2E Service (`<e2e-service>`)**: `docker compose --profile e2e run --rm --no-deps -e CI=true <e2e-service> <command>`
- **Infrastructure**: `docker compose up -d <db-service> <cache-service>`

## Schema & Codegen Commands
- **Database Migration (Dev)**: `<docker-exec> <migrate-dev-cmd>`
- **Backend Artifact Codegen**: `<docker-exec> <backend-generate-cmd>`
- **Frontend GraphQL/API Codegen**: `<docker-exec> <frontend-codegen-cmd>`
- **Generated Paths (Never Hand-Edit)**:
  - `<path-to-generated-orm-client>`
  - `<path-to-generated-schema>`
  - `<path-to-generated-frontend-types>`
```

*(Populate `<pkg-manager>`, `<wt-runner>`, service names, and script names from the target repository's `package.json` / `docker-compose.yml`.)*

---

## 2. Template for `docs/agents/commit-pipeline.md`

```markdown
# Staged Atomic Commit Pipeline

Multi-layer changes must never be bundled into a single commit. Stage, validate, and commit sequentially across these 5 stages (skipping any stage that has no modified files):

| Stage | Scope & Files | Commit Prefix Example | Pre-Commit Validation Gate |
| :--- | :--- | :--- | :--- |
| **Stage 1: Backend Logic & Schema** | `<backend-src>/**`, `<orm-schema>/**` (excluding generated dirs) | `feat(api/<domain>): ...` or `fix(api/<domain>): ...` | `<backend-test-cmd>` (plus `<migrate-dev-cmd>` if schema changed) |
| **Stage 2: Backend Generated Artifacts** | `<generated-orm-client>/**`, `<generated-schema>` | `chore(api): update generated schema and client artifacts` | `<backend-generate-cmd>` |
| **Stage 3: Frontend UI & Operations** | `<frontend-src>/**` (excluding generated dirs) | `feat(web/<domain>): ...` or `fix(web/<domain>): ...` | `<frontend-format-lint-typecheck-cmd>` |
| **Stage 4: Frontend Generated Artifacts** | `<generated-frontend-types>/**` | `chore(web): update generated client types` | `<frontend-codegen-cmd> && <frontend-typecheck-cmd>` |
| **Stage 5: Documentation & ADRs** | `docs/**`, `GLOSSARY.md`, `AGENTS.md`, `.agents/**` | `docs(adr): ...` or `docs: ...` | `<doc-link-check-cmd>` |
```

---

## 3. Template for `docs/agents/verification.md`

```markdown
# Verification & Review Governance

## Verification Gates (`/verify`)
1. **Preflight Hooks**: `<arch-check-cmd>`, `<verification-integrity-cmd>`, `<e2e-impact-manifest-cmd>` (if present in repo)
2. **Static Gates**: `<backend-lint-typecheck-cmd>` and `<frontend-lint-typecheck-format-cmd>`
3. **Backend Unit & Integration Suite**: `<backend-unit-integration-cmd>`
4. **Stack Readiness & Smoke Probe**:
   - Boot stack (via `wt` in worktrees): `<stack-up-cmd>`
   - Probe (configured via `.smoke.json`): `node <path-to-verify-skill>/scripts/verify-smoke.mjs --config .smoke.json`
5. **End-to-End Browser Suite (Zero Retries)**:
   - Worker cap: `<--workers=1 | --workers=2>`
   - Command: `<e2e-cmd --retries=0>`

## Immutable Default-Branch Review Policy (`/code-review`)
- **Default Branch**: `origin/<trunk>` (default `origin/main`)
- **Immutable Standards Files**: Load `REVIEW.md` and `CODING_STANDARDS.md` via `git show origin/<trunk>:<file>` when present.
- **Protected Verification Paths**: Defined in `origin/<trunk>:REVIEW.md` (CI workflows, `.githooks/**`, linter/typechecker/test configs, `docker-compose.yml`, `**/Dockerfile*`, core governance skills). Targeted CI/infra fixes require an explicit `HIGH RISK` flag and human Code Owner sign-off.
- **Zero-Flakiness Rules**: `retries: 0`, zero `.skip`/`.only`/`.todo`, zero arbitrary `sleep`/`waitForTimeout`, **No Single-Spec Alibi** on full-suite failures, TDD "Check the Check" in `/testing`, and a strict **3-Round Fix Cap**.
```

---

## 4. Template for `docs/agents/git-workflow.md`

```markdown
# Git Workflow & Branching Topology

- **Trunk Branch**: `main` (never edit, commit, or push directly on `main`, except the enumerated production hotfix cherry-pick from a release tag).
- **Promotion Topology**: `single-trunk` (default: `<prefix>/<slug>` → `main` PR; set to `two-branch` only if opting into a `develop` lane).
- **Allowed Automated Branches**: `[]` (e.g., `["agent/skills-update"]` if using a Rolling Ratchet).
- **Branch Creation**: Always `git fetch origin main && git checkout main && git merge --ff-only origin/main && git checkout -b <prefix>/<slug> main`. Assert no upstream tracks `main`.
- **In-Flight Sync**: `git pull --no-rebase origin main` (never rebase published topic branches, never force-push, and never pass `git commit --no-verify`).
- **Canonical Prefixes**: `feature/`, `fix/`, `chore/`, `refactor/`, `docs/`, `test/`, `perf/`.
```
