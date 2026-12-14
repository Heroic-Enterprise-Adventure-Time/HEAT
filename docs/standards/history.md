# How the standards got here

The dated accounts behind the rules of the standards in this directory: what happened, in which review or session, and what was found or measured. Each standard says what to do, with a clause of reason and a reference, an issue's, a pull request's or a decision's; the account that reference stands for is here, under its standard, and opens with its rule's number, or with "Held back" or "Why".

Nothing loads this file, and no session reads it at its start (`docs/README.md`, rule 17). It is read when a rule's reason is in doubt, or when a rule is about to be changed, by a search for the rule's number under its standard's heading. An account is added here in the pull request that adds or changes the rule, and is not rewritten afterwards.

## typescript.md

Rule 1. On 2026-11-27 (Issue-396) a pin's move became a commit of its own in a pull request of versions and pins. Issue-396 moved Node, Terraform, Chromium and graphql-eslint in one pull request at the owner's call, and the review of PR-425 found the rule still asked for a pull request of its own; each version still has a commit of its own. The sentence on `@types/node` is from the same review: the branch had dropped the types' major ignore along with Node 24's hold, which would have let Dependabot offer types for a major the code does not run on. The sentence on a new major's pin landing on `main` first was added on 2026-11-27 (Issue-426). The pull request that moved Node to 26, PR-425, had no `dev` plan, because its plan job runs `main`'s copy of the Node action, which pinned only 24; decision 0048's amendment of Issue-426 records why the pin per major was taken.

Rule 6. The lint on a cast of an indexed read is a rule the owner accepted on the checkup of `6df7d6e`, added by Issue-269 on 2026-11-27: the seeded generator read its state with `as number` in three places, and a hub test cast an element the same way, where the rule asked for `must`.

Rule 8. The engine's build without Node's types is a rule the owner accepted on 2026-11-09, added by Issue-269 on 2026-11-27: `tsconfig.build.json` took `types: ["node"]` from `tsconfig.json`, so a use of Node in the engine's source would have compiled and failed in the browser.

Rule 8. The sentence on Node's own runner was added on 2026-11-19 (Issue-328), from the review of PR-333. The hooks' tests had run under `node --test` since Issue-318 while the rule named one test outside Vitest, and the trace report's test was the second of the kind; the rule now says what the code does, and why those tests need no package.

Rule 9. From the review of PR-209, where a test flushed the metrics itself and so no test showed `logMetrics` doing it.

Rule 15. The dev server's sentence was added by Issue-46, not Issue-39 as first written. The initial bundle's warning budget was raised from 500 kB to 750 kB by Issue-156, when Apollo Client, Apollo Angular and `graphql` took the initial bundle from 419 kB to 604 kB. The art step, when it was written down, took about two seconds for 26 sets.

Rule 17. The weighting of a known library over our own is the owner's of 2026-11-03.

Rule 18. From the reviews of PR-192 (Issue-155) and PR-212 (Issue-200).

Rule 19. From the review of PR-192, which found five copies of a shared helper, and of PR-214.

Rule 20. From the review of PR-214, on `RawPage.LastEvaluatedKey`.

Rule 23. From the review of PR-334 (Issue-205), where the clips were spelled in `pack-art.mjs` and again where the scenes asked for them.

Rule 23, 2026-12-01 (Issue-499). `WORK_SETS` and `PART_KINDS` were added with the forge's working scene, the first art under `art/minigames` that a page draws. The kinds' names in a provenance are also spelled in the engine's test of the provenances, `SCENE_PARTS`, which the client cannot import and which checks another thing, what a provenance says of its files; a kind misspelled on either side is refused by the build or by that test, and neither passes in silence.

Rule 23, 2026-12-02 (Issue-506). The smithy's nine sets were added to `WORK_SETS`, and the kinds became five: `fire` was renamed `effect`, because the sparks are sheets of frames as the fire is and are played once, the scene saying which, and `piece` was added for a set of shapes of which the scene shows the first few, the count its provenance gives as `shown`.

Rule 24. A candidate rule from the review of PR-338 (Issue-335), accepted by the owner on 2026-11-20.

Rule 25. A candidate rule from the review of PR-347 (Issue-341), accepted by the owner on 2026-11-23, where the first job's test copied the villager's four abilities and Millbrook's recruits.

