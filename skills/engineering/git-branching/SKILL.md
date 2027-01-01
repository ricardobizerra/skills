---
name: git-branching
description: Verify repository state and worktree isolation before any edit, gate on in-progress git operations, synchronize local <trunk> (default main) with origin via --ff-only, cut canonical topic branches (feature/, fix/, chore/, refactor/, docs/, test/, perf/) that never track <trunk>, sync topic branches via pull (--no-rebase, never --no-verify), push validated topic branches, and promote to <trunk> (or opt-in develop). Make sure to use this skill whenever starting a new coding task, feature, bug fix, refactor, or branch switch, before modifying any code.
---

# Git Branching Strategy & Lifecycle Workflow

## Purpose

Enforce disciplined, trunk-based branch management across any software repository. All coding tasks execute on short-lived, **Canonical Topic Branches** cut from a **verified-synchronized local `<trunk>`** (default `main`), push to `origin/<prefix>/<slug>` once validated, and open a Pull Request targeting `<trunk>` (**single-trunk topology**, the default). Repositories that explicitly configure an intermediate `develop` integration lane use [references/develop-topology.md](references/develop-topology.md).

### Configuration Discovery (`docs/agents/git-workflow.md`)

1. If `docs/agents/git-workflow.md` exists (created by [`/setup-rblf-skills`](../setup-rblf-skills/SKILL.md)), read it for:
   - The **`<trunk>` branch name** (defaults to `main`, or `master` in legacy repos).
   - The **promotion topology**: **single-trunk (`<trunk>` only, default)** or opt-in **two-branch (`<trunk>` + `develop`)**. When two-branch is explicitly configured, load [references/develop-topology.md](references/develop-topology.md).
   - Any **`allowed_automated_branches`** whitelist (e.g., `agent/skills-update` for Rolling Ratchet automation).
   - Any optional repo-specific branch audit script (e.g., `<pkg-manager> run git:check`).
2. If `docs/agents/git-workflow.md` does not exist yet, default to **single-trunk (`<trunk>` only)** (do not switch to two-branch mode merely because a stale `develop` branch exists).
3. Also read optional `docs/agents/harness-tools.md`, `docs/agents/principles.md`, and `docs/agents/project-goals.md` if present, so branching, tooling, and workflow choices align with repo harness tools, principles, and goals.

---

## The Golden Rules

1. **Never edit, commit, or push directly on `<trunk>`** — with exactly one named exception: the emergency production hotfix cherry-pick in Step 7. Direct commits on `<trunk>` bypass review and CI, and pollute the local base that future topic branches cut from.
2. **Synchronize local `<trunk>`, then branch from it.** Never cut a topic branch directly from `origin/<trunk>` (unless explicitly instructed by the user). Running `git checkout -b <slug> origin/<trunk>` auto-configures the new branch's upstream to `origin/<trunk>`, turning a later `git push` into an accidental push to trunk. Always run `git fetch origin <trunk>` + `git merge --ff-only origin/<trunk>` on local `<trunk>` first, then branch from local `<trunk>` (Step 3).
3. **A topic branch must never track `<trunk>`.** Immediately after creating a branch, assert that `<branch>@{upstream}` does not resolve.
4. **Clean tree gate**: never switch branches with uncommitted *tracked* modifications. Untracked files are classified separately, not automatically blocked, and never deleted with `git clean -fd` (Step 2).
5. **Sync from `<trunk>` via pull, never rebase, force-push, or `--no-verify`**: bring upstream `<trunk>` advances onto a topic branch via `git pull --no-rebase origin <trunk>` (Step 5). Because topic branches are pushed to `origin`, rebasing rewrites remote history and requires force-pushing (`--force`, `--force-with-lease`), which is forbidden across all branches. **Never pass `--no-verify`** on merge/sync commits; if a pre-commit hook fails (e.g., missing host `node` PATH or pre-existing branch errors), fix the hook/PATH or defer the sync.
6. **Promotion requires confirmation**:
   - In **single-trunk (`<trunk>` only, default)** repos: push the validated topic branch (`git push -u origin <prefix>/<slug>`) and ask the user whether to open/format a Pull Request targeting `<trunk>` via [`/pr`](../pr/SKILL.md).
   - In **opt-in two-branch (`<trunk>` + `develop`)** repos: follow [references/develop-topology.md](references/develop-topology.md).

