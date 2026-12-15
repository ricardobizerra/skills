# Issue tracker: Linear

Issues and specs for this repo live in Linear.

## Scope & Discovery
- **Team**: `<TEAM_KEY>` (e.g., `ENG`)
- **Project**: `<PROJECT_NAME>` (always scope queries and newly created issues to this project)
- **External PRs**: `<ignored | triaged as attached code>`

## Transport Resilience (Fallback Order)
1. **Linear MCP** (preferred): `list_issues`, `get_issue`, `save_issue`, `save_comment`.
2. **Linear GraphQL API** (if MCP is unavailable and `LINEAR_API_KEY` is configured): `POST https://api.linear.app/graphql`.
3. **Git-tracked offline fallback**: write triage/brief notes to `.scratch/<issue-key>.md` and sync to Linear once connectivity is restored.

## Lifecycle & Relations
- **Relations**: Use native `blockedBy` / `blocks` relations (not prose-only blockers).
- **Branch Start (`/git-branching`)**: Transition the linked issue (and its `Backlog` / `Todo` parent umbrella, if any) to `In Progress`.
- **Integration / Review (`/pr`, `/git-branching`)**: Transition to `In Review` once ready; move the parent umbrella to `In Review` once all non-canceled siblings are `In Review` or `Done`.
- **Merge (`/pr`)**: Emit `Closes <ISSUE_KEY>` in the PR `## References` section.
- **Triage-on-`<trunk>` Deferral**: When triaging on read-only `<trunk>`, record proposed `GLOSSARY.md` / ADR edits in the Linear issue description or comment and apply them on the topic branch during implementation.
