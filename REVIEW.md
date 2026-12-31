# Review Policy

This file is the immutable review standard for `ricardobizerra/skills`. Automated `/code-review` runs must read it from `origin/main:REVIEW.md` (`git show origin/main:REVIEW.md`) so no branch can weaken the rules by which it is evaluated.

## 1. Skill Authoring Standards

- **Valid Frontmatter**: Every skill under `skills/engineering/<name>/SKILL.md` must declare YAML frontmatter with `name` matching the directory name and a clear, concise `description`.
- **Progressive Disclosure**: Keep `SKILL.md` focused and imperative. Move large reference tables, stack-specific templates, or helper scripts into sibling files (`references/`, `stack-*.md`, `scripts/`).
- **Stack Agnosticism**: Core `SKILL.md` files may standardize shared cross-project primitives (**Docker**, **`wt` worktree helpers**, and **Linear**), but must not hardcode framework, ORM, runtime, port, or project-specific wrapper commands. Application-stack mechanics belong in `/setup-rblf-skills` lazy Stack Adapters or per-repo `docs/agents/*.md`.
- **Attribution**: Any skill adapting upstream work must declare `metadata.credits` in frontmatter and maintain a `CREDITS.md` file in the skill directory.

## 2. Verification Brake Integrity

- Never weaken or bypass Verification Brakes in `/verify`, `/testing`, `/code-review`, or `/software-factory` (`retries: 0`, zero skips/sleeps, TDD "Check the Check" execution in `/testing` with evidence check in `/verify`, Three-Round Fix Cap, Default-Branch Review Immutability).
- Edits to **Protected Verification Paths** (`.github/CODEOWNERS`, `.github/workflows/`, `scripts/validate-repo.mjs`, `REVIEW.md`, `SCOPE.md`, `.out-of-scope/`, `skills/engineering/verify/`, `skills/engineering/code-review/`, `skills/engineering/testing/`, `skills/engineering/git-branching/`) must be flagged as `HIGH RISK` and require explicit human sign-off. Weakening a gate is strictly blocked; targeted fixes to broken CI/infra gates are permitted when flagged `HIGH RISK` for human Code Owner sign-off.

## 3. Registry, Evals & Documentation Parity

- Any added, renamed, or removed skill must update `.claude-plugin/marketplace.json`, `README.md`, `CHANGELOG.md`, and `evals/evals.json` in the same PR.
- New or edited skill rules must be backed by a **blinded A/B eval** (`with-vs-without` or `previous-vs-candidate`, using a cross-family judge when available) recorded via `ab_eval` in `evals/evals.json` or PR `Evidence`. See [`docs/skill-evals.md`](docs/skill-evals.md).
- All relative Markdown links must resolve to existing files on disk.
- `node scripts/validate-repo.mjs` and `node skills/engineering/verify/scripts/verify-smoke.mjs --self-test` must pass with exit code `0`.
