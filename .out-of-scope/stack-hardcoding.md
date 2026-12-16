# Out of Scope: Stack Hardcoding in SKILL.md

**Status:** Rejected (standing decision — see [ADR-0006](../docs/adr/0006-shared-primitives-and-lazy-stack-adapters.md))

## What Is Rejected

Proposals to hardcode framework-specific commands, directory layouts, ORM tooling, ports, or project-specific wrapper scripts (e.g., NestJS, Next.js, Prisma, Bun, `design:audit:fail`, hardcoded service names) directly inside core `SKILL.md` playbooks.

## Why

Hardcoding a single application stack breaks portability across repositories and bloats every skill's runtime context. Framework/ORM/runtime/service specifics belong in `/setup-rblf-skills` lazy **Stack Adapters** (`stack-*.md`) and per-repository `docs/agents/*.md` **Harness Config** files, while core skills standardize shared cross-project primitives (**Docker**, **`wt` worktree helpers**, and **Linear**) alongside generic auto-detection fallbacks.