Rule 25. The detail on a single value is a candidate rule from the review of PR-524, accepted by the owner on 2026-12-06 after that pull request's merge and added by Issue-525, where a test of the items copied the tree's health; the review of PR-526 found the swords' bonuses copied in the same file, read from the content since.

Rule 26. A candidate rule from the review of PR-349 (Issue-291), accepted by the owner on 2026-11-23, where the lumber job's test of its time limit said "every party above" and played six of them.

Rule 27. A candidate rule from the review of PR-349 (Issue-291), accepted by the owner on 2026-11-23, where the lumber job's comment said any lone hero falls to two wolves and a lone fighter falls to them on 55 of 124 seeds. `docs/README.md`, rules 5 and 6, held documents to what is true, and nothing held a comment.

Rule 28. A candidate rule from the review of PR-359 (Issue-351), accepted by the owner on 2026-11-24, where the test of every verb that takes a location compared its three names with themselves.

Rule 29. A candidate rule from the review of PR-361 (Issue-352), accepted by the owner on 2026-11-24, where the script held `#4f7f2a` "where each scene makes its canvas" and the change moved that colour into a list and gave it another value.

Rule 30. A candidate rule from the review of PR-369 (Issue-353), accepted by the owner on 2026-11-25: the engine added `cart` to `UnitKind` and the client's field spelled the union again by hand, so only a reader of both packages would have found the second place to add it. Applying the rule found two more copies in the client, the field's outcome and the battle scene's side running on, now `AdventureOutcome` and `Side`.

Rule 31. A candidate rule from the review of PR-373 (Issue-356), accepted by the owner on 2026-11-26: the engine's test helpers named the quarry's and the route back's jobs as constants, and three test files spelled the ids again. Applying the rule converted every job id and Highcrag's id in the engine's tests, the bonus tables of `content.test.ts` among them. The check of each constant against its union, `satisfies JobId`, is a rule the owner accepted on the checkup of `6df7d6e`, added by Issue-269 on 2026-11-27: the helper held fourteen ids as bare strings.

Rule 33. A rule the owner accepted on the checkup of `6df7d6e`, added by Issue-396 on 2026-11-27: the hub's tests started `amazon/dynamodb-local:latest`, so each run of "Build and test" pulled whatever the tag pointed at that day. The reference went into a `FROM` line of a Dockerfile that nothing builds because Dependabot's `docker` ecosystem matches file names by `/dockerfile|containerfile/i` and reads no string in TypeScript, and its file updater moves a tag and a digest together (dependabot-core, read 2026-11-27). The rule went under a heading of its own after rule 32, so that rules 10 to 32 kept the numbers other documents cite.

Rule 34, its second sentence. A candidate rule from the review of PR-459 (Issue-453), accepted by the owner on 2026-11-29 (Issue-458): `LessonLine`'s comment still said that the camp alone decided which lesson prompts after the adventure's page began to show the line, because the change gave the component a second page and never touched its file, so the first sentence's search of the files a change touches did not reach it. The comment was fixed in PR-459; the sentence was added by PR-461, which the review of PR-461 found had left out this account.

Rule 34, its detail. A candidate rule from the review of PR-533 (Issue-472), accepted by the owner on 2026-12-14 and added in that pull request: a comment in `packages/hub/test/migrations.test.ts`, a file the change did not touch, still named the hub's fold tests the change had removed, because the rule's search covered only the files a change touches. The detail widens the search to the package when a behavior is removed; the rule's own text gained a pointer to it.

Rule 36. A candidate rule from the review of PR-524, accepted by the owner on 2026-12-06 after that pull request's merge and added by Issue-525: `listWords` stood in three of the client's modules of words and `isMaterial` in two, and the search the issue asked for found `share` in both mini games' modules. The rule is of a package's source; the copies under `scripts/`, `unzip` and `sha` in the three art scripts and `opt` in the two test scripts, were found by the same search and left: the owner decided that day that the rule is of the packages only. Its detail, the search for a helper's body, is a candidate rule from the review of PR-526, accepted by the owner on 2026-12-07.

Held back, `@graphql-tools/utils` overridden under `@apollo/server`. Dependabot alert 8 was reopened on 2026-11-17 by PR-311.

Why. Latest with LTS preferred was stated by the owner as standing policy on 2026-10-14.