---

## Execution Workflow

```mermaid
flowchart TD
    A["Receive Coding Task"] --> B["Step 0: Repository State Gate"]
    B -->|"in-progress operation or detached HEAD"| B1["HALT: report operation<br/>Offer only --continue / --abort exits<br/>Never reset --hard or clean -fd"]
    B -->|"clean"| C["Step 1: Classify current branch"]
    B1 --> Z["Stop & await user decision"]
    C -->|"main"| D["Step 2: Clean Tree Gate"]
    C -->|"matching topic branch"| E["Record Drift Baseline<br/>Continue work"]
    C -->|"non-matching topic branch"| C1["Report state, then ask once:<br/>continue here or cut fresh?<br/>Never switch autonomously"]
    C1 --> D
    C1 --> F
    D -->|"dirty tracked files"| D1["Commit or named stash (user decides)<br/>Untracked files: classify"]
    D -->|"clean"| F["Step 3: Sync main (--ff-only), then cut branch"]
    D1 --> F
    F --> F1["Assert: no upstream configured<br/>Assert: tip == origin/main"]
    F1 --> G["Step 4: Implement & Validate"]
    G --> H["Re-verify Drift Baseline before first commit"]
    H --> I["Staged Atomic Commits (/conventional-commits)"]
    I --> K["Step 8: Verify (/verify), push topic branch & promote"]
    E --> G
```

---

## Step 0: Repository State Gate (Mandatory, Before Any File Edit)

An unfinished git operation is not "a dirty tree"—it is an active state machine with its own recovery semantics. Running `git reset --hard` or `git clean -fd` during an in-progress operation destroys rebase/merge state and untracked work irrecoverably.

### Step 0.1: Detect In-Progress Operations

```bash
git rev-parse --abbrev-ref HEAD   # empty output or "HEAD" means detached HEAD
git status                        # first lines name any active operation
ls .git | grep -E '^(rebase-merge|rebase-apply|MERGE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD|BISECT_LOG)$'
```

| Signal | Meaning |
| :--- | :--- |
| empty `git rev-parse --abbrev-ref HEAD` or `HEAD` | Detached HEAD |
| `.git/rebase-merge/` or `.git/rebase-apply/` | Rebase in progress (interactive rebase reports `"interactive rebase in progress"`) |
| `.git/MERGE_HEAD` | Merge in progress |
| `.git/CHERRY_PICK_HEAD` | Cherry-pick in progress |
| `.git/REVERT_HEAD` | Revert in progress |
| `.git/BISECT_LOG` | Bisect in progress |

### Step 0.2: Halt With a Non-Destructive State-Read Menu

If any signal is present, **stop immediately**. Report the operation type and any conflicted/affected files, then present **only** non-destructive exits:

| Operation | Offer Only |
| :--- | :--- |
| Rebase | `git rebase --continue`, `git rebase --skip`, `git rebase --abort` |
| Merge | `git merge --continue`, `git merge --abort` |
| Cherry-pick | `git cherry-pick --continue`, `git cherry-pick --abort` |
| Revert | `git revert --continue`, `git revert --abort` |
| Bisect | `git bisect reset` |
| Detached HEAD | `git switch <branch>` to return to a named branch |

- **Never offer or run `git reset --hard` or `git clean -fd` while an operation is in progress.**
- **Never run `--continue` or `--abort` autonomously.** The user decides; the agent reports.

### Step 0.3: Worktree & Container Isolation Check

Check if running inside a secondary git worktree (`.worktree.json` exists, or `git rev-parse --git-common-dir` differs from `git rev-parse --git-dir`):
- If the repository defines a `wt` worktree helper in `docs/agents/stack.md`, route all Docker/service commands through it instead of running bare `docker compose` commands.
- On T3-native or bare `git worktree` checkouts that use Docker Compose, verify an isolated `.env` with a unique `COMPOSE_PROJECT_NAME` is configured **before** running any container command to prevent shared `node_modules` or DB volume corruption.

