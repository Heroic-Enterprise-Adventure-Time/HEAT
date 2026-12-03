# 0071: `pull_request_target` allowed for the two plan workflows by a repository Actions event policy

- **Status:** Decided; amended 2026-12-03 by Issue-514 (`release.yml`'s first runs under the policy).
- **Date:** 2026-12-02
- **Amends:** 0020, "Where a plan runs": the event a pull request's plan runs on is blocked by GitHub's default in a public repository, and runs only because a repository policy allows it. 0021, the `prod` plan and the "Release source" guard on the pull request to `release`, which run on the same event.

## Decision

**A repository Actions event policy allows the event for two workflows.** The policy is "Allow pull_request_target for the plans", defined in `.github/actions-policies/allow-pull-request-target.json` and applied by the owner. It targets `.github/workflows/deploy.yml` and `.github/workflows/release.yml` and allows `push` and `pull_request_target`, the two events those files use. Every other workflow stays under GitHub's default, which blocks `pull_request_target`. A workflow that adds the event later does not start until a reviewed pull request adds it to this policy.

**Why.** Since 2026-12-02 GitHub has blocked `pull_request_target` in public repositories that have no applicable Actions event policy. Without the event, no `dev` plan is posted on a pull request to `main` and no `prod` plan on the pull request to `release`, and the release's required check, "Release source", never reports, so the release cannot be merged. The event is how 0020 lets a pull request's plan run under the root's environment. What made that safe is unchanged: every author is trusted, and each workflow refuses a head from another repository in its jobs' `if`. The default guards against a risk these two files already handle, so the event is allowed as a recorded exception rather than worked around.

**`push` is listed as well.** GitHub's documentation does not say whether a policy blocks, for the workflows it targets, the events it does not list. Listing both events used by the two files makes the answer irrelevant.

**Applied before this record.** The owner applied the policy on 2026-12-03 UTC, as policy 19797, to unblock PR-512, and this record and its file follow. The committed file is the body it was applied from.

**The repository's Actions policies are files.** Every repository Actions policy is a JSON body under `.github/actions-policies/`, as each ruleset is under `.github/rulesets/`. It changes by a reviewed pull request, and the owner applies it with `gh api`: `POST /repos/{owner}/{repo}/actions/policies` to create, `PUT .../actions/policies/{id}` to change, with the header `X-GitHub-Api-Version: 2026-03-10`. The lockfile policy of 0047, "Require Lockfile" (policy 12559), was applied without a file. It is written down beside this one exactly as it reads back.

**What it leaves exposed.** The same as 0020 accepted before 2026-12-02. A head in this repository runs its Terraform with the plan role and the environment's secrets. A pull request from a fork starts a run of either workflow, which refuses it at the first job's `if`. `actions/checkout` v7, which both workflows pin, would refuse a fork's head under `pull_request_target` in any case. What the default adds for a fork, that the run does not start at all, is given up for these two files.

## Amendment: `release.yml`'s first runs under the policy (Issue-514, 2026-12-03)

The policy holds for `release.yml` on both its events, as the twentieth release showed (Issue-516). Nothing in the Decision changes.

- **`pull_request_target`:** PR-517's run 47043475762 started, passed "Release source" and posted the `prod` plan.
- **`push`:** the merge's run 47044322868 started, applied `prod`, ran the migrations and the smoke test, and wrote the tag `v2026.12.03` and its Release.
- **Policy insights,** which no agent role reads, as the owner read it on 2026-12-03 for PR-519: no entry after the policy was applied, so neither run was blocked. The two newest entries, `pull_request_target` runs marked "Active" and "Blocked", are PR-512's runs at 00:01 and 00:26 UTC. Every entry before them, back to 2026-12-01 and as late as about 19:30 UTC on 2026-12-02, is marked "Evaluate" and "Would block", so GitHub's block was enforced on this repository between then and 00:01 UTC on 2026-12-03.

## Considered and not chosen

**A `workflow_run` plan after a `pull_request` build.** `workflow_run` runs the default branch's file under its ref, so an environment would admit it. It is still a privileged run that plans the pull request's head with the environment's credentials, so the trust is the same. It adds a second workflow and an artifact from another run that has to be checked as data (`docs/process/best-practices.md`, rule 16). It also gets around GitHub's default instead of deciding on it.

**`pull_request` under the environment.** A `pull_request` run's ref is `refs/pull/<n>/merge`, which no deployment branch policy admits. An environment with no branch policy, which would admit it, was rejected by 0020 because any branch's workflow could read it.

**No plan on the pull request.** The apply on `main` plans anyway. This loses the plan that `docs/process/code-changes.md`, rule 24, has the owner read, and the release's required guard.

**An organization policy.** It would cover any later repository of the organization too, and the exception belongs to this repository's two workflows. The repository's existing policy is at repository level as well.

**An actor rule as well, allowing only the owner.** It would stop a fork's run from starting at all. But every run, the applies on a merge included, would then depend on who the actor is: Dependabot, or a second maintainer. Each refused run is a failed run on the pull request. The jobs' `if` already refuses outside heads.

## Facts checked

Read on 2026-12-02, except where a run is named.

- **The default** (GitHub, "Securely using pull_request_target"): "GitHub provides a default event policy that blocks the `pull_request_target` event in public repositories". It is added "for public repositories that do not already have an applicable Actions event policy", "does not apply to private or internal repositories", and "does not replace an applicable event policy that you have already configured". The page does not distinguish forks from heads in the same repository.
- **The dates** (GitHub changelog, 2026-11-02, "pull_request_target blocked by default, December 2", and 2026-12-02): blocked by default from 2026-12-02 "unless an applicable Actions event policy explicitly allows them", on GitHub Free, Team and Enterprise Cloud. There were brownouts on 2026-11-09 and 2026-11-16, and enforcement had first been set for 2026-11-02. The 2026-12-02 entry says the policy can be scoped "to specific workflow files".
- **Policies** (GitHub, "Control workflow execution", "About Actions policies", and the REST reference "Actions policies"): policies exist at enterprise, organization and repository level, under Settings, Actions, Policies, with "Policy insights" beside them. `conditions.workflow_path` takes `include` and `exclude` arrays of workflow file paths or globs, and `~ALL` alone includes every workflow. The rule types are `restrict_action_events` with `allowed_events`, and `restrict_actions_actors`. `enforcement` is `active`, `disabled` or `evaluate`, and `evaluate` is "only available with GitHub Enterprise".
- **Not documented:** whether a policy blocks the events it does not list for the workflows it targets; how several policies combine; what makes a policy "applicable"; the token scope the API needs.
- **`actions/checkout` v7** (GitHub changelog, 2026-06-18, "Safer pull_request_target defaults for GitHub Actions checkout"): v7 refuses, under `pull_request_target`, a checkout of a fork pull request's repository, of `refs/pull/<n>/head` or `/merge`, or of its head or merge commit. "Same-repository pull requests aren't affected". The opt-out is the input `allow-unsafe-pr-checkout`.
- **Observed:**
  - PR-512's runs 46999724330 and 47003267205 (2026-12-03 UTC) ended `startup_failure` with the annotation "GitHub restricts `pull_request_target` on public repositories by default. To allow the event trigger, configure an Actions policy." PR-511's run 46940958374, on 2026-12-02, was the last that started. The lockfile policy alone did not count as an applicable event policy.
  - After the owner's apply, the policy read back as committed: `workflow_path` takes the path from the repository's root.
  - `gh run rerun` refused the failed run ("This workflow run cannot be retried"). Closing and reopening PR-512 started run 47014670712 (`pull_request_target`), which planned `sandbox-base` and `dev` and posted both plans.
  - PR-512's merge ran 47017482557 (`push`), which applied both roots and passed the stack test.
  - `release.yml` has not run under the policy. Its first run is read in Issue-514.

## Where it is described

`.github/actions-policies/`. `docs/process/enforcement.md`. `docs/process/development.md`, rule 13. The comments at the head of `.github/workflows/deploy.yml` and `.github/workflows/release.yml`.
