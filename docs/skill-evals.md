# Blinded A/B Skill Evals & Zero-Lift Pruning Policy

Every skill rule in `ricardobizerra/skills` consumes context tokens on every invocation. To ensure rules earn their token budget and do not accumulate unverified prose, skill changes follow a **blinded A/B evaluation** workflow and a **periodic zero-lift pruning** cadence.

## 1. Blinded A/B Evaluation Protocol

Run a blinded A/B eval whenever you add a new skill, add a new rule to an existing `SKILL.md`, or substantially edit existing guidance.

### Comparison Modes

- **`with-vs-without`**: Compare agent output with the skill/rule loaded against the same prompt without it (used for new skills, new rules, and ablation audits).
- **`previous-vs-candidate`**: Compare agent output using `origin/main` against the candidate branch (used for edits to existing rules).

### Blinding & Judge Selection

1. **Randomize labels**: Assign outputs to `Variant A` and `Variant B` randomly so label position does not bias the verdict.
2. **Strip metadata**: Remove skill names, file paths, git refs, and self-identifying headers (`With-Skill:`, `<!-- skill: ... -->`, etc.).
3. **Rubric-based scoring**: Grade both variants independently against the case's `assertions` array in `evals/evals.json`.
4. **Cross-family judge when available**: Prefer a judge from a different model family than the author/executor (e.g., `cross-family:<model>`). If unavailable, record `same-family-fallback:<reason>` explicitly in `judge_family`.

### CLI Workflow (`scripts/eval-ab.mjs`)

Generate a blinded judge packet and sealed key:

```bash
node scripts/eval-ab.mjs packet \
  --evals skills/engineering/<skill>/evals/evals.json \
  --eval-id 1 \
  --mode previous-vs-candidate \
  --baseline path/to/baseline-output.md \
  --candidate path/to/candidate-output.md \
  --out-packet /tmp/ab-packet.md \
  --out-key /tmp/ab-key.json
```

Pass **only** `/tmp/ab-packet.md` to the judge. After receiving `A`, `B`, or `tie`, unblind the verdict:

```bash
node scripts/eval-ab.mjs unblind \
  --key /tmp/ab-key.json \
  --winner A \
  --judge-family cross-family:<model>
```

The command outputs `result: "lift" | "zero-lift" | "regression"` plus structured metadata you can paste into PR `## Evidence` or record in `evals/evals.json`.

Run the deterministic self-test anytime `scripts/eval-ab.mjs` is changed:

```bash
node scripts/eval-ab.mjs --self-test
```

### Optional `ab_eval` Schema in `evals/evals.json`

Existing eval entries remain valid without `ab_eval`. When an `ab_eval` object is present on an eval entry, `scripts/validate-repo.mjs` validates it strictly:

```json
{
  "ab_eval": {
    "mode": "with-vs-without",
    "baseline_ref": "none",
    "candidate_ref": "HEAD",
    "judge_family": "cross-family:<model>",
    "blinding": {
      "randomized_labels": true,
      "stripped_skill_metadata": true
    },
    "result": "lift",
    "baseline_pass_rate": 0.33,
    "candidate_pass_rate": 1.0,
    "recorded_at": "2026-12-30"
  }
}
```

| Field | Required | Allowed values |
| :--- | :--- | :--- |
| `mode` | yes | `"with-vs-without"` \| `"previous-vs-candidate"` |
| `baseline_ref` | yes | non-empty string (`"none"` or git ref/SHA) |
| `candidate_ref` | yes | non-empty string (git ref/SHA) |
| `judge_family` | yes | non-empty string (`"cross-family:..."` or `"same-family-fallback:..."`) |
| `blinding` | yes | `{ "randomized_labels": true, "stripped_skill_metadata": true }` |
| `result` | yes | `"lift"` \| `"zero-lift"` \| `"regression"` |
| `baseline_pass_rate` | no | number in `[0, 1]` |
| `candidate_pass_rate` | no | number in `[0, 1]` |
| `recorded_at` | yes | `YYYY-MM-DD` |

## 2. Periodic Zero-Lift Audit & Pruning Policy

### Cadence

Run a zero-lift audit:
- **Quarterly** (every 90 days), and
- **On every minor/major release** or **major model-family upgrade** (rules that once lifted older models often become zero-lift once base models improve).

### Audit Procedure

Select the highest-token, least-invoked, or most-overlapping prose rules across `skills/engineering/*/SKILL.md` and run `with-vs-without` ablation evals. Classify each rule into one of three dispositions:

1. **Keep**: Produces measurable positive lift against the baseline.
2. **Mechanicalize**: Enforces a deterministic invariant (formatting, link integrity, schema checks, forbidden patterns) that can move into code, CI, lints, validators, or tests instead of prose tokens. Implement the mechanical check and remove the redundant prose rule.
3. **Prune (zero-lift)**: Produces zero lift (`tie`) or regression in blinded A/B evals. Delete the rule to reclaim token budget.

### Safety Boundary

Never prune **Verification Brakes** (`retries: 0`, zero skips/sleeps, TDD **Check the Check**, **Three-Round Fix Cap**, **Default-Branch Review Immutability**) based on a single small eval. Changes to Protected Verification Paths require explicit `@ricardobizerra` Code Owner review and, when removing a brake, a superseding ADR in `docs/adr/`.

### Recordkeeping

Record each pruning or mechanicalization batch in the PR `## Evidence` section (with before/after eval results and approximate token delta) and summarize shipped changes in `CHANGELOG.md`.
