import { randomUUID } from "node:crypto";

import { parameter, signIn } from "./sign-in.mjs";

/**
 * Gives a test user's camp on a sandbox stack resources, for play-testing
 * (decision 0067): signs in as the user through the base pool's ci client and
 * calls the stack's POST /playtest/grant, which only a sandbox stack has. The
 * grant goes to the signed-in user's own camp, up to its warehouse's cap, and
 * is written to the ledger like every other credit.
 *
 * Usage: E2E_PASSWORD=<password> node scripts/playtest-grant.mjs --issue <n> --username <email>
 *          [--location <id>] [--resource <material>=<amount> ...]
 *
 * With no --resource it fills every material to the cap. Without --location
 * it grants at the starting location. The stack's api_url and app_client_id
 * are read from its parameters under /heat/heat-sb<issue>/ through the plan
 * role's profile (docs/process/development.md, rule 15). The password comes
 * from the environment, never from an argument.
 */

/** The command line's grant: the stack, the user, the location if named, and the resources if named. */
export function parseArgs(argv) {
  const usage = "usage: E2E_PASSWORD=<password> node scripts/playtest-grant.mjs --issue <n> --username <email> [--location <id>] [--resource <material>=<amount> ...]";
  const parsed = { resources: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value\n${usage}`);
    if (flag === "--issue") {
      if (!/^[1-9][0-9]*$/.test(value)) throw new Error(`--issue is an issue number, not ${value}`);
      parsed.issue = value;
    } else if (flag === "--username") {
      parsed.username = value;
    } else if (flag === "--location") {
      parsed.location = value;
    } else if (flag === "--resource") {
      const match = /^([a-z]+(?:-[a-z]+)*)=([1-9][0-9]*)$/.exec(value);
      if (!match) throw new Error(`--resource is <material>=<amount above zero>, not ${value}`);
      if (parsed.resources.some((r) => r.material === match[1])) throw new Error(`--resource names ${match[1]} once`);
      parsed.resources.push({ material: match[1], amount: Number(match[2]) });
    } else {
      throw new Error(`unknown option ${flag}\n${usage}`);
    }
  }
  if (!parsed.issue || !parsed.username) throw new Error(usage);
  return parsed;
}

async function main() {
  const { issue, username, location, resources } = parseArgs(process.argv.slice(2));
  const password = process.env.E2E_PASSWORD;
  if (!password) throw new Error("E2E_PASSWORD must be set: $env:E2E_PASSWORD = Read-Host -MaskInput");
  const stack = `heat-sb${issue}`;
  // The engine only when it is needed, so the parsing above runs without its build.
  const at = location ?? (await import("@heat/engine")).STARTING_LOCATION;
  // The stage's invoke URL ends in a slash.
  const apiUrl = parameter(stack, "api_url").replace(/\/$/, "");
  const token = await signIn(parameter(stack, "app_client_id"), username, password);
  const body = { location: at, requestId: randomUUID(), ...(resources.length > 0 ? { resources } : {}) };
  const response = await fetch(`${apiUrl}/playtest/grant`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (response.status !== 200) throw new Error(`${stack} refused the grant with ${response.status}: ${answer.message ?? JSON.stringify(answer)}`);
  const list = (rewards) => rewards.map((r) => `${r.amount} ${r.material}`).join(", ") || "nothing";
  console.log(`granted ${username} at ${answer.location} on ${stack}, warehouse level ${answer.warehouseLevel}`);
  console.log(`credited: ${list(answer.credited)}; lost at the cap: ${list(answer.lost)}`);
  console.log(`holdings: ${answer.holdings.map((h) => `${h.balance} ${h.material}`).join(", ")}`);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
