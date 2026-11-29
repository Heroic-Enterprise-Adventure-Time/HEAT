# 0067: A sandbox stack's grant of resources, a function that dev and prod do not have

- **Status:** Decided
- **Date:** 2026-11-29
- **Amends:** 0012, "the one place authorization is enforced": the playtest function, on a sandbox stack alone, authorizes its grant; and 0023, the player table "read only through the hub": that function reads and writes it too.
- **Settles:** Issue-362. Play-testing a facility, a recruit or a job past the first level needs a camp that holds what it costs. Earning that through adventures takes an hour of play per test, and nothing else could put resources in a camp on a sandbox stack: the agent's AWS access is read only (`docs/process/code-changes.md`, rule 19), and the hub has no request that credits a camp except settling an adventure.

## Decision

A sandbox stack has one more function, `playtest`, at `POST /playtest/grant`, which gives the caller's own camp resources. dev and prod do not have it.

- **A function of its own, not a request of the hub's.** `packages/hub/src/playtest/` holds its handler and its verb. It shares the hub's repository, but the hub never imports it: a lint rule refuses any import of `playtest/` from the rest of `packages/hub/src`. It is a plain JSON route, not a GraphQL field, so the schema, the generated client types and the hub's bundle are the same in every environment.
- **Deployed by the sandbox root alone.** `manifest.json` marks the function `"sandboxOnly": true`. The environment module deploys a function so marked only where the root sets `sandbox_only_functions`, which has no default, and a validation refuses it unless the name prefix is `heat-sb<issue>`. The sandbox root sets it true and the dev and prod roots set it false. On dev and prod there is no function, role, log group or route for it, and the distribution does not forward the path, so a request to it there reaches nothing. The one part of it in the hub's bundle is the repository's `Repository.grant` and `grantCause`, because the repository is one class and the only caller of DynamoDB (decision 0041). No resolver or route of the hub calls them.
- **Checked on every stack.** The stack test sends an anonymous `POST` to the API's own `/playtest/grant`. On a sandbox stack it expects 401, from the authorizer. On dev and prod it expects 404, because the API has no such route. prod's smoke test runs the same check. On a sandbox stack the test then grants one hide and checks that repeating the request credits nothing.
- **Who and what.** Any player signed in to a sandbox stack, through the same JWT authorizer as `/graphql`. The grant is for the caller's own camp only: the player is the token's `sub`, and a player named in the body is ignored. It grants resources only, never heroes, facilities, unlocks or XP. Each grant stops at the warehouse's cap, as every credit does. A location the player has not unlocked is refused by the read and again by the transaction.
- **Written like every other credit.** The grant is one transaction, `Repository.grant`. It runs on the condition that the camp's balances and warehouse level are still what was read, and that the location's unlock is still held. The grant's own record, `GRANT#<requestId>`, holds the location and what the request asked for, none for a fill, and is written first and only if absent, so a request id is one grant even when the cap left nothing to credit. A repeat of the request therefore credits nothing and is answered with the camp as it stands, and the id reused at another location or for other resources is refused as malformed (`docs/standards/graphql.md`, rule 7). Each material gets a ledger entry, `LEDGER#grant-<requestId>#grant#<material>`, so the ledger still sums to the balances.
- **Its role is narrower than the hub's.** It can write its own log group and call `xray:PutTraceSegments`. On the player table alone it can `Query`, `PutItem`, `UpdateItem` and `ConditionCheckItem`. It has no access to the location table, the replay index or the replay bucket.
- **The command.** `scripts/playtest-grant.mjs --issue <n> --username <email> [--location <id>] [--resource <material>=<amount> ...]` signs in as a base test user through the `ci` client and calls the route. With no resource named, it fills every material to the cap. It builds no stack name but `heat-sb<issue>` (`docs/process/development.md`, rule 15).

