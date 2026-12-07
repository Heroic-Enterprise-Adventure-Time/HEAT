import { setTimeout as sleep } from "node:timers/promises";

import { parameter, signIn } from "./sign-in.mjs";

/**
 * The stack test: signs in to the base pool as a test user through the ci
 * client, then drives the adventure loop through the stack's HTTP API,
 * exactly as a client would, and checks what the hub answers against the
 * engine, the same check the hub's own test makes against DynamoDB Local:
 * start, submit with the hub's replay, settlement against the real tables
 * and the real replay bucket, the timeline read back, and the version of
 * both routes, /graphql and /previous/graphql (Issue-114).
 * The run summary of every push shows it passing against the real gateway,
 * authorizer, IAM path and tables (decision 0018). Every mutation takes one
 * input object and answers a result union, read by __typename as the client
 * reads it; the engine's closed sets travel as the schema's UPPER_CASE enum
 * values (docs/standards/graphql.md, rules 4 to 6).
 *
 * Usage: E2E_PASSWORD=<password> node scripts/e2e.mjs --issue <n> --username <email>
 *        E2E_PASSWORD=<password> node scripts/e2e.mjs --stack heat-dev --username <email>
 *        node scripts/e2e.mjs --stack heat-prod --anonymous
 *
 * With --anonymous the test stops after the checks that need no token: the
 * page, config.json, the managed login page, the hand-off to Google and the
 * authorizer's 401, and the playtest route's answer without a token: 401 on
 * a sandbox stack, 404 on dev and prod, which have no such route (decision
 * 0067). That is prod's smoke test (Issue-41): prod has no
 * password-flow client and no test user, so nothing signs in and nothing is
 * written to its tables; the same commit ran the whole loop in dev, and the
 * authenticated check on prod is the owner's own Google sign-in.
 *
 * The site URL, the API's own URL and the app client id are read from the stack's parameters,
 * /heat/heat-sb<issue>/ for a sandbox stack and /heat/<stack>/ for a
 * permanent environment (Issue-40's smoke test is this script against
 * heat-dev), and every call but the playtest route's anonymous one goes
 * through the stack's hostname,
 * as the browser's will: the page at /, config.json, and /graphql behind
 * CloudFront, which proves that the Authorization header crosses it. The
 * authenticated run imports the engine, downloaded code, so the workflow runs
 * it in a job that holds no role and hands it E2E_SITE_URL, E2E_API_URL and
 * E2E_CI_CLIENT_ID by environment (docs/process/best-practices.md, rule 13;
 * decision 0046). Without them it reads the parameters with whatever AWS
 * credentials are in the environment: the plan role on a laptop, the apply
 * role for prod's anonymous run, which imports nothing downloaded.
 * The password comes from the environment, never from an argument, so it
 * is in no process list and no log. In the workflow the user is minted for
 * the stack by scripts/e2e-user.sh; on a laptop it is player1 and the
 * owner's password. Sign-in is Cognito's unauthenticated InitiateAuth
 * call, made directly, so the password never reaches a shell
 * (scripts/sign-in.mjs).
 */

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const issue = opt("issue");
const stack = opt("stack") ?? (issue ? `heat-sb${issue}` : undefined);
const username = opt("username");
const password = process.env.E2E_PASSWORD;
const anonymousOnly = args.includes("--anonymous");
if (!stack || (!anonymousOnly && (!username || !password))) {
  console.error("usage: E2E_PASSWORD=<password> node scripts/e2e.mjs (--issue <n> | --stack <name>) (--username <email> | --anonymous)");
  process.exit(2);
}

const siteUrl = process.env.E2E_SITE_URL ?? parameter(stack, "site_url");
// The API's own URL, without the distribution in front: only for the check
// that dev and prod have no playtest route, which the site would not send to
// the API there at all (decision 0067). The stage's invoke URL ends in a slash.
const apiUrl = (process.env.E2E_API_URL ?? parameter(stack, "api_url")).replace(/\/$/, "");
// prod writes no app_client_id parameter, because it has no ci client.
const clientId = anonymousOnly ? undefined : (process.env.E2E_CI_CLIENT_ID ?? parameter(stack, "app_client_id"));
const graphqlUrl = `${siteUrl}/graphql`;
// The deploy before the current one, at its own route (decision 0030).
const previousUrl = `${siteUrl}/previous/graphql`;
// A sandbox stack's grant of resources (decision 0067), through the site as
// every other call is.
const sandbox = stack.startsWith("heat-sb");
const grantUrl = `${siteUrl}/playtest/grant`;

async function graphql(token, query, variables = {}, headers = {}, url = graphqlUrl) {
  const started = performance.now();
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify({ query, variables }),
  });
  const ms = Math.round(performance.now() - started);
  // 400 is GraphQL's own refusal of a document, a field the deploy does not
  // have among them, and carries its errors like any answer.
  if (response.status !== 200 && response.status !== 400) throw new Error(`HTTP ${response.status} from ${url}: ${await response.text()}`);
  return { ...(await response.json()), ms };
}

/** One call of a sandbox stack's grant (decision 0067), as the player: the status and the body it answered. */
async function grantOf(token, request) {
  const response = await fetch(grantUrl, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(request) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

const check = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`ok: ${message}`);
};

// The site before the API: the page, the client's configuration, and the
// authorizer refusing an anonymous call through the same hostname.
const page = await fetch(`${siteUrl}/`);
check(page.status === 200 && (await page.text()).includes("<heat-root>"), `GET ${siteUrl}/ serves the page`);
const configResponse = await fetch(`${siteUrl}/config.json`);
const config = configResponse.status === 200 ? await configResponse.json() : {};
check(config.graphqlPath === "/graphql", `GET ${siteUrl}/config.json names the API path`);
check(typeof config.clientId === "string" && config.clientId.length > 0 && /^https:\/\/auth\./.test(config.loginHost ?? ""), `config.json names the browser client and the login host ${config.loginHost}`);
// Email and password beside Google in a sandbox stack only (Issue-86): dev
// and prod are Google only.
const passwordExpected = sandbox;
check(config.passwordSignIn === passwordExpected, `config.json says password sign-in is ${passwordExpected ? "offered" : "not offered"} (got ${config.passwordSignIn})`);
// The deploy's version, the commit the workflow deployed (decision 0030);
// the authenticated half checks that the hub carries the same one.
check(/^[0-9a-f]{40}$/.test(config.version ?? ""), `config.json names the deploy's version ${config.version}`);

