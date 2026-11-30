// The migrate function's answer, read for the pipeline's step
// (scripts/migrate.sh, decision 0068): checked against what the function
// writes before any of it is used, written to the job's summary as a table,
// and turned into the step's exit.
//
// Usage: node scripts/migrate-report.mjs <answer.json> <invocation>
//   exits 0 when the run is done, 10 when the function answered that there is
//   more to do, and 1 when a migration failed or the answer is not the
//   function's. The table goes to stdout, which the script appends to
//   $GITHUB_STEP_SUMMARY.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STATES = new Set(["complete", "open", "paused", "pending"]);
const NAME = /^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^[0-9a-f]{40}$/;
const COUNT = (n) => Number.isSafeInteger(n) && n >= 0;

/** The report the function answers, refused whole unless every field is as packages/hub/src/migrations/runner.ts writes it. */
export function parseReport(text) {
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    throw new Error("the answer is not JSON");
  }
  const refuse = (what) => {
    throw new Error(`the answer is not the migrate function's: ${what}`);
  };
  if (typeof report !== "object" || report === null || Array.isArray(report)) refuse("not an object");
  if (typeof report.version !== "string" || !VERSION.test(report.version)) refuse("version");
  if (typeof report.more !== "boolean") refuse("more");
  if (!Array.isArray(report.migrations)) refuse("migrations");
  if (report.failed !== undefined) {
    const { failed } = report;
    if (typeof failed !== "object" || failed === null || typeof failed.name !== "string" || typeof failed.error !== "string") refuse("failed");
  }
  for (const m of report.migrations) {
    if (typeof m !== "object" || m === null) refuse("a migration");
    if (typeof m.name !== "string" || !NAME.test(m.name)) refuse("a migration's name");
    if (!STATES.has(m.state)) refuse(`${m.name}'s state`);
    if (typeof m.ran !== "boolean" || !COUNT(m.passes)) refuse(`${m.name}'s run`);
    if (m.lastPass !== undefined) {
      const p = m.lastPass;
      if (typeof p !== "object" || p === null || typeof p.version !== "string" || !VERSION.test(p.version) || !COUNT(p.scanned) || !COUNT(p.changed)) refuse(`${m.name}'s last pass`);
    }
  }
  return report;
}

/**
 * A cell of the summary: the text a person reads, with nothing that would
 * break the row, and no account id, which an access denial's ARN carries and
 * the public repository's run pages must not.
 */
const cell = (text) =>
  String(text)
    .replace(/[|\r\n`<>]/g, " ")
    .replace(/\d{12}/g, "(account)");

/** The summary for one invocation: each migration's state, its passes and its last pass's counts. */
export function summary(report, invocation) {
  const lines = [`#### Data migrations, invocation ${invocation} (deploy \`${report.version.slice(0, 12)}\`)`, ""];
  if (report.migrations.length === 0) {
    lines.push("No migrations in the list: nothing to do.");
  } else {
    lines.push("| Migration | State | Ran now | Passes | Last pass by | Scanned | Changed |", "| --- | --- | --- | --- | --- | --- | --- |");
    for (const m of report.migrations) {
      const p = m.lastPass;
      lines.push(`| \`${m.name}\` | ${m.state} | ${m.ran ? "yes" : "no"} | ${m.passes} | ${p ? `\`${p.version.slice(0, 12)}\`` : ""} | ${p ? p.scanned : ""} | ${p ? p.changed : ""} |`);
    }
  }
  if (report.failed) lines.push("", `**Failed:** \`${cell(report.failed.name)}\`: ${cell(report.failed.error)}`);
  else if (report.more) lines.push("", "More to do: invoking again.");
  return `${lines.join("\n")}\n`;
}

/** The step's exit for a report: done, more to do, or failed. */
export function exitCode(report) {
  if (report.failed) return 1;
  return report.more ? 10 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, invocation = "1"] = process.argv.slice(2);
  try {
    const report = parseReport(readFileSync(file, "utf8"));
    process.stdout.write(summary(report, invocation));
    process.exitCode = exitCode(report);
  } catch (e) {
    process.stdout.write(`#### Data migrations, invocation ${invocation}\n\n**Failed:** ${cell(e.message)}\n`);
    process.exitCode = 1;
  }
}