**Why it is not one of the hub's core requests.** Decision 0012 makes the hub "the only API for core requests and the one place authorization is enforced". A core request is one the game makes. The grant is not part of the game: it exists only to test the game, and only where nothing is a player's. Building it into the hub would ship it to prod behind a flag, which is the weakness CWE-489 names. The grant's authorization is narrow: a valid token from the same authorizer, and the caller's own `sub`. It is the one place outside the hub that authorizes a write, and it exists only on a sandbox stack.

**What it leaves exposed.** Any Google user who can sign in to a sandbox stack can grant themselves resources there. The sandbox pool lets any Google user in, because Cognito creates a federated user at a person's first sign-in through a provider. Those users already have the whole game on the sandbox stack, and a sandbox stack's records are no one's: it lives as long as its branch and is destroyed with it. The grant gives such a user no reach outside their own camp, no reach outside the stack, and nothing on dev or prod. The owner decided that any signed-in player may grant, rather than only the base's test users (Issue-362, 2026-11-29).

## Facts checked

- **CWE-489, "Active Debug Code"** (MITRE, read 2026-11-29): a product deployed with code meant for debugging or testing left active, so that an attacker can reach behaviour the product was never meant to offer. A flag or a role check that hides such code is still that weakness. Leaving the code out of the deployment is the mitigation.
- **OWASP Top 10 2021, A05 "Security Misconfiguration"** (OWASP, read 2026-11-29): its first examples include unnecessary features that are enabled or installed, such as services and pages. A route that exists only in the environment that needs it is the hardening that A05 asks for.
- **Cognito and federated users** (Amazon Cognito developer guide, user pools with third-party identity providers, read 2026-11-29): a user who signs in through a provider is created in the pool at that first sign-in. Administrator-only creation of users (decision 0022) does not stop it.
- **IAM and DynamoDB transactions** (Amazon DynamoDB developer guide, "Using IAM with DynamoDB transactions", read 2026-11-29): `TransactWriteItems` is authorized one item at a time, by that item's own action: `PutItem`, `UpdateItem`, `DeleteItem` or `ConditionCheckItem`. So the grant's role needs no transaction action of its own.
- **An HTTP API with no such route** (heat-dev's API, called anonymously from the laptop on 2026-11-29): `POST /playtest/grant` answers 404 `{"message":"Not Found"}`, while `POST /graphql` without a token answers the authorizer's 401. The route is matched before any authorizer runs, so dev's and prod's 404 says only that the route is absent. On heat-sb362, the same anonymous call answered 401.

## Considered and not chosen

- **A GraphQL mutation in the hub, behind an environment flag or a group check.** prod would then carry the code, and one wrong flag or claim would expose it. That is CWE-489's case. It would also put the grant in the schema that the client's types are generated from.
- **A schema that differs by environment.** The printed schema is one committed file, and the client is built against it. Two schemas would mean two clients, or a client that does not match one of them.
- **Writing the tables directly from a laptop.** The agent's access is read only, and the apply roles are the pipeline's alone (decision 0017). A direct write would also skip the ledger, so that the balances would no longer be what the ledger sums to.
- **Seeding the test users' camps when the stack is applied.** That gives one fixed amount, at one time, to the base's users. A play test needs resources at the moment it needs them, in a camp it has already played into.
- **Only the base's test users, by a group or an email domain.** That narrows who can grant on a stack whose records are no one's, and adds a group to manage in the pool. The owner chose any signed-in player.

## Where it is described

- `docs/architecture/camps.md`: the grant's record, the ledger's `grant-<requestId>` cause, and the item that says it is built.
- `docs/standards/graphql.md`, rule 13, the one reader of the player table besides the hub, and rule 31, how a function outside Apollo logs.
- `docs/architecture/overview.md`, "Services" and "Environments".
- `docs/process/development.md`, rule 15: the command.
- `terraform/modules/environment/README.md`, `terraform/environment/sandbox/README.md`, and the dev and prod READMEs.
- `manifest.json`, `terraform/modules/environment/functions.tf` and `variables.tf`, `packages/hub/src/playtest/`, and `scripts/e2e.mjs`.