### Step 0.4: Advisory Branch Audit (If Configured)

If the repository defines a branch audit script in `package.json` or `docs/agents/git-workflow.md` (such as `<pkg-manager> run git:check`), run it as an advisory check to surface non-canonical branch names or topic branches tracking `<trunk>`. Report findings without renaming historical branches automatically.

---

## Step 1: Classify the Current Branch

Inspect with `git branch --show-current` and `git status -s`. There are three possible states:

### State A — On `<trunk>` (Default: `main`)

Proceed to Step 2.

### State B — On a Topic Branch Matching the Current Task

Record the **Drift Baseline** and continue work on this branch:

```bash
git rev-parse HEAD    # drift baseline for Step 4 and Step 8
```

### State C — On a Topic Branch That Does Not Match the Current Task

**Do not switch branches autonomously.** First gather and report the current branch's state:

```bash
git branch --show-current
git rev-list --count origin/<trunk>..HEAD          # unique commits ahead of trunk
git log --oneline origin/<trunk>..HEAD | head -20  # summary of branch commits
git branch --merged <trunk> | grep -Fx "$(git branch --show-current)" && echo "already merged" || echo "not merged"
git status -s
```

Then ask the user **one question**: **continue on this branch, or cut a new branch from local `<trunk>`?**
- Any uncommitted tracked modifications route through Step 2 before switching.

---

## Step 2: Clean Working Tree Gate

Tracked modifications and untracked files have different failure modes; handle them separately:

```bash
git status -s
git stash list --format='%gd | %s'   # surface existing or orphaned stashes
```

### Step 2.1: Tracked Modifications (Staged or Unstaged) — Hard Block

Never switch branches with dirty tracked files. Ask the user to choose:
1. **Commit to the current branch** via [`/conventional-commits`](../conventional-commits/SKILL.md).
2. **Stash with a named contract** (Step 2.3).
3. **Stay on the current branch** (if State C resolved to continuing on the current branch).

### Step 2.2: Untracked Files — Classify, Never Auto-Delete

List untracked files and ask the user to classify each:

| Classification | Action |
| :--- | :--- |
| **Part of the current work** | Commit it on the current branch (or carry it to the new branch if intended for the new task) |
| **Throwaway scratch** | The **user** deletes it by naming the explicit file paths |
| **Local-only / environmental** (e.g., `HANDOFF.md`, local notes) | Add to `.gitignore` or leave untouched across the branch switch |

**`git clean -fd` is never a menu option.** It deletes untracked directories recursively without naming them, destroying unpushed work with no recovery path.

### Step 2.3: Stash Is a Two-Way Contract

Stashing without a traceable label and return check silently orphans work:

- **Push** — always label with the target branch slug and reason:
  ```bash
  git stash push -u -m "<prefix>/<slug>: <one-line reason>"
  ```
- **Inventory** — inspect `git stash list --format='%gd | %s'` against `git branch --list` at pre-flight and handoff. Flag any stash entry whose branch no longer exists as **orphaned work requiring a user decision**.
- **Pop** — require a clean working tree (`git status -s`), run `git stash pop`, and re-check `git stash list` (note that on a merge conflict, the stash entry **survives** in the stash list—never re-stash blindly on top of conflict markers).

---

## Step 3: Synchronize Local `<trunk>`, Then Cut the Topic Branch

**Never run `git checkout -b <slug> origin/<trunk>`.** That command sets `<slug>@{upstream}` to `origin/<trunk>`, creating a severe publishing hazard under `push.default=upstream`, `git push origin HEAD:<trunk>`, or IDE push buttons.

```bash
# 1. Synchronize local <trunk> with origin/<trunk>
git fetch origin <trunk>
git checkout <trunk>
git merge --ff-only origin/<trunk>

# 2. Cut the topic branch from verified local <trunk>
git checkout -b <prefix>/<slug> <trunk>
```

### Step 3.1: Handle Divergence as a Protective Failure

