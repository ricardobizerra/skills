# Release PR Template (`develop` → `<trunk>`) — Opt-In Two-Branch Topology

Use this template **only** when `docs/agents/git-workflow.md` explicitly configures a two-branch (`<trunk>` + `develop`) release train. Ensure versions are bumped on `develop` and committed as `chore(release): bump version to vX.Y.Z` before opening the Release PR:

```markdown
## Release Highlights

<Concise summary of user-facing capabilities, architectural milestones, and performance improvements shipped in this release.>

## Included Changes

### Features

- <Feature 1>
- <Feature 2>

### Fixes

- <Fix 1>
- <Fix 2>

### Chores & Maintenance

- <Chore 1>

## Breaking Changes & Migrations

<Database schema migrations, newly required environment variables, or "None">

## Pre-Release Verification Checklist

<!-- Populate with the repo's release verification commands from docs/agents/verification.md -->

- [ ] Version lockstep / tag check passed
- [ ] All static, unit, smoke, and E2E verification gates passed
- [ ] Production migration deployment dry-run verified

## References

<!-- Scan `git log origin/<trunk>..origin/develop --oneline` for `(<issue-key>)` merge commits and cross-check `In Review` tickets in the issue tracker; emit `Closes <issue-key>` for every included ticket -->

- Closes <issue-key> (one per included ticket, or "None")
- Included ADRs: <list of recorded ADRs or "None">
```