Why. The review programme of which lint is the first layer was agreed on 2026-10-23 (Issues 144 to 147). The cost of the strictest tier was measured on `main` that day: 525 findings against 163 for the recommended tier, most of them non-null assertions in tests, which is why rule 6 changed from "a last resort with a comment" to "not used" in the same pull request. Three pull requests paid that cost, one per area, because one would not have been reviewable line by line. The client's and the schema's rule sets moved from the recommended tiers to the `all` tiers on 2026-10-24 (Issue-145), when the owner weighted accepted practice over the code as it was: the `all` tiers cost 35 findings, 25 of them fixed by the fixer, and nine rules named off.

Why. The client's rules were added on 2026-10-17 with the first Angular code (Issue-45). The TypeScript pin moved from 5.9.3 to 6.0.3 for Angular 22; the engine and the hub compiled and tested under 6.0.3 unchanged.

Why. Rule 17's utility library comes from the review of PR-153 (Issue-149) and was adopted by Issue-154 on 2026-11-02: the code wrote by hand what a utility library names, a range in sixteen places, a clamp both ways round, one-key sort comparators, `[...new Set(xs)]`, each correct and each a second read to see what it means.

Tiers, 2026-11-27 (Issue-428). The loaded documents kept reaching their limits: on PR-425 `typescript.md` went over `packages/AGENTS.md`'s 30,000 twice, by 46 bytes and then 77, and each time was reworded back under. The owner asked for a structural fix and accepted the three tiers of decision 0060's amendment. `typescript.md`'s "Held back" and "Why" moved to `typescript-detail.md`, with the detail of its long rules and the whole of those it now writes as one line; no rule's number changed. Rules 13 to 15, the client's, moved to `angular.md` as rules 20 to 22, because only client sessions need them, and their numbers here were retired with pointers; `packages/AGENTS.md`'s limit came down by their 5,000 bytes, and the client's stayed where it was. `typescript-dependencies.md`, the detail file of Issue-375, was renamed `typescript-detail.md`. The issue's body counted rules 27, 30 and 31 as enforced by a test or lint; a search found no check that holds them, so they stayed loaded.

## angular.md

The document. Written on 2026-10-24 (Issue-145) from the code on `main` and from decisions 0024, 0028 and 0030, with accepted practice stated as the rule and the code's distance from it under "Held back".

Why, the shape rules. Weighting accepted practice over the code as it was is the owner's call of 2026-10-24. The nine findings the `all` tier of angular-eslint raised that the fixer could not fix were four fields out of order, two switches without a default, two images without `ngSrc` and one method call a pipe replaces, fixed in the same pull request.

Rules 4 and 5, the generated client. Decision 0012's shape was reached on 2026-11-02 (Issue-156), which generated the client and replaced `fetch` with Apollo Angular; "Held back" has held nothing since. PR-192 had shipped a defect, a fragment spread on a union with no such member, found only at the stack URL, which validation against the committed schema means cannot recur. The pending state per control replaced a page-wide `busy` flag that disabled unrelated controls.

Rule 6, a wire value passing through. The review of PR-192 found `load()` failing whole on one new enum value.

Rules 4 and 6, the table typed by its closed set and the static files checked at their fetch. Both came from the checkup of 2026-11-09 (Issue-268): an `ENDINGS` table keyed by `string` and a `REFUSALS` table missing a type each fell back to the wire's spelling without a word from the compiler, and rule 4's "nothing else calls `fetch`" was loosened, because the art's JSON is not the hub's and was read with an `as` cast that nothing checked.

Rule 9. The layout arithmetic of Issues 89, 95 and 99 was argued over in numbers, and numbers in a function with a spec are what settled it.

Rule 14. The sentence on a live region is a candidate rule from the review of PR-361 (Issue-352), accepted by the owner on 2026-11-24. It was a comment beside the party's "Carrying" line since the review of PR-345, and the line that tells a new unlock, which comes in with the player's second read after the result is on the page, was written without it.

Rule 15. The test rule, decision 0044, was the owner's call of 2026-11-03; Angular's own harness is what the library review recommended keeping. The zoneless entry point follows from the owner's steer of 2026-11-04 away from deprecated modules.

Rule 17. The pixel constants that copied the tokens were true only at the default font size, which the review of PR-189 found.