If `git merge --ff-only origin/<trunk>` fails, local `<trunk>` contains commits that `origin/<trunk>` does not. **Halt immediately. Never auto-reset local `<trunk>`**, because local-only commits on `<trunk>` would be lost. Report:

```bash
git rev-list --left-right --count origin/<trunk>...<trunk>
git log --oneline origin/<trunk>..<trunk>
```

Ask the user how to reconcile (push, reset, or cherry-pick onto a topic branch).

### Step 3.2: Assert Both Post-Conditions

```bash
git rev-parse --abbrev-ref <prefix>/<slug>@{upstream}   # MUST fail ("no upstream configured")
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/<trunk>)" ] && echo "base OK" || echo "BASE MISMATCH"
```

If `<prefix>/<slug>@{upstream}` resolves (e.g., someone ran `git checkout -b ... origin/<trunk>`), unset it immediately (`git branch --unset-upstream`) or recreate the branch from local `<trunk>`, and verify `base OK`.

### Step 3.3: Issue-Tracker Create-If-Missing, Thread Linking & Transition (`In Progress`)
If the repository tracks issues (see `docs/agents/issue-tracker.md` if present; Linear is supported natively alongside GitHub/GitLab):
1. Resolve any linked issue key (e.g., `PROJ-123`, `#42`) from the user prompt (or a single unambiguous match in open `Backlog`/`Todo` tickets).
2. **Create-if-missing**: If no matching ticket exists and `docs/agents/issue-tracker.md` defines a create-if-missing rule for the task, create the ticket according to those rules; otherwise silently skip issue-tracker transitions.
3. **Thread linking**: If `docs/agents/issue-tracker.md` specifies thread-linking rules and the active harness exposes an issue-linking tool, link the resolved or newly created ticket to the current thread.
4. Transition the ticket to `In Progress` (when the tracker supports `In Progress` / started states).
5. If the ticket has a parent umbrella issue in `Backlog` or `Todo`, move the parent umbrella to `In Progress` as well.

### Canonical Prefix Taxonomy (7 Allowed Prefixes)

| Prefix | Use When | Example |
| :--- | :--- | :--- |
| `feature/` | Adding a new capability, endpoint, screen, or domain feature | `feature/billing-webhook-retries` |
| `fix/` | Correcting a bug, calculation error, or UI defect | `fix/invoice-due-dates` |
| `chore/` | Tooling, codegen, dependency upgrades, CI/Docker config | `chore/update-eslint-config` |
| `refactor/` | Structural code changes without functional modification | `refactor/extract-invoice-service` |
| `docs/` | Documentation, ADR records, glossary, or agent skill updates | `docs/adr-event-sourcing` |
| `test/` | Adding or updating unit, integration, or E2E test suites | `test/checkout-playwright-specs` |
| `perf/` | Performance optimizations or query/render overhead reductions | `perf/virtualize-data-table` |

- **Disallowed aliases**: `feat/`, `bugfix/`, `hotfix/`, `wip/`, `temp/`, `staging`.
- **Automated factory branches**: Automated branches (such as `agent/skills-update` or `chore/dependency-security-updates`) are allowed **only** when explicitly whitelisted under `allowed_automated_branches` in `docs/agents/git-workflow.md`.

---

## Step 4: Implement, Validate, and Re-Verify Drift

Implement the task and run the validation gates defined in [`/conventional-commits`](../conventional-commits/SKILL.md).

Before creating the **first commit**, re-verify against the Step 1/Step 3 **Drift Baseline**:

```bash
git rev-parse HEAD
git status
```

If `HEAD` changed unexpectedly, a new in-progress git operation appeared, or the branch changed while you were editing (due to another terminal, IDE action, or background watcher), **HALT and report** before committing.

---

## Step 5: In-Flight Synchronization (`git pull --no-rebase origin <trunk>`)

When `origin/<trunk>` advances while a topic branch is in flight:

