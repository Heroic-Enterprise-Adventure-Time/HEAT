// The grant script's reading of its command line, with no AWS and no stack
// (decision 0067). Run by `npm test` (test:scripts).
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseArgs } from "./playtest-grant.mjs";

const user = ["--issue", "362", "--username", "player1@heat-sb.dcg-games.com"];

test("a stack and a user alone fill every material at the starting location", () => {
  assert.deepEqual(parseArgs(user), { issue: "362", username: "player1@heat-sb.dcg-games.com", resources: [] });
});

test("a location and resources are taken as named, in order", () => {
  assert.deepEqual(parseArgs([...user, "--location", "highcrag", "--resource", "copper-ore=40", "--resource", "pine-logs=5"]), {
    issue: "362",
    username: "player1@heat-sb.dcg-games.com",
    location: "highcrag",
    resources: [
      { material: "copper-ore", amount: 40 },
      { material: "pine-logs", amount: 5 },
    ],
  });
});

test("refuses a resource that is not <material>=<amount above zero>", () => {
  for (const bad of ["copper-ore", "copper-ore=0", "copper-ore=-3", "copper-ore=1.5", "Copper-ore=3", "copper-=3", "-ore=3", "copper--ore=3", "=3"]) {
    assert.throws(() => parseArgs([...user, "--resource", bad]), /--resource is <material>=<amount above zero>/, bad);
  }
});

test("refuses a material named twice, which the route refuses too", () => {
  assert.throws(() => parseArgs([...user, "--resource", "copper-ore=1", "--resource", "copper-ore=2"]), /--resource names copper-ore once/);
});

test("refuses an issue that is not a number, so no name but heat-sb<issue> is ever built", () => {
  assert.throws(() => parseArgs(["--issue", "dev", "--username", "u"]), /--issue is an issue number/);
});

test("refuses a missing stack or user, an option with no value, and an unknown option", () => {
  assert.throws(() => parseArgs(["--username", "u"]), /usage:/);
  assert.throws(() => parseArgs(["--issue", "362"]), /usage:/);
  assert.throws(() => parseArgs(["--issue", "362", "--username"]), /--username needs a value/);
  assert.throws(() => parseArgs([...user, "--stack", "heat-dev"]), /unknown option --stack/);
});
