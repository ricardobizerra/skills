#!/usr/bin/env node
/**
 * Zero-dependency blinded A/B evaluation packet generator and scorer.
 *
 * Usage:
 *   node scripts/eval-ab.mjs packet \
 *     --evals skills/engineering/<skill>/evals/evals.json \
 *     --eval-id 1 \
 *     --mode with-vs-without|previous-vs-candidate \
 *     --baseline path/to/baseline.md \
 *     --candidate path/to/candidate.md \
 *     --out-packet path/to/packet.md \
 *     --out-key path/to/key.json \
 *     [--baseline-ref none] [--candidate-ref HEAD] [--seed 42]
 *
 *   node scripts/eval-ab.mjs unblind \
 *     --key path/to/key.json \
 *     --winner A|B|tie \
 *     [--judge-family cross-family:model]
 *
 *   node scripts/eval-ab.mjs --self-test
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const VALID_MODES = new Set(["with-vs-without", "previous-vs-candidate"]);
const VALID_WINNERS = new Set(["A", "B", "tie"]);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function deterministicBit(seed) {
  const hash = crypto.createHash("sha256").update(String(seed)).digest();
  return hash[0] & 1;
}

function stripSkillHints(text) {
  return text
    .replace(/<!--\s*skill:.*?-->/gi, "")
    .replace(/^(?:Variant|Candidate|Baseline|With-Skill|Without-Skill|Previous):.*$/gim, "")
    .trim();
}

export function buildBlindedPacket({
  evalFile,
  evalId,
  mode,
  baselineText,
  candidateText,
  baselineRef = "none",
  candidateRef = "HEAD",
  seed,
}) {
  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid --mode "${mode}". Expected one of: ${[...VALID_MODES].join(", ")}`);
  }

  const evalCase = evalFile.evals.find((item) => item.id === evalId);
  if (!evalCase) {
    throw new Error(`Eval id ${evalId} not found in ${evalFile.skill_name}`);
  }

  const flip = seed === undefined ? crypto.randomInt(0, 2) === 1 : deterministicBit(seed) === 1;
  const variantA = flip ? "candidate" : "baseline";
  const variantB = flip ? "baseline" : "candidate";

  const cleanBaseline = stripSkillHints(baselineText);
  const cleanCandidate = stripSkillHints(candidateText);

  const textA = variantA === "candidate" ? cleanCandidate : cleanBaseline;
  const textB = variantB === "candidate" ? cleanCandidate : cleanBaseline;

  const assertionsBlock = evalCase.assertions
    .map((assertion, idx) => `${idx + 1}. ${assertion}`)
    .join("\n");

  const packet = [
    "# Blinded A/B Evaluation Packet",
    "",
    "Judge **Variant A** and **Variant B** independently against the rubric below.",
    "Do not infer which variant uses a skill or newer revision.",
    "",
    "## Prompt",
    "",
    evalCase.prompt,
    "",
    "## Assertions Rubric",
    "",
    assertionsBlock,
    "",
    "## Variant A",
    "",
    textA,
    "",
    "## Variant B",
    "",
    textB,
    "",
    "## Verdict Format",
    "",
    "Return: `winner: A | B | tie`, per-assertion pass/fail for A and B, and concise rationale.",
    "",
  ].join("\n");

  const key = {
    skill_name: evalFile.skill_name,
    eval_id: evalId,
    mode,
    baseline_ref: baselineRef,
    candidate_ref: candidateRef,
    mapping: {
      A: variantA,
      B: variantB,
    },
    blinding: {
      randomized_labels: true,
      stripped_skill_metadata: true,
    },
    created_at: new Date().toISOString().slice(0, 10),
  };

  return { packet, key };
}

export function unblindVerdict({ key, winner, judgeFamily = "unspecified" }) {
  if (!VALID_WINNERS.has(winner)) {
    throw new Error(`Invalid --winner "${winner}". Expected one of: A, B, tie`);
  }

  let result = "zero-lift";
  if (winner !== "tie") {
    const winningSide = key.mapping[winner];
    result = winningSide === "candidate" ? "lift" : "regression";
  }

  return {
    skill_name: key.skill_name,
    eval_id: key.eval_id,
    mode: key.mode,
    baseline_ref: key.baseline_ref,
    candidate_ref: key.candidate_ref,
    judge_family: judgeFamily,
    blinding: key.blinding,
    winner_label: winner,
    winning_side: winner === "tie" ? "tie" : key.mapping[winner],
    result,
    recorded_at: new Date().toISOString().slice(0, 10),
  };
}

function runSelfTest() {
  const sampleEval = {
    skill_name: "demo",
    evals: [
      {
        id: 1,
        prompt: "Check behavior.",
        expected_output: "Deterministic response.",
        files: [],
        assertions: ["States exit code 0", "Avoids retries"],
      },
    ],
  };

  const baseline = "With-Skill: false\n<!-- skill: none -->\nI will retry twice.";
  const candidate = "With-Skill: true\n<!-- skill: demo -->\nExit code 0 with retries: 0.";

  const { packet, key } = buildBlindedPacket({
    evalFile: sampleEval,
    evalId: 1,
    mode: "with-vs-without",
    baselineText: baseline,
    candidateText: candidate,
    seed: "fixed-seed-1",
  });

  assert.equal(packet.includes("<!-- skill:"), false, "Packet must strip HTML skill comments");
  assert.equal(packet.includes("With-Skill:"), false, "Packet must strip variant header labels");
  assert.equal(packet.includes("## Variant A"), true, "Packet must include Variant A");
  assert.equal(packet.includes("## Variant B"), true, "Packet must include Variant B");

  const candidateLabel = key.mapping.A === "candidate" ? "A" : "B";
  const baselineLabel = candidateLabel === "A" ? "B" : "A";

  const lift = unblindVerdict({ key, winner: candidateLabel, judgeFamily: "cross-family:test" });
  assert.equal(lift.result, "lift", "Candidate winning must score as lift");

  const regression = unblindVerdict({ key, winner: baselineLabel, judgeFamily: "cross-family:test" });
  assert.equal(regression.result, "regression", "Baseline winning must score as regression");

  const zeroLift = unblindVerdict({ key, winner: "tie", judgeFamily: "cross-family:test" });
  assert.equal(zeroLift.result, "zero-lift", "Tie must score as zero-lift");

  // Verify file round-trip
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-ab-selftest-"));
  try {
    const keyPath = path.join(tmpDir, "key.json");
    fs.writeFileSync(keyPath, JSON.stringify(key, null, 2));
    const parsedKey = JSON.parse(fs.readFileSync(keyPath, "utf8"));
    const decoded = unblindVerdict({ key: parsedKey, winner: candidateLabel });
    assert.equal(decoded.result, "lift");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log("PASS  eval-ab.mjs self-test passed (blinding, stripping, lift/zero-lift/regression)");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["self-test"]) {
    runSelfTest();
    return;
  }

  const command = args._[0];
  if (command === "packet") {
    for (const req of ["evals", "eval-id", "mode", "baseline", "candidate", "out-packet", "out-key"]) {
      if (!args[req]) {
        throw new Error(`Missing required flag --${req}`);
      }
    }
    const evalFile = JSON.parse(fs.readFileSync(args.evals, "utf8"));
    const evalId = Number(args["eval-id"]);
    const baselineText = fs.readFileSync(args.baseline, "utf8");
    const candidateText = fs.readFileSync(args.candidate, "utf8");
    const { packet, key } = buildBlindedPacket({
      evalFile,
      evalId,
      mode: args.mode,
      baselineText,
      candidateText,
      baselineRef: args["baseline-ref"] || (args.mode === "with-vs-without" ? "none" : "origin/main"),
      candidateRef: args["candidate-ref"] || "HEAD",
      seed: args.seed,
    });
    fs.mkdirSync(path.dirname(args["out-packet"]), { recursive: true });
    fs.mkdirSync(path.dirname(args["out-key"]), { recursive: true });
    fs.writeFileSync(args["out-packet"], packet, "utf8");
    fs.writeFileSync(args["out-key"], `${JSON.stringify(key, null, 2)}\n`, "utf8");
    console.log(`Wrote blinded packet to ${args["out-packet"]} and sealed key to ${args["out-key"]}`);
    return;
  }

  if (command === "unblind") {
    if (!args.key || !args.winner) {
      throw new Error("Missing required flags --key and --winner");
    }
    const key = JSON.parse(fs.readFileSync(args.key, "utf8"));
    const record = unblindVerdict({
      key,
      winner: args.winner,
      judgeFamily: args["judge-family"] || "unspecified",
    });
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  throw new Error("Usage: eval-ab.mjs <packet|unblind|--self-test> [options]");
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`ERROR  ${err.message}`);
    process.exit(1);
  }
}
