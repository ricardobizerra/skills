# Two-Branch Topology (`<trunk>` + `develop`) — Opt-In Reference

Load this reference **only** when `docs/agents/git-workflow.md` explicitly opts into the two-branch (`<trunk>` + `develop`) integration topology. By default, `/git-branching` uses **single-trunk (`topic → <trunk>`)**.

---

## Topic Promotion to `develop`

1. **Confirm Maturity**: After pushing the validated topic branch (`git push -u origin <prefix>/<slug>`), ask the user:
   `"Should I merge <prefix>/<slug> into develop and push origin/develop?"`
   **Never merge into `develop` or commit on `develop` autonomously** without user confirmation.
2. **Execute Non-Fast-Forward Merge & Push**:
   ```bash
   git checkout develop
   git pull --ff-only origin develop
   # Include (<issue-key>) when linked to issue-tracker tickets (never put issue keys in branch names):
   git merge --no-ff <prefix>/<slug> -m "Merge branch '<prefix>/<slug>' into develop (<issue-key>)"
   git push origin develop
   ```
   *(Omit `(<issue-key>)` if the topic has no linked issue.)*
3. **Transition Linked Issue Tracker Ticket (`In Review`)**:
   - If the topic is linked to an issue key and `docs/agents/issue-tracker.md` defines an `In Review` state, transition the ticket to `In Review`.
   - If the ticket has a parent umbrella issue, inspect its sibling sub-issues; once every non-canceled sibling is in `In Review` or `Done`, move the parent umbrella to `In Review`.
4. **Conflict Handling**: If `git merge --no-ff` conflicts on `develop`, **halt immediately**, report the conflicting files, and offer `git merge --abort`.

---

## In-Flight Sync & Topic Rules in Two-Branch Repos

- Sync topic branches from `origin/<trunk>` via `git pull --no-rebase origin <trunk>` — **never** merge `develop` into a topic branch.
- Do **not** emit PR title/body boilerplate on routine topic completion into `develop`; generate PR details only on-demand (e.g., Release PR `develop` → `<trunk>`, urgent bypass PR, or `/pr`).

---

## Hotfix Back-Merge & Post-Merge Cleanup

- After cherry-picking an emergency production hotfix onto `<trunk>`, back-merge `<trunk>` into `develop`:
  ```bash
  git checkout develop
  git merge --no-ff <trunk>
  git push origin develop
  ```
- After a Release PR merges into `<trunk>`, synchronize `develop`:
  ```bash
  git checkout develop
  git merge --ff-only <trunk> 2>/dev/null || git merge --no-ff <trunk>
  git push origin develop
  ```
