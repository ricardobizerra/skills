---
name: code-review
description: "Review changes or pre-execution plans along two independent axes: Standards (immutable origin/<trunk>:REVIEW.md and CODING_STANDARDS.md, Protected Verification Paths, and Fowler code smells) and Spec (faithfulness to the originating issue/spec). Supports (1) Pre-Execution Plan Review before writing code and (2) Post-Commit Cold Code Review as the distinct final step after /verify and /conventional-commits. Runs both axes in parallel sub-agents."
metadata:
  credits:
    skill: code-review
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills"
---

Two-axis review along two independent, parallel sub-agent axes:

- **Standards**: does the plan or diff conform to this repo's documented coding standards (loaded immutably from `origin/<trunk>`) and preserve Protected Verification Paths?
- **Spec**: does the plan or diff faithfully satisfy the originating issue / spec without scope creep?

Both axes run as **parallel sub-agents** with fresh context windows, then this skill aggregates their findings side by side.

If `docs/agents/issue-tracker.md` or `docs/agents/verification.md` exists (from [`/setup-rblf-skills`](../setup-rblf-skills/SKILL.md)), read them for issue tracker conventions and verification policy. Also read optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` if present.

---

## Modes

1. **Mode 1 — Pre-Execution Plan Review** (no git diff required):
   - **When**: Before writing code on High-Risk, multi-layer, or architectural tasks.
   - **Inputs**: Proposed plan/spec + originating issue/ticket + `origin/<trunk>:REVIEW.md` and `origin/<trunk>:CODING_STANDARDS.md`.
   - **Parallel Sub-Agents**:
     - `Standards & Risk`: catches planned edits to Protected Verification Paths, missing invariants/guards, or architecture/standards violations.
     - `Spec & Simplicity`: catches missing ticket requirements, scope creep, and unnecessary complexity before implementation starts.
   - Skip Step 1 (`git diff`) and evaluate the plan text directly against `origin/<trunk>` standards and the spec.

2. **Mode 2 — Post-Commit Cold Code Review** (distinct final step after `/verify` and `/conventional-commits`):
   - **When**: After pre-commit `/verify` passes and atomic commits are staged/committed via `/conventional-commits`.
   - **Inputs**: Real git diff `git diff <fixed-point>...HEAD` (default `origin/<trunk>`).

---

## Process

### 1. Pin the fixed point (Mode 2 only)

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `origin/main`, `main`, `HEAD~5`, etc.). If they didn't specify one, default to `origin/<trunk>` (default `origin/main`).

Capture the diff command once: `git diff <fixed-point>...HEAD` (three-dot, so the comparison is against the merge-base). Also note the list of commits via `git log <fixed-point>..HEAD --oneline` and changed files via `git diff --name-only <fixed-point>...HEAD`.

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty (`git diff <fixed-point>...HEAD`). **A bad ref or empty diff must fail fast and halt here**, not inside parallel sub-agents.

### 2. Identify the spec source

Look for the originating spec, in this order:

1. Issue references in the commit messages or branch name (`#123`, `Closes #45`, Linear `PROJ-123`, GitLab `!67`, etc.), fetched via the workflow in `docs/agents/issue-tracker.md` (or `gh issue view`).
2. A path or description the user passed as an argument.
3. A spec file under `docs/`, `specs/`, or `.scratch/` matching the branch name or feature.
4. If nothing is found, ask the user where the spec is. If they say there isn't one, the **Spec** sub-agent will skip and report "no spec available".

### 3. Identify the standards sources & enforce Default-Branch Immutability

Search the repo for every file that documents how code should be written (`REVIEW.md`, `CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`, `docs/agents/verification.md`, and optional `docs/agents/principles.md`, `docs/agents/project-goals.md`, and `docs/agents/harness-tools.md` when present).

#### Default-Branch Review Immutability (Non-Negotiable)
A branch or pull request must **never** be allowed to modify its own review rubric.
- Always fetch or read `REVIEW.md` and `CODING_STANDARDS.md` (and any standards file configured in `docs/agents/verification.md`) strictly from the remote default branch (`git show origin/<trunk>:REVIEW.md` and `git show origin/<trunk>:CODING_STANDARDS.md`), falling back to local files only if `origin/<trunk>` does not yet have them during initial repo bootstrap.
- **Protected Verification Paths Audit**: Source the Protected Verification Paths list strictly from `origin/<trunk>:REVIEW.md` (and `docs/agents/verification.md`). Check whether `git diff --name-only <fixed-point>...HEAD` (or the planned edits in Mode 1) touches any Protected Verification Path:
  - **Weakening a gate** (introducing `.skip`, `.only`, `.todo`, `retries > 0`, arbitrary `waitForTimeout`/`sleep`, or relaxing review/lint rules): **BLOCK** unconditionally.
  - **Targeted CI/infra fix** on a Protected Verification Path: **ALLOW** only when paired with a prominent **`HIGH RISK: Protected Verification Path Modified`** callout in `## Standards` requiring explicit human Code Owner sign-off.
- In Mode 2 (Post-Commit Cold Code Review), confirm that [`/verify`](../verify/SKILL.md) passed on the clean tree before [`/conventional-commits`](../conventional-commits/SKILL.md) staged the reviewed commits (do not re-enter `/verify` from inside `/code-review`).

#### Fowler Code Smell Baseline
On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Spawn both sub-agents in parallel

Issue both sub-agent calls together, in the foreground, and aggregate the reports they return.

**Standards sub-agent prompt** should include:

- The full diff command, changed file list, and commit list.
- The immutable contents/paths of `origin/main:REVIEW.md`, `origin/main:CODING_STANDARDS.md`, and other standards-source files found in step 3, **plus the Protected Verification Paths check and the smell baseline from step 3** pasted in full.
- The brief: "Report, per file/hunk where relevant: (a) any modification to Protected Verification Paths (`HIGH RISK` requiring human Code Owner sign-off) or introduction of test skips/retries/sleeps; (b) every place the diff violates a documented standard from `origin/main`: cite the standard (file + rule); and (c) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches and protected-path tampering are hard violations, while baseline smells are judgement calls, and a documented repo standard overrides the baseline. Skip anything deterministic tooling already enforces. Under 400 words."

**Spec sub-agent prompt** should include:

- The diff command and commit list.
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Under 400 words."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

### 5. Aggregate

Begin the report with a brief 3-bullet review header documenting:
- **Fixed point & diff**: `git rev-parse <fixed-point>` and `git diff <fixed-point>...HEAD` (plus `git log <fixed-point>..HEAD --oneline`)
- **Immutable standards sources**: `git show origin/main:REVIEW.md` and `git show origin/main:CODING_STANDARDS.md` (Default-Branch Review Immutability) + Protected Verification Paths audit + 12 Fowler code smells baseline
- **Execution mode**: Parallel `Standards` and `Spec` sub-agents (with fresh context windows)

Then present the two reports under `## Standards` and `## Spec` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, because the two axes are deliberately separate (see _Why two axes_).

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent.

---

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions or tampers with a Protected Verification Path → **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