// Sign-in as the browser does it, up to Google's door: the managed login
// page renders for this stack's client and its callback, which proves the
// client, its branding style and the domain together; and the authorize
// endpoint with identity_provider=Google answers a redirect to Google, which
// proves the provider and the owner's Google client id are wired up. Nothing
// here signs in: that needs a Google account and a browser.
const loginPage = await fetch(`${config.loginHost}/login?client_id=${config.clientId}&response_type=code&redirect_uri=${encodeURIComponent(siteUrl)}`);
check(loginPage.status === 200, `the managed login page answers for the browser client at ${config.loginHost} (got ${loginPage.status})`);
const authorize = await fetch(`${config.loginHost}/oauth2/authorize?client_id=${config.clientId}&response_type=code&scope=openid+email+profile&identity_provider=Google&redirect_uri=${encodeURIComponent(siteUrl)}`, { redirect: "manual" });
const toGoogle = authorize.status === 302 && /^https:\/\/accounts\.google\.com\//.test(authorize.headers.get("location") ?? "");
check(toGoogle, `the authorize endpoint sends the browser to Google (got ${authorize.status} ${authorize.headers.get("location")?.split("?")[0] ?? ""})`);
const anonymous = await fetch(graphqlUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: "{ __typename }" }) });
check(anonymous.status === 401, `POST ${graphqlUrl} without a token is refused with 401 (got ${anonymous.status})`);
// The playtest route exists on a sandbox stack alone (decision 0067): there
// the authorizer refuses it without a token; on dev and prod the API has no
// such route and answers 404 before any authorizer, whatever is sent.
const playtestRoute = await fetch(`${apiUrl}/playtest/grant`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
const playtestExpected = sandbox ? 401 : 404;
check(playtestRoute.status === playtestExpected, `POST ${apiUrl}/playtest/grant without a token answers ${playtestExpected}, ${sandbox ? "a sandbox stack's route behind the authorizer" : "no such route"} (got ${playtestRoute.status})`);

if (anonymousOnly) {
  console.log("anonymous checks passed; nothing signed in and nothing written (--anonymous)");
  process.exit(0);
}

// The engine only from here on: the authenticated half compares the hub's
// result with its own replay, so the anonymous run needs no engine build.
const { replay, levelForXp, bonusChance, craftingLevel, craftMakes, craftTakes, FACILITIES, ITEM_EFFECTS, JOBS, location, RECIPES, recruitCost, STARTING_LOCATION, warehouseCapacity } = await import("@heat/engine");

// What the checks compare the hub's answers with is the engine's content,
// read here and never copied (docs/standards/typescript.md, rule 29): the
// starting location, the two jobs run, what a recruit, the mine and a
// facility that crafts cost, and the recipes crafted.
// A material travels as the schema's UPPER_CASE enum value (graphql.md, rule 4).
const at = STARTING_LOCATION;
const wire = (id) => id.toUpperCase().replaceAll("-", "_");
const amountOf = (cost, material) => cost.find((c) => c.material === material).amount;
const priced = (cost) => cost.map((c) => `${c.amount} ${c.material}`).join(" and ");
const recruitAt = (unitType) => location(at).recruits.find((r) => r.unitType === unitType);
// What each costs a camp with a hero alive: a villager is free only when none is.
const villagerTimber = amountOf(recruitCost(recruitAt("villager"), 1), "pine-logs");
const fighterOre = amountOf(recruitCost(recruitAt("fighter"), 1), "copper-ore");
const [mineFirst, mineSecond] = FACILITIES.mine.levels;
const mineStone = amountOf(mineSecond.cost, "stone");
const smelt = RECIPES["smelt-copper"];
const sword = RECIPES["forge-copper-sword"];

const token = await signIn(clientId, username, password);
console.log(`signed in as ${username} through client ${clientId}`);

// An apply can finish with the previous version still answering /graphql, 53
// and 78 seconds after the alias moved in the two runs measured, and both
// versions in turn within one test (Issue-232). So the test waits until the
// live route has answered this deploy's version several times in a row, then
// says how long that took, which measures the lag on every run. A deploy
// whose version never arrives fails here, naming both.
const versionAnswersInARow = 10;
const versionPollMs = 2_000;
const versionWaitMs = 5 * 60_000;
const waitStarted = performance.now();
const waited = () => Math.round((performance.now() - waitStarted) / 1000);
const otherAnswers = new Set();
const others = () => [...otherAnswers].join(", ") || "none";
for (let inARow = 0; inARow < versionAnswersInARow; ) {
  if (performance.now() - waitStarted > versionWaitMs) {
    throw new Error(`/graphql did not answer config.json's version ${config.version} ${versionAnswersInARow} times in a row within ${waited()} s; other answers: ${others()}`);
  }
  const reply = await graphql(token, `{ version }`);
  if (reply.data?.version === config.version) {
    inARow += 1;
  } else {
    inARow = 0;
    otherAnswers.add(reply.data?.version ?? JSON.stringify(reply.errors) ?? "no version");
  }
  if (inARow < versionAnswersInARow) await sleep(versionPollMs);
}
console.log(`ok: /graphql answered this deploy's version ${versionAnswersInARow} times in a row after ${waited()} s; other answers on the way: ${others()}`);

// First sign-in makes the profile, and a repeat changes nothing; the
// client calls joinGame after every sign-in in the same way.
const joined = await graphql(token, `mutation { joinGame { __typename ... on JoinGameSuccess { player { id name } } } }`);
const joinedPlayer = joined.data?.joinGame?.player;
check(!joined.errors && joinedPlayer?.id && joinedPlayer.name === joinedPlayer.id, `joinGame answered the profile, named with the player's id (${joined.ms} ms)`);

/** The success's field of a mutation's answer, or null when the hub refused it. */
const success = (reply, mutation, field) => (reply.data?.[mutation]?.__typename === `${mutation[0].toUpperCase()}${mutation.slice(1)}Success` ? reply.data[mutation][field] : null);
/** The engine's value behind a schema enum value: `PINE_LOGS` is `pine-logs` (docs/standards/graphql.md, rule 4). */
const engineValue = (value) => value.toLowerCase().replaceAll("_", "-");
/** The engine's spelling of the schema's enum values, to compare what the hub answered with what the engine computes. */
const engineRewards = (rewards) => rewards.map((r) => ({ material: engineValue(r.material), amount: r.amount }));

// A permanent environment's test user keeps its records between runs, and a
// stack's keeps them between pushes, so an adventure left open by a run that
// failed between its start and its submit would refuse every later start and
// keep its villager from retiring. Close whatever is open first, the way the
// client does (decision 0030): submit to the current route, then to the
// previous one, and discard when both say EngineUpdated.
const submitMutation = `mutation($id: ID!, $log: [OverrideInput!]!) { submitAdventure(input: { adventureId: $id, overrides: $log }) { __typename ... on Error { message } ... on SubmitAdventureSuccess { adventure { id status result { outcome rewards { material amount } credited { material amount } lost { material amount } heroes { heroId xpGained xp level dead } } } } } }`;
const discardMutation = `mutation($id: ID!) { discardAdventure(input: { adventureId: $id }) { __typename ... on Error { message } ... on DiscardAdventureSuccess { adventure { id status } } } }`;
const before = await graphql(token, `{ me { openAdventure { id } } }`);
const leftover = before.data?.me?.openAdventure?.id;
if (leftover) {
  let closed = await graphql(token, submitMutation, { id: leftover, log: [] });
  if (closed.data?.submitAdventure?.__typename === "EngineUpdated") {
    closed = await graphql(token, submitMutation, { id: leftover, log: [] }, {}, previousUrl);
  }
  let adventure = success(closed, "submitAdventure", "adventure");
  if (!adventure) {
    closed = await graphql(token, discardMutation, { id: leftover });
    adventure = success(closed, "discardAdventure", "adventure");
  }
  check(adventure?.status === "SETTLED" || adventure?.status === "DISCARDED", `closed the adventure ${leftover} that an earlier run left open: ${JSON.stringify(closed.data)} (${closed.ms} ms)`);
}

// The free villager (Issue-81). A sandbox stack's user meets a new camp
// and recruits; a test user that kept its villager from an earlier run
// (dev's, or a stack's after an earlier push) goes straight to the fighter.
const campQuery = `{ me { camps { location livingHeroes activeHeroes } heroes { id unitType status location } } }`;
const camp = await graphql(token, campQuery);
const startingCamp = camp.data?.me?.camps?.find((c) => c.location === at);
check(!camp.errors && startingCamp, `me shows the starting camp: ${JSON.stringify(startingCamp)} (${camp.ms} ms)`);

// Unlocks and the second location (Issue-351, decision 0059). The road's
// unlock is granted by a job of Millbrook's caravan hub (Issue-352), and this
// test's user never builds the hub: it builds the mine and nothing else, on a
// sandbox stack and on dev alike. So it holds no unlock, has the starting
// camp alone, and a recruit at Highcrag is refused as the client's defect, by
// the read of the player's unlocks. What is behind the unlock, the job
// settled, the camp it opens and a recruit there, is proven by the hub's
// data-layer tests, and on a stack by hand, as a base test user whose camp
// was played up to the hub (docs/process/development.md, rule 5).
const unlocks = await graphql(token, `{ me { unlocks { unlock earnedAt adventureId } camps { location } } }`);
check(!unlocks.errors && unlocks.data?.me?.unlocks?.length === 0, `me holds no unlock: ${JSON.stringify(unlocks.data?.me?.unlocks)} (${unlocks.ms} ms)`);
check(unlocks.data.me.camps.map((c) => c.location).join() === at, `the starting camp is the player's only camp: ${JSON.stringify(unlocks.data.me.camps)}`);
const lockedRecruit = await graphql(token, `mutation($id: UUID!) { recruitHero(input: { location: "highcrag", unitType: FIGHTER, requestId: $id }) { __typename } }`, { id: crypto.randomUUID() });
check(lockedRecruit.data?.recruitHero === null && lockedRecruit.errors?.[0]?.extensions?.code === "BAD_USER_INPUT", `a recruit at Highcrag, which the player has not unlocked, is BAD_USER_INPUT: ${JSON.stringify(lockedRecruit.errors?.[0]?.message)} (${lockedRecruit.ms} ms)`);
const recruitFields = `__typename ... on Error { message } ... on InsufficientResources { short { material amount balance } } ... on RecruitHeroSuccess { hero { id unitType spriteSet name status } }`;
const recruitMutation = `mutation($id: UUID!) { recruitHero(input: { location: "${at}", unitType: VILLAGER, requestId: $id }) { ${recruitFields} } }`;
if (startingCamp.livingHeroes === 0) {
  const requestId = crypto.randomUUID();
  const recruited = await graphql(token, recruitMutation, { id: requestId });
  const hero = success(recruited, "recruitHero", "hero");
  check(!recruited.errors && hero?.id === requestId && hero.unitType === "VILLAGER", `recruitHero gave the free villager ${hero?.name} in ${hero?.spriteSet} (${recruited.ms} ms)`);
  const repeated = await graphql(token, recruitMutation, { id: requestId });
  check(success(repeated, "recruitHero", "hero")?.id === requestId, `a repeat of the request answers the same hero (${repeated.ms} ms)`);
  const after = await graphql(token, campQuery);
  const counted = after.data?.me?.camps?.find((c) => c.location === at);
  check(counted?.livingHeroes === 1 && counted.activeHeroes === startingCamp.activeHeroes + 1, `the camp counts one living hero (${after.ms} ms)`);
} else {
  console.log(`the test user already has ${startingCamp.livingHeroes} living hero(es) at ${at}; checking the refusal only`);
}
// A fighter costs copper ore (Issue-82). Copper ore comes only from the mine's job,
// whose run below spends it on a fighter at once, so a camp starts each run
// short of it and the fighter is refused with what is short; a run that
// failed between the copper ore and the fighter leaves the copper ore, and the next skips it.
const oreAtStart = (await graphql(token, `{ me { camps { location holdings { material balance } } } }`)).data?.me?.camps?.find((c) => c.location === at)?.holdings?.find((h) => h.material === "COPPER_ORE")?.balance ?? 0;
if (oreAtStart < fighterOre) {
  const fighter = await graphql(token, `mutation($id: UUID!) { recruitHero(input: { location: "${at}", unitType: FIGHTER, requestId: $id }) { ${recruitFields} } }`, { id: crypto.randomUUID() });
  const refused = fighter.data?.recruitHero;
  check(!fighter.errors && refused?.__typename === "InsufficientResources" && refused.short?.[0]?.material === "COPPER_ORE" && refused.short[0].amount === fighterOre, `a fighter is refused for want of copper ore, as data: ${JSON.stringify(refused)} (${fighter.ms} ms)`);
} else {
  console.log(`the test user holds ${oreAtStart} copper ore from an earlier run; not checking the fighter's refusal`);
}

// Retirement (Issue-98), on a sandbox stack only: retire the living villager,
// which frees the next one, and recruit it. Dev's test user keeps its one
// villager, so its records do not gain a retired hero on every merge.
if (sandbox) {
  const living = await graphql(token, campQuery);
  const villager = living.data?.me?.heroes?.find((h) => h.status === "ALIVE");
  check(villager, `the camp has a living hero to retire (${living.ms} ms)`);
  const retireMutation = `mutation($id: ID!) { retireHero(input: { heroId: $id }) { __typename ... on Error { message } ... on RetireHeroSuccess { hero { id status retiredAt } } } }`;
  const retired = await graphql(token, retireMutation, { id: villager.id });
  check(!retired.errors && success(retired, "retireHero", "hero")?.status === "RETIRED", `retireHero retired ${villager.id} (${retired.ms} ms)`);
  const again = await graphql(token, retireMutation, { id: villager.id });
  check(success(again, "retireHero", "hero")?.retiredAt === success(retired, "retireHero", "hero").retiredAt, `a repeat of the retire answers the hero as it is (${again.ms} ms)`);
  const counts = (await graphql(token, campQuery)).data?.me?.camps?.find((c) => c.location === at);
  check(counts?.livingHeroes === 0, `the camp counts no living hero after the retire: ${JSON.stringify(counts)}`);
  const next = await graphql(token, recruitMutation, { id: crypto.randomUUID() });
  check(!next.errors && success(next, "recruitHero", "hero")?.status === "ALIVE", `the free villager is offered again and recruited: ${success(next, "recruitHero", "hero")?.name} (${next.ms} ms)`);

  // The playtest grant (decision 0067), a sandbox stack's alone: one hide,
  // which nothing else here earns or spends, so the test user's camp gains
  // one a run until the cap takes it. A repeat of the request credits nothing.
  const grantRequest = { location: at, requestId: crypto.randomUUID(), resources: [{ material: "hide", amount: 1 }] };
  const grant = () => grantOf(token, grantRequest);
  const hideOf = (body) => body.holdings?.find((h) => h.material === "hide")?.balance ?? 0;
  const granted = await grant();
  const gained = granted.body.credited?.length === 1 ? granted.body.credited[0] : granted.body.lost?.[0];
  check(granted.status === 200 && !granted.body.repeated && gained?.material === "hide" && gained.amount === 1, `POST ${grantUrl} granted one hide, credited or lost at the cap: ${JSON.stringify(granted.body)}`);
  const regranted = await grant();
  check(regranted.status === 200 && regranted.body.repeated === true && regranted.body.credited?.length === 0 && hideOf(regranted.body) === hideOf(granted.body), `a repeat of the grant credits nothing and leaves ${hideOf(granted.body)} hide`);
}

// A job (Issue-113, Issue-114): "Pine logs from the near woods" with the living
// villager, the snapshot stamped with the deploy's version. Pine logs rather
// than "Pick up sticks", the first job, because a lone villager clears it on
// every seed too, and it also runs a fight and credits two materials on the
// server; the wolves kill a lone villager on every seed (decision 0031).
const job = JOBS["timber-from-the-near-woods"].id;
const heroQuery = `{ me { camps { location holdings { material balance } } heroes { id unitType status location xp level } } }`;
const home = (await graphql(token, heroQuery)).data?.me;
const party = home?.heroes?.find((h) => h.status === "ALIVE" && h.location === at);
check(party?.unitType === "VILLAGER", `the camp has a living villager to send: ${party?.id}`);
const startFields = `__typename ... on Error { message } ... on AdventureOpen { adventureId } ... on Requires { missing { kind level } }`;
const startMutation = `mutation($requestId: UUID!, $heroIds: [ID!]!) { startAdventure(input: { requestId: $requestId, location: "${at}", jobId: "${job}", heroIds: $heroIds }) { ${startFields} ... on StartAdventureSuccess { adventure { id seed } } } }`;
const startId = crypto.randomUUID();
const start = await graphql(token, startMutation, { requestId: startId, heroIds: [party.id] });
check(!start.errors && success(start, "startAdventure", "adventure")?.id, `startAdventure set out on the pine logs job: ${JSON.stringify(start.data)} (${start.ms} ms)`);
const { id, seed } = success(start, "startAdventure", "adventure");

const open = await graphql(token, `{ me { openAdventure { id seed location version job { id name } snapshot { version jobId heroes { heroId unitType name spriteSet level stats { maxHealth speed damage traits { trait level } } } } } } }`);
const adventure = open.data?.me?.openAdventure;
check(!open.errors && adventure?.id === id && adventure.seed === seed && adventure.job?.id === job, `me shows the open adventure: ${adventure?.job?.name} at ${adventure?.location} (${open.ms} ms)`);
check(adventure.snapshot?.jobId === adventure.job.id && adventure.snapshot.heroes.length === 1 && adventure.snapshot.heroes[0].heroId === party.id && adventure.snapshot.heroes[0].unitType === "VILLAGER", `the snapshot holds the villager and the job: ${JSON.stringify(adventure.snapshot?.heroes)}`);
check(adventure.version === config.version && adventure.snapshot.version === config.version, `the adventure is stamped with config.json's version, so the hub and the client carry one (${adventure.version})`);

check(id === startId, `the adventure's id is the start's request id (${id})`);
const repeat = await graphql(token, startMutation, { requestId: startId, heroIds: [party.id] });
check(!repeat.errors && success(repeat, "startAdventure", "adventure")?.id === id, `a repeat of the start answers the adventure it started (${repeat.ms} ms)`);
const again = await graphql(token, startMutation, { requestId: crypto.randomUUID(), heroIds: [party.id] });
check(!again.errors && again.data?.startAdventure?.__typename === "AdventureOpen" && again.data.startAdventure.adventureId === id, `a second start is refused with AdventureOpen, naming the open one (${again.ms} ms)`);
const busy = await graphql(token, `mutation($id: ID!) { retireHero(input: { heroId: $id }) { __typename ... on HeroAdventuring { heroId } } }`, { id: party.id });
check(!busy.errors && busy.data?.retireHero?.__typename === "HeroAdventuring" && busy.data.retireHero.heroId === party.id, `the villager cannot retire while it is adventuring (${busy.ms} ms)`);

// The version header (decision 0030): the deploy's own gets no flag, any
// other gets outdated: true, through CloudFront and the gateway.
const current = await graphql(token, `{ me { id } }`, {}, { "heat-version": config.version });
check(current.extensions?.outdated === undefined, `a request carrying the deploy's version is not flagged (${current.ms} ms)`);
const stale = await graphql(token, `{ me { id } }`, {}, { "heat-version": "0".repeat(40) });
check(stale.extensions?.outdated === true, `a request carrying another version is flagged outdated (${stale.ms} ms)`);

// Submit with no overrides (Issue-114): the hub replays the run, stores the
// timeline and settles. Its result must be the engine's own replay of the
// snapshot and seed it issued, and the camp must hold what it credited.
// The snapshot's unit types and gathering traits are the schema's enum values; the engine replays it by its own.
const engineSnapshot = (snapshot) => ({
  ...snapshot,
  heroes: snapshot.heroes.map((h) => ({
    ...h,
    unitType: h.unitType.toLowerCase(),
    stats: { ...h.stats, traits: h.stats.traits.map((t) => ({ ...t, trait: t.trait.toLowerCase() })) },
  })),
});
const expected = replay(engineSnapshot(adventure.snapshot), seed, []).result;
const submitted = await graphql(token, submitMutation, { id, log: [] });
const settledAdventure = success(submitted, "submitAdventure", "adventure");
const result = settledAdventure?.result;
check(!submitted.errors && settledAdventure?.status === "SETTLED", `submitAdventure settled it: ${JSON.stringify(submitted.data)} (${submitted.ms} ms)`);
check(result.outcome === "COMPLETE" && expected.outcome === "complete", `the hub's verdict is the engine's: ${result.outcome}`);

const byMaterial = (a, b) => a.material.localeCompare(b.material);
const sorted = (rewards) => JSON.stringify([...rewards].sort(byMaterial));
check(sorted(engineRewards(result.rewards)) === sorted(expected.rewards), `the rewards are the job's pay and what its trees dropped: ${sorted(result.rewards)}`);
// The test user of dev keeps its warehouse between merges, so what the cap
// turns away is part of the check rather than a failure.
const added = (material) => [...result.credited, ...result.lost].filter((r) => r.material === material).reduce((n, r) => n + r.amount, 0);
check(result.rewards.every((r) => added(r.material) === r.amount), `every reward was credited or lost at the cap: credited ${sorted(result.credited)}, lost ${sorted(result.lost)}`);
const balance = (me, material) => me?.camps?.find((c) => c.location === at)?.holdings?.find((h) => h.material === material)?.balance ?? 0;
const after = (await graphql(token, heroQuery)).data?.me;
check(result.credited.every((r) => balance(after, r.material) === balance(home, r.material) + r.amount), `the camp's holdings rose by what was credited`);

const gained = expected.xp.find((x) => x.heroId === party.id)?.xp ?? 0;
const villager = after?.heroes?.find((h) => h.id === party.id);
check(gained > 0 && villager?.xp === party.xp + gained && villager.level === Math.max(party.level, levelForXp(party.xp + gained)) && villager.status === "ALIVE", `the villager came home with ${gained} XP, at level ${villager?.level} (${villager?.xp} XP)`);
const free = await graphql(token, `{ me { openAdventure { id } } }`);
check(free.data?.me?.openAdventure === null, `no adventure is open after the settlement`);

const repeated = await graphql(token, submitMutation, { id, log: [] });
const unchanged = (await graphql(token, heroQuery)).data?.me;
check(!repeated.errors && JSON.stringify(success(repeated, "submitAdventure", "adventure")?.result) === JSON.stringify(result) && JSON.stringify(unchanged) === JSON.stringify(after), `a repeated submit answers the settled result and pays nothing (${repeated.ms} ms)`);

// The location's recent adventures (Issue-288, decision 0050): the settle
// transaction put this one in Millbrook's feed, where it is found by its id,
// not by its place: on dev another player's adventure may settle between the
// submit and this read, and the order is the data-layer test's to prove. It
// is there by its public fields: the job, the outcome, the stages, what was credited
// and the party, with no id of a hero or a player.
const recentQuery = `{ recentAdventuresAt(location: "${at}") { id job { id } outcome stages { stage kind ended } credited { material amount } party { name unitType spriteSet level died } settledAt } }`;
const recent = await graphql(token, recentQuery);
const newest = recent.data?.recentAdventuresAt?.find((r) => r.id === id);
const sent = adventure.snapshot.heroes[0];
check(!recent.errors && newest?.id === id && newest.job.id === job && newest.outcome === result.outcome, `the settled adventure is in Millbrook's recent adventures, at place ${recent.data?.recentAdventuresAt?.indexOf(newest)} of ${recent.data?.recentAdventuresAt?.length}: ${newest?.id} ${newest?.outcome} at ${newest?.settledAt} (${recent.ms} ms)`);
check(newest.stages.length === expected.stages.length && newest.stages.every((s, i) => s.ended.toLowerCase() === expected.stages[i].ended), `it says how each stage ended: ${newest.stages.map((s) => s.ended).join(", ")}`);
check(sorted(newest.credited) === sorted(result.credited), `it says what was credited: ${sorted(newest.credited)}`);
check(JSON.stringify(newest.party) === JSON.stringify([{ name: sent.name, unitType: "VILLAGER", spriteSet: sent.spriteSet, level: villager.level, died: false }]), `its party is the villager by its public fields, at the level it came home at: ${JSON.stringify(newest.party)}`);
check(!JSON.stringify(newest).includes(party.id) && !JSON.stringify(newest).includes(current.data.me.id), `nothing in it names the hero's id or the player's`);
check(recent.data.recentAdventuresAt.length <= 20, `the list holds at most 20`);

// The job's replays (Issue-289, decision 0050): settlement set the record's
// keys for the location table's index, which is what replaysOf reads, with
// the function's own role, on the index's own ARN. The index is eventually
// consistent, so the read is repeated until the adventure is in it. Found by
// its id, as above: on dev another player may settle the same job meanwhile.
const replaysQuery = `query($job: ID!) { replaysOf(job: $job) { id job { id } status settledAt result { outcome } snapshot { heroes { heroId name } } } }`;
const replaysWithinMs = 30_000;
const replaysAsked = performance.now();
const readReplays = async () => {
  const answer = await graphql(token, replaysQuery, { job });
  return { answer, found: answer.data?.replaysOf?.find((r) => r.id === id) };
};
let { answer: replays, found: replayed } = await readReplays();
while (!replays.errors && !replayed && performance.now() - replaysAsked < replaysWithinMs) {
  await sleep(1_000);
  ({ answer: replays, found: replayed } = await readReplays());
}
const replaysWaited = Math.round(performance.now() - replaysAsked);
check(!replays.errors && replayed?.id === id && replayed.job.id === job && replayed.status === "SETTLED" && replayed.result.outcome === result.outcome, `the settled adventure is in its job's replays, at place ${replays.data?.replaysOf?.indexOf(replayed)} of ${replays.data?.replaysOf?.length}, ${replaysWaited} ms after the first read: ${replayed?.id} ${replayed?.result?.outcome} ${JSON.stringify(replays.errors ?? "")}`);
check(replayed.settledAt === newest.settledAt, `it settled when the feed says it did: ${replayed.settledAt}`);
check(replayed.snapshot.heroes.length === 1 && replayed.snapshot.heroes[0].heroId === party.id, `its party is the villager that went`);
check(replays.data.replaysOf.every((r, i, all) => i === 0 || all[i - 1].settledAt >= r.settledAt) && replays.data.replaysOf.length <= 20, `the list is newest first and holds at most 20`);
check(!JSON.stringify(replays.data).includes(current.data.me.id), `nothing in it names the player`);

// Paid recruitment (Issue-82): the pine logs run pays for a second villager,
// its pine logs debited while the first lives. It is retired at once, on every
// stack, so dev's test user never fills its hall.
const paid = await graphql(token, recruitMutation, { id: crypto.randomUUID() });
const bought = success(paid, "recruitHero", "hero");
check(!paid.errors && bought?.status === "ALIVE", `recruitHero sold a second villager, ${bought?.name}, while one lives: ${JSON.stringify(paid.data)} (${paid.ms} ms)`);
const paidFor = (await graphql(token, heroQuery)).data?.me;
check(balance(paidFor, "PINE_LOGS") === balance(unchanged, "PINE_LOGS") - villagerTimber, `the camp paid ${villagerTimber} pine logs for it: ${balance(unchanged, "PINE_LOGS")} to ${balance(paidFor, "PINE_LOGS")}`);
const retireShort = `mutation($id: ID!) { retireHero(input: { heroId: $id }) { __typename ... on RetireHeroSuccess { hero { status } } } }`;
const dismissed = await graphql(token, retireShort, { id: bought.id });
check(success(dismissed, "retireHero", "hero")?.status === "RETIRED", `the paid villager retired, leaving the hall as it was (${dismissed.ms} ms)`);

// Building (Issue-93): the mine's first level costs what one pine logs run brings.
// The test user keeps its camp from run to run, so a run that cannot pay yet
// checks the refusal, the run that can builds it, and every run after checks
// that a repeat charges nothing and that the mine's second level is refused
// for want of stone, which only Highcrag has and the stack's own user never
// reaches (Issue-357). A user run by hand, player1 or player2
// (docs/process/development.md, rule 4), may hold stone or the second level
// already, and that check is not made for it.
const facilitiesQuery = `{ me { camps { location holdings { material balance } facilities { kind level } } } }`;
const buildMutation = `mutation($level: PositiveInt!) { buildFacility(input: { location: "${at}", kind: MINE, level: $level }) { __typename ... on Error { message } ... on BuildFacilitySuccess { camp { location holdings { material balance } facilities { kind level } } } } }`;
const campIn = (me) => me?.camps?.find((c) => c.location === at);
const mineLevel = (camp) => camp?.facilities?.find((f) => f.kind === "MINE")?.level;
const stockOf = (camp, material) => camp?.holdings?.find((h) => h.material === material)?.balance ?? 0;
const campBefore = campIn((await graphql(token, facilitiesQuery)).data?.me);
const held = (camp, cost) => cost.map((c) => `${c.material} ${stockOf(camp, wire(c.material))}`).join(", ");
if (mineLevel(campBefore) === 0 && mineFirst.cost.some((c) => stockOf(campBefore, wire(c.material)) < c.amount)) {
  const poor = await graphql(token, buildMutation, { level: 1 });
  check(!poor.errors && poor.data?.buildFacility?.__typename === "InsufficientResources", `the mine is refused for want of resources, holding ${held(campBefore, mineFirst.cost)} of ${priced(mineFirst.cost)}; a later run builds it (${poor.ms} ms)`);
} else {
  if (mineLevel(campBefore) === 0) {
    const built = await graphql(token, buildMutation, { level: 1 });
    const camp = success(built, "buildFacility", "camp");
    check(!built.errors && mineLevel(camp) === 1, `buildFacility built the mine: ${JSON.stringify(built.data)} (${built.ms} ms)`);
    check(
      mineFirst.cost.every((c) => stockOf(camp, wire(c.material)) === stockOf(campBefore, wire(c.material)) - c.amount),
      `the camp paid ${priced(mineFirst.cost)} for it: ${held(campBefore, mineFirst.cost)} before, ${held(camp, mineFirst.cost)} after`,
    );
  }
  const now = campIn((await graphql(token, facilitiesQuery)).data?.me);
  const repeat = await graphql(token, buildMutation, { level: 1 });
  check(!repeat.errors && JSON.stringify(success(repeat, "buildFacility", "camp")?.holdings) === JSON.stringify(now.holdings), `a repeat of the build answers the camp and charges nothing (${repeat.ms} ms)`);
  if (mineLevel(now) >= 2 || stockOf(now, "STONE") >= mineStone) {
    console.log(`the test user holds ${stockOf(now, "STONE")} stone and a level ${mineLevel(now)} mine; not checking the second level's refusal`);
  } else {
    const higher = await graphql(token, `mutation($level: PositiveInt!) { buildFacility(input: { location: "${at}", kind: MINE, level: $level }) { __typename ... on InsufficientResources { short { material } } } }`, { level: 2 });
    const shortOf = higher.data?.buildFacility?.short?.map((s) => s.material) ?? [];
    check(!higher.errors && higher.data?.buildFacility?.__typename === "InsufficientResources" && shortOf.includes("STONE"), `the mine's second level is refused for want of stone: ${JSON.stringify(higher.data)} (${higher.ms} ms)`);
  }
}

// The mine's first job (Issue-133): "Copper ore from the hill" is posted by the
// mine, so it is refused while the camp has none; once the mine is built,
// which is the second run on a new stack, the villager brings home the copper ore
// that pays for a fighter, retired at once so the hall never fills.
const oreJob = JOBS["ore-from-the-hill"].id;
const snapshotFields = `snapshot { version jobId heroes { heroId unitType name spriteSet level stats { maxHealth speed damage traits { trait level } } } }`;
const oreStartMutation = `mutation($requestId: UUID!, $heroIds: [ID!]!) { startAdventure(input: { requestId: $requestId, location: "${at}", jobId: "${oreJob}", heroIds: $heroIds }) { ${startFields} ... on StartAdventureSuccess { adventure { id seed ${snapshotFields} } } } }`;
const atMine = campIn((await graphql(token, facilitiesQuery)).data?.me);
const miner = (await graphql(token, heroQuery)).data?.me?.heroes?.find((h) => h.status === "ALIVE" && h.location === at);
if (mineLevel(atMine) === 0) {
  const refused = await graphql(token, oreStartMutation, { requestId: crypto.randomUUID(), heroIds: [miner.id] });
  const why = refused.data?.startAdventure;
  check(!refused.errors && why?.__typename === "Requires" && why.missing?.[0]?.kind === "MINE", `the mine's job is refused while the camp has no mine: ${JSON.stringify(why)} (${refused.ms} ms)`);
} else {
  const set = await graphql(token, oreStartMutation, { requestId: crypto.randomUUID(), heroIds: [miner.id] });
  const ore = success(set, "startAdventure", "adventure");
  check(!set.errors && ore?.id, `startAdventure set out on the mine's job from the built mine: ${JSON.stringify(set.data)} (${set.ms} ms)`);
  const expectedOre = replay(engineSnapshot(ore.snapshot), ore.seed, []).result;
  const settled = await graphql(token, submitMutation, { id: ore.id, log: [] });
  const oreResult = success(settled, "submitAdventure", "adventure")?.result;
  check(!settled.errors && oreResult?.outcome === "COMPLETE" && sorted(engineRewards(oreResult.rewards)) === sorted(expectedOre.rewards), `the villager came home from the hill: ${sorted(oreResult?.rewards ?? [])} (${settled.ms} ms)`);
  const withOre = campIn((await graphql(token, facilitiesQuery)).data?.me);
  check(stockOf(withOre, "COPPER_ORE") >= fighterOre, `the camp holds ${stockOf(withOre, "COPPER_ORE")} copper ore, enough for a fighter`);
  const hired = await graphql(token, `mutation($id: UUID!) { recruitHero(input: { location: "${at}", unitType: FIGHTER, requestId: $id }) { ${recruitFields} } }`, { id: crypto.randomUUID() });
  const fighter = success(hired, "recruitHero", "hero");
  check(!hired.errors && fighter?.unitType === "FIGHTER" && fighter.status === "ALIVE", `recruitHero sold a fighter for the copper ore: ${JSON.stringify(hired.data)} (${hired.ms} ms)`);
  const paidOre = campIn((await graphql(token, facilitiesQuery)).data?.me);
  check(stockOf(paidOre, "COPPER_ORE") === stockOf(withOre, "COPPER_ORE") - fighterOre, `the camp paid ${fighterOre} copper ore for it: ${stockOf(withOre, "COPPER_ORE")} to ${stockOf(paidOre, "COPPER_ORE")}`);
  const letGo = await graphql(token, retireShort, { id: fighter.id });
  check(success(letGo, "retireHero", "hero")?.status === "RETIRED", `the fighter retired, leaving the hall as it was (${letGo.ms} ms)`);
}

// Crafting (Issue-490, Issue-491, Issue-492, decision 0070): "Smelt copper"
// at Millbrook's forge and "Forge a copper sword" at its blacksmith's, each
// crafted as an adventure is submitted, with an empty input log: nobody
// played the mini game, which is the standard tier.
// On every stack the villager, who carries no smelting, is refused as the
// client's defect, which writes nothing; and a log that is not empty, from a
// page that says another version than the deploy's, is refused with
// EngineUpdated before anything else is asked, since a play is a play only
// under the engine that ran it (decision 0030). The crafts themselves are a
// sandbox stack's alone, because each starts from a facility and a hero who
// carries the recipe's trait, which the playtest grant (decision 0067) pays
// for and dev has no grant: the grant gives what the hero and one craft
// cost, so the camp's stock of what they are paid in ends each run where it
// began; the hero is refused while the camp has no such facility, which is a
// stack's first run, and a second grant gives what the facility costs, apart
// from the first because the blacksmith's, a blacksmith and a sword together
// cost more pine logs than a first warehouse holds, and the facility is
// built; then one craft takes what the recipe takes and makes what it makes
// at the standard tier, the hub's answer checked against the engine's recipe,
// or is refused whole at the warehouse's cap once a stack's runs have filled
// it. Smelting 1 wins nothing more at the standard tier. Smithing 2 wins some
// of its rolls there, so the sword is checked either way: made as the recipe
// names it, or as the recipe's upgraded output in its place, which the craft
// then names beside what it made, each in its own holding. A repeat of the
// request answers the same craft and moves nothing. The hero is retired at
// once, so the hall never fills. The forge comes first, because the
// blacksmith's needs it and the sword is paid for in ingots.
const craftMutation = `mutation($input: CraftRecipeInput!) { craftRecipe(input: $input) { __typename ... on Error { message } ... on Requires { missing { kind level } } ... on WarehouseFull { material amount room } ... on EngineUpdated { version } ... on CraftRecipeSuccess { craft { id recipe count heroId location madeAt made { material amount } upgraded { material amount } tier bonus lost camp { location holdings { material balance } facilities { kind level } } } } } }`;
const crafting = (recipe, heroId, requestId = crypto.randomUUID(), inputLog = [], headers = {}) => graphql(token, craftMutation, { input: { requestId, location: at, recipe: recipe.id, heroId, count: 1, inputLog } }, headers);
const smeltless = (await graphql(token, heroQuery)).data?.me?.heroes?.find((h) => h.status === "ALIVE" && h.location === at && h.unitType === "VILLAGER");
check(smeltless, `a villager is alive at ${at} to be refused the craft`);
const untrained = await crafting(smelt, smeltless.id);
check(untrained.data?.craftRecipe === null && untrained.errors?.[0]?.extensions?.code === "BAD_USER_INPUT", `a craft by the villager, who carries no ${smelt.trait}, is BAD_USER_INPUT: ${JSON.stringify(untrained.errors?.[0]?.message)} (${untrained.ms} ms)`);
const elsewhere = await crafting(smelt, smeltless.id, crypto.randomUUID(), [0], { "heat-version": "0".repeat(40) });
const updated = elsewhere.data?.craftRecipe;
check(
  !elsewhere.errors && updated?.__typename === "EngineUpdated" && updated.version === config.version && elsewhere.extensions?.outdated === true,
  `a craft with a play's log from a page on another version is refused with EngineUpdated, naming the deploy's: ${JSON.stringify(updated ?? elsewhere.errors)} (${elsewhere.ms} ms)`,
);

/** One craft of a recipe on a sandbox stack, by a hero of the unit type given, recruited for it and retired after it. */
async function craftOnTheStack(recipe, unitType) {
  const kind = wire(recipe.facility);
  const facility = FACILITIES[recipe.facility].name.toLowerCase();
  const [first] = FACILITIES[recipe.facility].levels;
  const levelOf = (camp, of) => camp?.facilities?.find((f) => f.kind === of)?.level ?? 0;
  const takes = craftTakes(recipe, 1);
  const makes = craftMakes(recipe, 1);
  const hireCost = recruitCost(recruitAt(unitType), 1);
  const unbuilt = levelOf(campIn((await graphql(token, facilitiesQuery)).data?.me), kind) === 0;
  const sumOf = (...costs) => {
    const needed = new Map();
    for (const { material, amount } of costs.flat()) needed.set(material, (needed.get(material) ?? 0) + amount);
    return [...needed].map(([material, amount]) => ({ material, amount }));
  };
  /** Grants these resources and checks that the camp then holds what is about to be paid, which the warehouse's cap may have kept the grant short of. */
  const supply = async (resources, toPay, what) => {
    const supplied = await grantOf(token, { location: at, requestId: crypto.randomUUID(), resources });
    const suppliedWith = (material) => supplied.body.holdings?.find((h) => h.material === material)?.balance ?? 0;
    check(supplied.status === 200 && toPay.every((r) => suppliedWith(r.material) >= r.amount), `the grant left the camp what ${what} cost, ${priced(toPay)}: ${JSON.stringify(supplied.body.holdings)}`);
  };
  await supply(sumOf(hireCost, takes), sumOf(hireCost, takes), `a ${unitType} and one craft of ${recipe.id}`);

  const hired = await graphql(token, `mutation($id: UUID!) { recruitHero(input: { location: "${at}", unitType: ${wire(unitType)}, requestId: $id }) { ${recruitFields} } }`, { id: crypto.randomUUID() });
  const crafter = success(hired, "recruitHero", "hero");
  check(!hired.errors && crafter?.unitType === wire(unitType) && crafter.status === "ALIVE", `recruitHero sold a ${unitType}, who carries ${recipe.trait}: ${JSON.stringify(hired.data)} (${hired.ms} ms)`);
  if (unbuilt) {
    const early = await crafting(recipe, crafter.id);
    const why = early.data?.craftRecipe;
    check(!early.errors && why?.__typename === "Requires" && why.missing?.[0]?.kind === kind, `the craft is refused while the camp has no ${facility}: ${JSON.stringify(why)} (${early.ms} ms)`);
    await supply(first.cost, sumOf(first.cost, takes), `the ${facility} and the craft after it`);
    const raised = await graphql(token, `mutation { buildFacility(input: { location: "${at}", kind: ${kind}, level: 1 }) { __typename ... on Error { message } ... on BuildFacilitySuccess { camp { location facilities { kind level } } } } }`);
    check(!raised.errors && levelOf(success(raised, "buildFacility", "camp"), kind) === 1, `buildFacility built the ${facility} for ${priced(first.cost)}: ${JSON.stringify(raised.data)} (${raised.ms} ms)`);
  }

  const ready = campIn((await graphql(token, facilitiesQuery)).data?.me);
  const made = wire(makes.material);
  const finer = recipe.upgraded === undefined ? null : wire(recipe.upgraded);
  const room = warehouseCapacity(levelOf(ready, "WAREHOUSE")) - stockOf(ready, made);
  const requestId = crypto.randomUUID();
  const crafted = await crafting(recipe, crafter.id, requestId);
  if (room < makes.amount) {
    const full = crafted.data?.craftRecipe;
    check(!crafted.errors && full?.__typename === "WarehouseFull" && full.material === made && full.amount === makes.amount && full.room === room, `the craft is refused whole at the warehouse's cap, with room for ${room} of ${makes.material}: ${JSON.stringify(full)} (${crafted.ms} ms)`);
    const kept = campIn((await graphql(token, facilitiesQuery)).data?.me);
    check(JSON.stringify(kept.holdings) === JSON.stringify(ready.holdings), `the refused craft took nothing`);
  } else {
    const craft = success(crafted, "craftRecipe", "craft");
    check(
      !crafted.errors && craft?.id === requestId && craft.recipe === recipe.id && craft.count === 1 && craft.heroId === crafter.id && craft.location === at && craft.made.material === made,
      `craftRecipe crafted ${recipe.id} at the ${facility}, by the ${unitType}: ${JSON.stringify(crafted.data?.craftRecipe?.craft?.made ?? crafted.data ?? crafted.errors)} (${crafted.ms} ms)`,
    );
    const chance = bonusChance(recipe, craftingLevel(unitType, recipe), "standard");
    check(
      craft.tier === "STANDARD" && (chance > 0 || (craft.bonus === 0 && craft.lost === 0)),
      `the craft nobody played is at the standard tier, where ${chance} rolls in 100 are won: ${craft.tier}, ${craft.bonus} won, ${craft.lost} lost`,
    );
    const better = craft.upgraded?.amount ?? 0;
    if (finer === null) {
      check(craft.upgraded === null && craft.made.amount === makes.amount + craft.bonus, `it made ${makes.amount} ${makes.material} and what its rolls added: ${craft.made.amount}`);
    } else {
      check(
        craft.made.amount + better === makes.amount && craft.bonus === better && (better === 0 ? craft.upgraded === null : craft.upgraded.material === finer),
        `it made ${makes.amount} in all, as ${makes.material} or as ${recipe.upgraded} where its roll was won: ${JSON.stringify(craft.made)} and ${JSON.stringify(craft.upgraded)}`,
      );
    }
    check(
      takes.every((t) => stockOf(craft.camp, wire(t.material)) === stockOf(ready, wire(t.material)) - t.amount) &&
        stockOf(craft.camp, made) === stockOf(ready, made) + craft.made.amount &&
        (finer === null || stockOf(craft.camp, finer) === stockOf(ready, finer) + better),
      `the camp paid ${priced(takes)} for it and holds ${stockOf(craft.camp, made)} ${makes.material}: ${held(ready, takes)} before, ${held(craft.camp, takes)} after`,
    );
    const again = await crafting(recipe, crafter.id, requestId);
    const same = success(again, "craftRecipe", "craft");
    check(
      !again.errors && same?.id === requestId && same.madeAt === craft.madeAt && same.tier === craft.tier && same.bonus === craft.bonus && JSON.stringify(same.upgraded) === JSON.stringify(craft.upgraded) && JSON.stringify(same.camp.holdings) === JSON.stringify(craft.camp.holdings),
      `a repeat of the request answers the same craft and moves nothing (${again.ms} ms)`,
    );
  }
  const letGo = await graphql(token, retireShort, { id: crafter.id });
  check(success(letGo, "retireHero", "hero")?.status === "RETIRED", `the ${unitType} retired, leaving the hall as it was (${letGo.ms} ms)`);
}

// Items on an adventure (Issue-493, decision 0070): the sword the craft above
// left in the warehouse, or one an earlier run left, is taken on the first
// job by the villager. The start debits it and keeps it on the snapshot, the
// hub's replay of the run fights with it, as the engine does here from that
// snapshot, and nothing comes back however it ends. A resource that is no
// item is refused before anything is read.
async function takeAnItem() {
  const itemStart = `mutation($requestId: UUID!, $heroIds: [ID!]!, $items: [ItemInput!]!) { startAdventure(input: { requestId: $requestId, location: "${at}", jobId: "${job}", heroIds: $heroIds, items: $items }) { ${startFields} ... on StartAdventureSuccess { adventure { id seed ${snapshotFields.replace("heroes {", "items { material amount } heroes {")} } } } }`;
  const me = (await graphql(token, heroQuery)).data?.me;
  const taker = me?.heroes?.find((h) => h.status === "ALIVE" && h.location === at);
  const stocked = campIn(me);
  const item = Object.keys(ITEM_EFFECTS).map(wire).find((material) => stockOf(stocked, material) > 0);
  check(taker && item, `the camp holds an item for a living hero to take: ${item} (${stockOf(stocked, item)})`);

  const plain = await graphql(token, itemStart, { requestId: crypto.randomUUID(), heroIds: [taker.id], items: [{ material: "PINE_LOGS", amount: 1 }] });
  check(plain.errors?.[0]?.extensions?.code === "BAD_USER_INPUT", `a resource that is no item is refused as bad input: ${plain.errors?.[0]?.message} (${plain.ms} ms)`);

  const set = await graphql(token, itemStart, { requestId: crypto.randomUUID(), heroIds: [taker.id], items: [{ material: item, amount: 1 }] });
  const armed = success(set, "startAdventure", "adventure");
  check(!set.errors && armed?.id && JSON.stringify(armed.snapshot.items) === JSON.stringify([{ material: item, amount: 1 }]), `startAdventure set out with the item on the snapshot: ${JSON.stringify(set.data?.startAdventure?.adventure?.snapshot?.items ?? set.data ?? set.errors)} (${set.ms} ms)`);
  const taken = campIn((await graphql(token, facilitiesQuery)).data?.me);
  check(stockOf(taken, item) === stockOf(stocked, item) - 1, `the start debited the item: ${stockOf(stocked, item)} to ${stockOf(taken, item)}`);

  const snapshot = { ...engineSnapshot(armed.snapshot), items: engineRewards(armed.snapshot.items) };
  const withItem = replay(snapshot, armed.seed, []).result;
  const settled = await graphql(token, submitMutation, { id: armed.id, log: [] });
  const itemResult = success(settled, "submitAdventure", "adventure")?.result;
  check(
    !settled.errors && itemResult?.outcome === withItem.outcome.toUpperCase() && sorted(engineRewards(itemResult.rewards)) === sorted(withItem.rewards),
    `the hub replayed the run with the item and settled it as the engine plays it: ${itemResult?.outcome}, ${sorted(itemResult?.rewards ?? [])} (${settled.ms} ms)`,
  );
  const after = campIn((await graphql(token, facilitiesQuery)).data?.me);
  check(stockOf(after, item) === stockOf(taken, item), `the item was used up: the camp still holds ${stockOf(after, item)}`);
}

if (sandbox) {
  await craftOnTheStack(smelt, "miner");
  await craftOnTheStack(sword, "blacksmith");
  await takeAnItem();
}

// The timeline, read back through the hub from the replay bucket.
const read = await graphql(token, `query($id: ID!) { adventure(id: $id) { id status timeline } }`, { id });
const timeline = read.data?.adventure?.timeline;
check(!read.errors && timeline?.version === config.version && timeline.seed === seed && timeline.jobId === job && timeline.events?.length > 0, `adventure(id) reads the stored timeline: ${timeline?.events?.length} events, version ${timeline?.version} (${read.ms} ms)`);
check(timeline.events.at(-1)?.kind === "adventure-end" && timeline.events.at(-1).outcome === "complete", `the timeline ends as the result does`);

// Both routes (decision 0030). /graphql runs this deploy. /previous/graphql
// runs the deploy before it: a stack's first apply points both at one
// version, and every later deploy leaves the one before at previous. The
// first deploy after Issue-114 has a previous from before the version
// field, which answers only through the outdated flag.
const currentVersion = await graphql(token, `{ version }`);
check(currentVersion.data?.version === config.version, `/graphql answers this deploy's version ${currentVersion.data?.version} (${currentVersion.ms} ms)`);
const previousVersion = await graphql(token, `{ version }`, {}, { "heat-version": config.version }, previousUrl);
if (previousVersion.data?.version) {
  const same = previousVersion.data.version === config.version;
  check(/^[0-9a-f]{40}$/.test(previousVersion.data.version), `/previous/graphql answers the previous deploy's version ${previousVersion.data.version}${same ? ", this one's: the stack's first deploy" : ""} (${previousVersion.ms} ms)`);
} else {
  check(previousVersion.extensions?.outdated === true, `/previous/graphql answers a deploy from before the version field, another version by its outdated flag (${previousVersion.ms} ms)`);
}

console.log("stack test passed");
