# Changelog

All notable changes to `ricardobizerra/skills` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) via `.claude-plugin/marketplace.json`.

## [Unreleased]

## [1.4.1] - 2027-01-02

### Added
- **scripts**: add automated version bump and changelog prep to release-helper

### Changed
- **git-branching**: add read-only branch-check.mjs preflight helper

### Fixed
- **scripts**: bump non-skills feat commits as patch

## [1.4.0] - 2026-12-31

### Added
- Optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` discovery hooks in `/feature-development`, `/bug-fix`, `/code-review`, `/verify`, `/git-branching`, and `/pr` (RIC-222).
- `docs/agents/issue-tracker.md` create-if-missing and thread-linking support in `/git-branching`, `/feature-development`, and `/bug-fix` (RIC-222).
- Optional **Post-Merge Local Steps** note in `/pr` when migrations, contracts, lockfiles, or Dockerfiles change (RIC-222).

## [1.3.0] - 2026-12-30

### Added
- Blinded A/B skill evaluation protocol and periodic zero-lift pruning policy in `docs/skill-evals.md`, `CONTRIBUTING.md`, `REVIEW.md`, `GLOSSARY.md`, and `ADR-0007` (RIC-218).
- Zero-dependency blinded packet/unblind CLI helper (`scripts/eval-ab.mjs` with `--self-test`) and optional `ab_eval` schema validation in `scripts/validate-repo.mjs` (RIC-218).

## [1.2.0] - 2026-12-30

### Added
- Execution-proof and transcript-audit checklist in `/verify` Step 6 (RIC-213).
- Hypothesis-tracking guardrail inside the Three-Round Fix Cap in `/verify` and `/bug-fix` (RIC-214).
- Explicit test-first path for non-trivial domain logic, pure calculations, and service invariants in `/feature-development` (RIC-215).
- Mid-flight reflection checkpoint (3–4 bullet audit) in `/feature-development` and `/bug-fix` (RIC-216).
- Technical-writing clarity heuristics in `/documentation-update` (RIC-217).

## [1.1.0] - 2026-12-15

### Added
- Automated SemVer tagging and GitHub Release workflow (`.github/workflows/release.yml` + `scripts/release-helper.mjs`) triggered when `.claude-plugin/marketplace.json` `metadata.version` advances on `main`.
- Bot PR title exemption (`dependabot[bot]`, `renovate[bot]`) in `.github/workflows/pr-title.yml` and `/pr`.
- `issue-tracker-linear.md` adapter in `/setup-rblf-skills` (MCP → GraphQL API → git-tracked `.scratch/` fallback).
- Pre-execution Plan Review mode in `/code-review` (parallel `Standards & Risk` + `Spec & Simplicity` sub-agents).
- **No Single-Spec Alibi** rule in `/testing` and `/verify`, plus explicit `git commit --no-verify` ban in `/conventional-commits` and `/git-branching`.
- Read-only triage-on-`<trunk>` deferral rule in `/documentation-update`, and isolated-worktree ORM-regeneration warning in `/database-migration` and `/graphql-codegen`.
- `ADR-0006` superseding `ADR-0001` (blessing Docker, `wt`, and Linear as shared cross-project primitives).
- Repository governance & management layer under the Curated Maintainer Model:
  - `LICENSE` (MIT), `.gitignore`, `CONTRIBUTING.md`, `SCOPE.md`, `SECURITY.md`, and `.out-of-scope/` rejection ledger.
  - Self-hosted dogfooding configuration: `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, and `docs/agents/*.md`.
  - GitHub enforcement: `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/observed-failure.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/workflows/ci.yml`, and `.github/workflows/pr-title.yml`.
  - Zero-dependency repository validator (`scripts/validate-repo.mjs`).
  - Domain glossary terms (`GLOSSARY.md`) and ADRs `0004` and `0005`.

### Changed
- Defaulted `/git-branching`, `/pr`, and `/setup-rblf-skills` to single-trunk (`topic → <trunk>`) with `develop` moved to opt-in reference docs; exempted bot PRs (`dependabot[bot]`, `renovate[bot]`) from bracketed PR title checks.
- Reordered canonical spine to pre-commit `/verify` → `/conventional-commits` → separate final cold `/code-review`, breaking `/verify` ↔ `/code-review` circularity.
- Stripped hardcoded default probes (`:3002`/`:3333`, `/login`, `/api/graphql`) from `verify-smoke.mjs` (now fails fast when unconfigured) and added worktree `COMPOSE_PROJECT_NAME` log-dump support.
- Allowed targeted CI/infra fixes on Protected Verification Paths when flagged `HIGH RISK` for human Code Owner sign-off (`REVIEW.md`, `/code-review`, `/verify`, `/pr`).

## [1.0.0] - 2026-11-23

### Added
- Initial release of `ricardobizerra/skills` with 14 engineering skills under `skills/engineering/`, `.claude-plugin/marketplace.json`, `README.md`, `GLOSSARY.md`, and ADRs `0001`–`0003`.