Rule 19. Added on 2026-11-24 (Issue-352). The result page first asked the submit's result for the unlocks the run earned, a field the hub gained one pull request earlier: on `dev` the previous deploy already had it, and on `prod`, which had neither, the next release would have left every adventure open across it unsettled until the release after. Decision 0038 met the same limit once and accepted it; nothing said that the next field would meet it too. Rewritten on 2026-11-25 (Issue-355), by the owner's call: the rule of Issue-352 was that a field joins the submit's selection only once every environment's previous deploy has it, and what a result needed from a newer schema was read from an operation the current route alone answers. Issue-355's result needed what a caravan delivered; the agent proposed that second read, and the owner chose the cleaner shape, the fields on the submit's own result, with the break of the previous route said in the pull request. The rule now puts the cleanest shape first and makes the second read the exception.

Rule 10, 2026-11-27 (Issue-406, under Issue-269). The rule's example named `HEADER_PX`, which Issue-186 had removed; it names `STAGE_WIDTH` now. The battle scene had copied the stage's size and left its tile, bar and margin sizes as bare numbers.

Rule 17, 2026-11-27 (Issue-407, under Issue-269). Lint refuses a hex colour in the client's TypeScript, as a string or as a six-digit number, with `ground-sets.ts` excepted, a rule the owner accepted on the checkup of `6df7d6e`. The battle's health bar had been drawn in four hex numbers, which a rule on strings alone would not have caught; a scene reads a role at runtime through `readColourRole`, and the palette holds three more colours for the scene (decision 0061).

Rule 17, 2026-11-27 (Issue-408 and Issue-424, under Issue-269). `--text-xs` and `--text-title` joined the type sizes, where 0.7rem and 3rem had been literals; the layout specs read the region tokens from `styles.css` through `rootStyle`, where they had copied them twice.

Tiers, 2026-11-27 (Issue-428). The loaded documents kept reaching their limits: on PR-425 `typescript.md` went over `packages/AGENTS.md`'s 30,000 twice, by 46 bytes and then 77, and each time was reworded back under. The owner asked for a structural fix and accepted the three tiers of decision 0060's amendment. `angular.md`'s "Held back" and "Why" moved to `angular-detail.md`, with the detail of its long rules and the whole of those it now writes as one line; no rule's number changed. Rules 20 to 22 came from `typescript.md`, rules 13 to 15.

Rule 1, 2026-11-28 (Issue-440). The sentence on `linkedSignal` was added with the first state that needed it: a job's party pick, which opens with the last party sent on the job and starts again when the address names another job. The rule said how state is held and how it is derived, and nothing of state that is both written by the player and reset by what it follows; the other way to write it was an `effect` that sets a signal. The review of PR-442 found the sentence with no account here. It also found the pick following the job as posted, which is undefined while the job's facility reads as not built, and the cargo and who stays not starting again with the party; the three follow the address now.

Rule 15, 2026-11-28 (Issue-440). The sentence on browser storage in the companion is a candidate rule from the review of PR-442, accepted by the owner that day. Six spec files cleared storage in hooks of their own, five the local storage and one the session's, and from Issue-440 a Depart keeps the job's last party, so any spec that departs and then opens a job's page would have needed the line too. `src/test-setup.ts` clears local and session storage after each test, and the six files' own lines are gone.

Rule 23, 2026-11-28 (Issue-441). Written with the client's first motion outside the battle scene: an adventure's gains counted up in the result's dialog (decision 0065). The issue asked the standard to say what an animation in the page's CSS must honour and how a count-up is driven so that a spec can step it. The frame loop was the battle view's own token until then; it moved to `frame-loop.ts` so that a primitive could ask for frames without reading the battle's module. Rule 14's sentences on the dialog and on a number that counts up, and rule 2's and the companion's mentions of them, came with it. The sentence that motion never holds a control back is the owner's call of that day, that OK works from the first frame.

Rules 14 and 15, 2026-11-28 (the review of PR-443). Two candidate rules of that review, accepted by the owner that day. Rule 14 said every button says what it does, and the dialog's one button says "OK"; the clause says when it may. The companion's sentence on one list helper came from two specs that each wrote a variant of `listItems`, the adventure's for the dialog's lists and the gains block's for a component rendered alone; both are in `testing/page.ts` now, as `dialogItems` and `pageItems`. The same review found the gains block building a reader's words inside the component, against rule 9; they moved to `gain-words.ts`, with `rewardWords` from `job-words.ts`, so that a primitive does not read the camp's module.

