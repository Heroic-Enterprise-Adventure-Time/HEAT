// The pipeline's migration step, scripts/migrate.sh, and the reading of the
// function's answer, scripts/migrate-report.mjs (decision 0068), with a
// stand-in for the AWS CLI on the PATH: no AWS and no stack. Run by
// `npm test` (test:scripts).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { exitCode, parseReport, summary } from "./migrate-report.mjs";

const SCRIPT = fileURLToPath(new URL("migrate.sh", import.meta.url));
const VERSION = "0123456789abcdef0123456789abcdef01234567";
const PREVIOUS = "fedcba9876543210fedcba9876543210fedcba98";

const report = (over = {}) => ({
  version: VERSION,
  more: false,
  migrations: [{ name: "0001-the-journal-begins", state: "open", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 0, changed: 0 } }],
  ...over,
});

// The stand-in: answers the nth call with answer-<n>.json, and with the
// function error in error-<n> when there is one, as `--query FunctionError
// --output text` prints it; it logs each call's arguments.
const FAKE_AWS = `#!/bin/sh
n=$(( $(cat "$FAKE_AWS_DIR/calls" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$FAKE_AWS_DIR/calls"
echo "$*" >> "$FAKE_AWS_DIR/args"
for out; do :; done
cp "$FAKE_AWS_DIR/answer-$n.json" "$out"
if [ -f "$FAKE_AWS_DIR/error-$n" ]; then cat "$FAKE_AWS_DIR/error-$n"; else echo None; fi
`;

/** Runs the step against answers given in order, each a report, a string as sent, or { error, payload } for a function error. */
function run(answers, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "heat-migrate-"));
  writeFileSync(join(dir, "aws"), FAKE_AWS, { mode: 0o755 });
  answers.forEach((a, i) => {
    const n = i + 1;
    if (a && typeof a === "object" && "error" in a) {
      writeFileSync(join(dir, `error-${n}`), `${a.error}\n`);
      writeFileSync(join(dir, `answer-${n}.json`), a.payload);
    } else {
      writeFileSync(join(dir, `answer-${n}.json`), typeof a === "string" ? a : JSON.stringify(a));
    }
  });
  const summaryFile = join(dir, "summary.md");
  writeFileSync(summaryFile, "");
  const result = spawnSync("sh", [SCRIPT, "heat-sb470-migrate"], {
    env: { ...process.env, ...env, FAKE_AWS_DIR: dir, GITHUB_STEP_SUMMARY: summaryFile, PATH: `${dir}${delimiter}${process.env.PATH}` },
    encoding: "utf8",
  });
  const read = (f) => {
    try {
      return readFileSync(join(dir, f), "utf8");
    } catch {
      return "";
    }
  };
  return { status: result.status, stderr: result.stderr, summary: read("summary.md"), args: read("args").trim().split("\n").filter(Boolean) };
}

test("a run with nothing more to do invokes once, at the live alias, and writes the table", () => {
  const r = run([report()]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.args.length, 1);
  assert.match(r.args[0], /lambda invoke --function-name heat-sb470-migrate --qualifier live /);
  assert.match(r.args[0], /--cli-read-timeout 330 /);
  assert.match(r.args[0], /--query FunctionError --output text /);
  assert.match(r.summary, /invocation 1 \(deploy `0123456789ab`\)/);
  assert.match(r.summary, /\| `0001-the-journal-begins` \| open \| yes \| 1 \| `0123456789ab` \| 0 \| 0 \|/);
});

test("invokes again while the function answers that there is more to do", () => {
  const paused = report({ more: true, migrations: [{ name: "0001-big", state: "paused", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 100, changed: 40 } }] });
  const done = report({ migrations: [{ name: "0001-big", state: "open", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 250, changed: 90 } }] });
  const r = run([paused, paused, done]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.args.length, 3);
  assert.match(r.summary, /invocation 1[\s\S]*More to do[\s\S]*invocation 2[\s\S]*invocation 3[\s\S]*\| 250 \| 90 \|/);
});

test("fails, naming it, when a migration fails", () => {
  const r = run([report({ failed: { name: "0002-move", error: "User: arn:aws:sts::123456789012:assumed-role/x is not authorized" }, migrations: [] })]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /a data migration failed/);
  assert.match(r.summary, /\*\*Failed:\*\* `0002-move`: User: arn:aws:sts::\(account\):assumed-role\/x is not authorized/);
  assert.doesNotMatch(r.summary, /123456789012/);
});

test("fails when the function throws, which Lambda answers with 200 and FunctionError, and keeps no account id", () => {
  const r = run([{ error: "Unhandled", payload: JSON.stringify({ errorType: "AccessDeniedException", errorMessage: "arn:aws:iam::123456789012:role/heat-sb470-migrate" }) }]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the migrate function failed \(Unhandled\)/);
  assert.match(r.summary, /AccessDeniedException/);
  assert.doesNotMatch(r.summary, /123456789012/);
});

test("fails on an answer that is not the function's", () => {
  for (const bad of ["not json", JSON.stringify({ more: false }), JSON.stringify(report({ version: "main" })), JSON.stringify(report({ migrations: [{ name: "x", state: "open", ran: true, passes: 1 }] }))]) {
    const r = run([bad]);
    assert.equal(r.status, 1, bad);
    assert.match(r.summary, /\*\*Failed:\*\*/, bad);
  }
});

test("gives up after MIGRATE_MAX_INVOCATIONS answers of more to do", () => {
  const paused = report({ more: true });
  const r = run([paused, paused, paused], { MIGRATE_MAX_INVOCATIONS: "2" });
  assert.equal(r.status, 1);
  assert.equal(r.args.length, 2);
  assert.match(r.stderr, /still had more to do after 2 invocations/);
});

test("the report's reading: an empty list is nothing to do, and the exit follows the report", () => {
  const empty = report({ migrations: [] });
  assert.match(summary(parseReport(JSON.stringify(empty)), 1), /No migrations in the list: nothing to do\./);
  assert.equal(exitCode(empty), 0);
  assert.equal(exitCode(report({ more: true })), 10);
  assert.equal(exitCode(report({ failed: { name: "0001-a", error: "e" } })), 1);
  assert.equal(parseReport(JSON.stringify(report({ migrations: [{ name: "0001-a", state: "pending", ran: false, passes: 0 }] }))).migrations[0].state, "pending");
  assert.throws(() => parseReport(JSON.stringify(report({ migrations: [{ name: "0001-a", state: "done", ran: true, passes: 1 }] }))), /0001-a's state/);
  assert.throws(() => parseReport(JSON.stringify(report({ migrations: [{ name: "0001-a", state: "open", ran: true, passes: 1, lastPass: { version: PREVIOUS, scanned: -1, changed: 0 } }] }))), /last pass/);
});