1. **First check containment** — verify whether the current branch was already merged into `origin/<trunk>`:
   ```bash
   git fetch origin <trunk>
   git merge-base --is-ancestor HEAD origin/<trunk> && echo "CONTAINED - HALT" || echo "safe to sync"
   ```
   If `git merge-base --is-ancestor HEAD origin/<trunk>` exits 0 (`CONTAINED - HALT`), the branch's commits are already in `origin/<trunk>`. **Halt immediately**, inform the user that the branch is already merged into `<trunk>`, and offer post-merge branch cleanup (Step 8.5) instead of syncing or rebasing.
2. **Merge pull (`--no-rebase`)** — when not contained, bring `origin/<trunk>` onto the topic branch via a merge commit:
   ```bash
   git pull --no-rebase origin <trunk>
   ```
   Never rebase a topic branch, never force-push, and **never pass `git commit --no-verify`**.
3. **If merge conflicts occur**: resolve trivial conflicts (or halt and ask the user if non-trivial), `git add <files>`, `git commit --no-edit` (without `--no-verify`), and re-run the validation gates. If a pre-commit hook fails due to missing host `node` PATH or pre-existing branch errors, fix the hook/PATH or defer the sync.

---

## Step 6: Opt-In Two-Branch Promotion (`develop`)

Only applicable when `docs/agents/git-workflow.md` explicitly opts into a `develop` integration lane; see [references/develop-topology.md](references/develop-topology.md). In single-trunk repositories (default), skip Step 6 and proceed via Step 8.

---

## Step 7: Emergency Production Hotfix (Single Enumerated Exception to Golden Rule 1)

Golden Rule 1 forbids committing on `<trunk>`. This is the **only sanctioned exception**, and all three conditions must hold:

1. The branch uses the canonical `fix/<topic>` prefix (never `hotfix/`).
2. The branch is cut from the deployed release tag (`tags/<release-tag>`).
3. The direct commit to `<trunk>` is a `git cherry-pick` executed **only after** the hotfix branch has been validated and released:

```bash
git fetch --tags
git checkout -b fix/<topic> tags/<release-tag>
# Implement minimal fix, run full verification gates, commit via Conventional Commits

# After the hotfix is validated/released, backport to <trunk>:
git checkout <trunk>
git merge --ff-only origin/<trunk>
git cherry-pick <hotfix-commit-sha>   # <-- the only sanctioned direct commit on <trunk>
git push origin <trunk>
```

*(If the repo opts into `develop`, back-merge `<trunk>` into `develop` per [references/develop-topology.md](references/develop-topology.md).)*

---

## Step 8: Pre-Push Verification, Topic Push & Promotion / Cleanup

When all staged atomic commits pass on a topic branch:

### Step 8.1: Verify Commit Set & Drift Baseline
```bash
git rev-parse HEAD
git log --oneline origin/<trunk>..HEAD
```

### Step 8.2: Surface Stash Inventory
```bash
git stash list --format='%gd | %s'
```
Flag any orphaned stash entries whose branch no longer exists.

### Step 8.3: Run Full Verification & Push Topic Branch
Ensure full verification ([`/verify`](../verify/SKILL.md)) and cold code review ([`/code-review`](../code-review/SKILL.md)) have passed on the exact `HEAD` commit. Then push the topic branch and set its upstream to the matching remote topic branch:

```bash
git push -u origin <prefix>/<slug>
```

- **Single-trunk (`<trunk>` only, default)**: Ask whether to open or format the Pull Request targeting `<trunk>` using [`/pr`](../pr/SKILL.md).
- **Opt-in two-branch (`<trunk>` + `develop`)**: Follow [references/develop-topology.md](references/develop-topology.md).

### Step 8.4: On-Demand Pull Request Details
When the user requests a PR (a topic PR to `<trunk>`, or an opt-in Release PR), invoke [`/pr`](../pr/SKILL.md) to generate the canonical bracketed title and the 5-section Topic or Release PR body.

### Step 8.5: Post-Merge Cleanup
After a branch is merged into `<trunk>`:

```bash
git checkout <trunk>
git merge --ff-only origin/<trunk>    # keep local <trunk> synchronized for the next cut
git fetch --tags
git branch -d <prefix>/<slug>
git remote prune origin
```