Rules 8 and 22, 2026-11-30 (Issue-491). The initial bundle passed its warning with the forge's panel, 757.40 kB against 750 kB (Issue-490), and the owner chose, that day, loading on first use over raising the figure. Every panel of the camp but the heroes hall, where the camp opens, became `loadComponent`, which took the initial bundle to 689.84 kB, and to 692.42 kB once the smelting game's page, a chunk of its own, and what `Game` gained for it were written. Each figure is the production build's own report, read once. Rule 22's clause, that a build that warns is brought back under by rule 8 before the figure is raised, is the agent's wording of the owner's choice, listed in the pull request as a rule it introduced.

Rule 23, 2026-11-30 (Issue-491). The sentence on motion that is the play was written with the first mini game, smelting's gauge (decision 0070's second amendment). The rule had motion the page drives begin nothing for a player who asked for less, and show its end state; a game has no end state to show. Keeping the game from such a player, who can craft without it, was the other shape, and was not taken when the issue's shape was agreed with the owner that day: the play is the player's own choice once the page leads with the craft that needs none. A rule the agent introduced, listed in the pull request.

Rules 8, 9, 11, 22 and 23, 2026-12-01 (Issue-499). Written with the first working scene, the forge's, and the mini game's move into the stage (decision 0070's third amendment). Rule 8 gained `WorkStage`, because the game is a panel's child route and the stage is the camp's, and a panel had no way to the stage; a service the camp provides was taken over a second outlet in the stage, which would have made the game two routed components with one play to share. Rule 9 names the scene's two plain modules. Rule 11 names the scene and `show`, and gained the sentence on a page element over a scene: the heat's scale stands beside the furnace, and its place is computed from the view the scene reports, where a constant in the stylesheet would have been a second copy of the scene's layout that a change of the art would leave behind. Rule 22 names the scene's parts among what is published under a hash. Rule 23 gained the sentence on a scene that follows a play, and on the focus: the owner agreed on 2026-12-01 that the focus goes to Heat as the page opens, and to "Craft without playing" for a player who asked for less motion. The sentences in rules 8 and 11 are the agent's, listed in the pull request. Rule 11 gained `sceneApp` and the textures' sentence from that pull request's review, PR-501: the forge's scene put its canvas on the stage before its art had loaded, and laid its room again at a resize without destroying its tiles' textures, and the camp's scene and the battle's, both older, did the same; the owner decided on 2026-12-01 that all three are fixed there. A browser allows a page only so many WebGL contexts, and a texture is held by the sheet it was cut from for as long as the sheet is kept.

Rule 23, 2026-12-01 (Issue-502). The rule said where the focus goes as the game's page opens and nothing of its end. Heat held the focus through a play and is taken away when the play ends, as "Craft without playing" is when that craft is sent, so the focus fell to the page's body and a keyboard player started again from the top of the page; seen on Issue-499's stack and listed in PR-501. The owner agreed that day that the focus goes to "Back to Forge", and on to Try again where a refusal offers it, since that is the next thing to press. The page moves it only where it was on a control taken away, so a player who took it elsewhere during the play keeps it there; that condition is the agent's, listed in the pull request. The review of PR-503 found two more, which the owner agreed: the focus goes on to Try again only while it is still on the way back, so a player who moved it while the craft was out keeps it there too, and it moves without scrolling the page, as a press on the stage moves it to Heat, so that a phone's page does not jump under the finger. The result stays a live region, as rule 14 has it, and is not given the focus.

Rules 9, 11, 15, 22 and 23, 2026-12-02 (Issue-506). Written with the second working scene, the smithy's, and the smithing game's move into the stage (decision 0070's sixth amendment). Rules 9 and 11 name what the two scenes share, `work-layout.ts` and the one factory whose work says which scene it is for, because a second factory and a second stage would have been the first copied. Rule 15's detail gained the list over the stage: the blows left are a list of named items, each with its words, since a row of marks with one label reads to a screen reader as nothing. Rule 22's detail records the bundle, 699 kB. Rule 23 gained the effect that plays once, shown as one still picture to a player who asked for less motion, and its detail the tap: a button that is struck is read once a frame, and a press that begins and ends between two frames is still one blow.

## graphql.md

The document. It was written on 2026-10-24 (Issue-145) from the code on `main` and from decisions 0012, 0013, 0014, 0023, 0024, 0029 and 0030, with the API shape accepted practice asks for stated as the rule; the code reached that shape on 2026-11-02 (Issue-155, decision 0038).

Rule 6. The shape of errors as data is Apollo's "Errors as data" guide, read on 2026-10-24; what was weighed is decision 0038.

Rule 21. The review of PR-210 (Issue-208) found the list of the `errors` array's codes repeated in four other places.

Rule 23. `Player.name` was named from the token's email until decision 0043.

Rule 25. A candidate rule from the review of PR-346 (Issue-340), accepted by the owner on 2026-11-20. The first test that needed one outcome of a seed the hub issues, a settlement that credits a wolf's hide, which drops half the time, started an adventure for up to thirty players until the engine said one carried hide. It passed, and it said nothing about which seed it had settled.

Rule 26. A candidate rule from the review of PR-347 (Issue-341), accepted by the owner on 2026-11-23.

Rule 27. A candidate rule from the review of PR-359 (Issue-351), accepted by the owner on 2026-11-24, where only a comment in `packages/hub/src/submit.ts` said it.

Rule 28. A candidate rule from the review of PR-359 (Issue-351), accepted by the owner on 2026-11-24, where the check that the player holds a location's unlock was written out three times with a fourth to come (Issue-354).

Rule 29. A candidate rule from the review of PR-371 (Issue-354), accepted by the owner on 2026-11-25, where the resolver of startAdventure passed two undefined arguments to reach the caravan in the request.

Rule 30. A candidate rule from the checkup of 2026-11-27 (Issue-269), accepted by the owner that day. Two checks, a known location on two queries and a posted job on a third, had no test that sent what they refuse or read their words; every other check had one, written by hand beside it, and nothing said when one was missing.

Why. The rules for scalars, input objects and result unions were taken on 2026-10-24, when the owner weighted accepted practice over the code as it was: the hub's `GraphQLError` with a code in `extensions` was Apollo's older documented shape and still correct, but a union per mutation puts every refusal into the contract, typed. Both changes, the unions and the two tiers of error, touched the client and the stack test, which is why they were an issue of their own, Issue-155, and not a rubric's pull request. One place for each check (decision 0039) replaced checks written by hand in the verbs, correct and invisible to a reader of the contract, so that they ran after the reads they should have saved, and a test had to reach a verb to see them. Rules checked twice is the shape every transaction took from Issue-81 on. Logging lines and never bodies is the hub's observability module as first written.

Tiers, 2026-11-27 (Issue-428). The loaded documents kept reaching their limits: on PR-425 `typescript.md` went over `packages/AGENTS.md`'s 30,000 twice, by 46 bytes and then 77, and each time was reworded back under. The owner asked for a structural fix and accepted the three tiers of decision 0060's amendment. `graphql.md`'s "Held back" and "Why" moved to `graphql-detail.md`, with the detail of its long rules and the whole of those it now writes as one line; no rule's number changed. Rule 11's list of public fields moved there too: the `ACCESS` table's test holds it, and the review reads the detail file whole.

Rule 7, 2026-11-30 (Issue-491). The exception for a craft's input log was written with the hub's replay of a mini game (decision 0070's second amendment). A craft's record keeps the tier the log was played to and not the log, so a repeat has no log to be compared with. Keeping the log, up to 900 numbers on every craft's record, for a comparison that could refuse a repeat and change nothing else, was the other shape and was not taken; the shape was put to the owner when the issue's was agreed that day.

Rule 10, 2026-11-30 (Issue-491). The sentence on a craft's request id came from the review of PR-497, as a candidate rule the owner accepted. The rule said that the hub draws the seed and that the client sends no randomness, and the smelting mini game is seeded by the request id, which the client makes: it is both an id and a seed. Decision 0070 decides it and `docs/architecture/adventure-loop.md`, "What verification proves", explains why it is safe, but the rule a session writing the next mini game reads did not name the exception, as rule 7 names the input log.

## terraform.md

The document. Written on 2026-10-24 (Issue-145) from the roots and modules on `main`.

Rule 1, the backend stack. The checkup of 2026-11-09 found the backend stack's resources in its root, `terraform/backend/main.tf`, and left the owner the choice of a module or an exception. On 2026-11-27 (Issue-270) the owner chose the exception: the stack has one instance and no environment, and a module would have cost seven `moved` blocks and an apply by the owner against the bucket that holds every stack's state, for no change in what is managed. The same pull request moved the sandbox base root's one resource of its own, the placeholder record at the zone's apex, into the login-domain module, with a `moved` block.

Rule 2, the bootstrap module. The same checkup reported, at low confidence, ten lines of the bootstrap module that build an ARN from an account id. On 2026-11-27 (Issue-270) the owner chose the exception over passing the ARNs in. Six of the ten cannot be references: the boundary names its own ARN, the apply role carries the boundary, four are patterns and two are the management account's principals. The other four, the plan role, the budget's role, the freeze policy and the identity provider, could be references to the module's own resources and were left as strings, so that the six guardrails in the boundary's deny are written one way. Passing them in would have built the same strings in three roots, from names the module owns.

Rule 6, a name inside a prefixed parent. Accepted by the owner on 2026-11-09 from the checkup's candidates, and written on 2026-11-27 (Issue-270). The instances were the `ci` app client in the pool (`terraform/modules/base/user_pool.tf`), the `cognito` authorizer in the API (`terraform/modules/environment/api.tf`) and the roles' inline policies, none of which can collide across environments, because the parent's name carries the prefix.

Rule 10, the guardrail roles. Accepted by the owner on 2026-11-09 from the checkup's candidates, and written on 2026-11-27 (Issue-270). Read literally, the rule put the boundary on the budget's action role, and the boundary denies every IAM action on the apply role, which is the one thing that role exists to do.

Rule 11, the certificate and the state bucket. The checkup of 2026-11-09 found the certificate named in the rule and unguarded in `terraform/modules/base/certificate.tf` (Issue-262), and the owner chose on 2026-11-27 to add the guard and not to take the certificate out of the rule: in the sandbox account a replacement cannot finish, because each per-issue stack's distribution holds the old certificate from a state of its own and ACM refuses to delete a certificate in use. The state bucket joined the rule's list the same day, accepted by the owner from the checkup of 2026-11-27, with the guard on `aws_s3_bucket.state` (Issue-270).

Rule 13. On 2026-11-27 (Issue-396) the Terraform pin's move became a commit of its own in a pull request of versions and pins. Issue-396 moved Node, Terraform, Chromium and graphql-eslint in one pull request at the owner's call, and the review of PR-425 found the rule still asked for a pull request of its own; each version still has a commit of its own.

Rule 17, tflint. The floor gained tflint on 2026-10-24 (Issue-145), when the owner weighted accepted practice over the code as it was. Its first run found four things of two kinds: an unused variable the environment module declared and three roots passed, removed, and an unused data source that exists on purpose, annotated.

Rule 17, trivy. The floor gained trivy on 2026-11-02 (Issue-157). Its first run over `main` found 39 things of nine kinds. One was a fix, versioning on the replay bucket, whose objects are written once, so a version is never stored twice and a deleted timeline can be put back. Eight were scale-downs the rules already state, excused on the resource or in the ignore file.

Held back, the scale-downs trivy would fail. Excused by id in `terraform/.trivyignore` on 2026-11-02 (Issue-157).

Held back, a standing scale-down needs no open issue. A rule the owner accepted on 2026-11-27, from the checkup of `6df7d6e`: the checkup had raised this item, and `graphql.md`'s snapshot read, as stale because Issue-157 and Issue-175 are closed, where neither waits on a release that an issue could track. Issue-271 wrote the rule into `docs/runbooks/checkup.md`, rule 5, and a line above each item. The review of PR-434 found that the rule, as first written, let a closed issue stand for any scale-down, and so told the checkup not to raise the one thing `docs/process/best-practices.md`, rule 5, asks of a scale-down in security and platform management, a record in `docs/decisions/`. The rule was narrowed to ask for the record there, the Terraform item's scale-downs, decided on Issue-157, were written down as decision 0063, and the line above each item became a pointer to the rule (`docs/README.md`, rule 20).

Tiers, 2026-11-27 (Issue-428). The loaded documents kept reaching their limits: on PR-425 `typescript.md` went over `packages/AGENTS.md`'s 30,000 twice, by 46 bytes and then 77, and each time was reworded back under. The owner asked for a structural fix and accepted the three tiers of decision 0060's amendment. `terraform.md`'s "Held back" and "Why" moved to `terraform-detail.md`, with the detail of its long rules and the whole of those it now writes as one line; no rule's number changed.
