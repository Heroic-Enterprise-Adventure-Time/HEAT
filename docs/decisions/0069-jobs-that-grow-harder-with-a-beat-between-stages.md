# 0069: Jobs of easier stages that grow harder, with a beat between them where a retreat is certain

- **Status:** Decided; built by Issue-474: the beat, and "Wolves on the mill road" as the first job converted; built by Issue-475: every other job converted, and "Pick up sticks" with its travel dropped and nothing else, so the travel kind is out of the content and stays in the engine and the client (its amendment below)
- **Date:** 2026-11-29
- **Amends:** 0058, its first numbers: the wolves job is three fights that grow harder, where it was a travel and two wolves, and arriving gives 30 XP, where it gave 20. 0066, the Retreat lesson: it is relevant in a beat as well as in a fight. 0031, the first progression: a fighter beside a villager is no longer safe on the wolves job, and a fighter beside two villagers is. The wolves job's rows in the tables of 0031, 0051 and 0052, which measure its old shape: this record's table is the wolves job's now. And 0059, its amendment of Issue-352: the road job's 20 XP is no longer the wolves job's, and the fighter with a villager it calls safe on the wolves job is not. The amendment of Issue-475 does the same for every other job but the first: the rows and sentences of 0031, 0051, 0052, 0058 and 0059 that measure a job's old shape are of that shape, and that amendment's tables are the jobs' now.
- **Settles:** Issue-474. The owner asked for longer adventures of easier stages that grow harder, with a definite end: a press-your-luck run, where a party sees how far it gets before it heads home. A retreat ordered when a stage completes is certain (`docs/design/battle.md`), but every job was a travel and then one or two real stages, so there was almost never a "between stages" to order one in, and a retreat was the roll in a fight.

## Decision

- **A job's stages grow harder, and the content lists each one.** A converted job is a few fights or gathers, the first easy, each a little harder than the one before, with nothing healed between them, since health carries from stage to stage (decision 0058). A job grows by a few stages, not by many. No formula scales a stage: the content writes every stage out, as it did.
- **A beat stands between two fights or gathers, and nowhere else.** `beat` is a stage kind of its own, a fixed length in which nothing happens, run as a travel is. An order given during it is taken up at its end, when the stage completes, so a retreat ordered in a beat is certain. The content's test refuses a beat anywhere but between two fights or gathers.
- **The beat is a stage in the engine, not a hold in the client.** The engine enters the next stage in the step that ends a fight, so there is no moment between two fights at which an order could be taken. A hold of the client's clock would stop the picture, not the engine, and the order would land in the next fight and be attempted there. A stage of positive length gives the order a step to land in, at the same simulated time in the live run and in the replay: the replay hands an order in when its time is at or before the engine's next event (`packages/engine/src/adventure/replay.ts`).
- **No dialog between stages.** The owner's call of 2026-11-29: a player's interactions with an adventure are to be mostly optional. The beat waits for nobody. Retreat is the button it always was, and the scene shows a beat as it shows a travel, the party walking while the road scrolls by. The page says "Between fights" where it says "On the road" for a travel.
- **The Retreat lesson is relevant in a beat too.** Its words stay. Where it pointed at Retreat in a fight under way, the party pressing on, and a hero down or at a third of its health or less (decision 0066, Issue-453's amendment), it now points there in a beat with the same party in the same state, which is where the retreat is certain.
- **A converted job opens with no travel.** The four seconds of travel at a job's start, in which nothing happens, go from a converted job. The travel kind stays in the engine and the client, because stored timelines hold travel stages and a replay must still read them. It leaves the content when the last job leaves it, by Issue-475, and the engine and the client keep it.
- **The timeline's schema version stays 3.** A beat is a new value of a stage's kind, as hide was a new material, and an older timeline reads as it did. The hub's `StageKind` enum is printed from `STAGE_KINDS`, so it gains `BEAT` with it.
- **Working assumption, the beat's length:** 3 s of simulated time, long enough to press Retreat at the normal speed; at 4× it passes in three quarters of a second, and a player who plays at 4× and means to head home from a beat pauses first. Every beat has the one length, `BEAT` in `packages/engine/src/content.ts`.
- **Working assumption, the first conversion:** "Wolves on the mill road", one wolf, a beat, one wolf, a beat, two wolves, arrive. The pay stays 10 cloth and the bonus 10 XP, so arriving gives each surviving hero 30 XP, the four wolves' 20 and the bonus. That takes a new hero to level 3, where the old job took it to level 2. "Pick up sticks" stays as it is (decision 0031).

### What the first conversion measures

Over 500 seeds per party, each pressing on from start to end (`packages/engine/test/adventure/wolves-job.test.ts`):

| Party | Pressing on |
| --- | --- |
| A lone villager, ranger, lumberjack or miner | Defeated on every seed, after beating the first wolf; home alive from the first beat on every seed with its 5 XP |
| A lone fighter | Defeated on every seed, after beating two wolves; home alive from the first beat on every seed |
| Two villagers | Defeated on every seed |
| A fighter and a villager | Completes on 487 of 500 seeds; a hero is lost on 167 |
| Three villagers | Complete on every seed; a hero is lost on 27 |
| A fighter and a ranger | Complete on every seed; the fighter is lost on 107, the ranger never |
| A fighter and two villagers, four villagers, two fighters, a fighter with a ranger and a villager | Complete on every seed with no death |

A fighter with a ranger and a villager brings home none to four hides beside the cloth: 33 runs none, 126 one, 195 two, 119 three and 27 four, the binomial shares of four wolves at one half each.

**Harder for a pair, on purpose.** With health carried and nothing healed, four wolves in three fights cost a pair more than two wolves in one: a fighter with a villager, which cleared the old job, now loses one of the two on about a third of its runs, and a fighter with a ranger loses the fighter on about one in five. That is the shape the owner asked for. A pair that sees the second fight go badly heads home from the beat with what it won.

**Verification costs no more that can be seen.** The hub replays the whole run inside the submit request (decision 0014), and a run of the converted job is about 12 to 20 seconds of simulated time, where the old job's was about 9 to 14. On a laptop the replay takes a median of 0.09 ms against the old shape's 0.07, over 300 seeds for a fighter with two villagers, and the stored timeline is about 22 KB against 11. On Issue-474's stack the two submits of the converted job made the calls every settling submit makes, two `GetItem`, one `Query`, one `TransactWriteItems` and one S3 `PutObject`, with a median of 119 ms, where the settling submits of the stack test, of the timber and ore jobs, had 129 ms on `dev` and 149 to 177 ms on the stack. No trace report holds a submit of the old wolves job, because the stack test plays the timber job.

## Amendment: the other jobs converted (Issue-475, 2026-11-30)

Every job of the content but "Pick up sticks" is now of the Decision's shape: two or three fights or gathers, the first the easiest, a beat between each, and no travel. The owner's calls, from Issue-475: one pull request for every job, and "Pick up sticks" does not grow harder or longer. It drops its four seconds of travel and keeps the rest, one gather of its tree and the arrival, with the same wolf one time in ten, time limit, haul and XP (decision 0031, amended to say so). No job of the content opens with a travel, so the travel kind leaves the content, as the Decision has it, and stays in the engine and the client for the stored timelines that hold one.

**Each job keeps what it brought home and its bonus.** A job's stages together hold the resources its one gather held, so the first progression's costs, each job's largest roll against its warehouse and a caravan's hauls stand as they were. Each kept its bonus, as the wolves job did, so a job that gained an enemy gained that enemy's XP. Where a job gained one it is the price of the ramp: a stage split in two, with health carried and the second the harder, sets a party against a little more than the one stage did, and an enemy added to the second keeps it from being the easier. Each shape was chosen by playing candidates over 500 seeds per party and keeping, of those that ramp, the one whose results stay nearest the old job's.

| Job | Stages, a beat between each | XP at its least roll |
| --- | --- | --- |
| Timber from the near woods | a tree; a tree; a wolf | 15 |
| Ore from the hill, Ore from the crag | a vein; a vein; a wolf | 15 |
| Goblins in the old workings | a vein and a goblin; two veins and two goblins | 30, was 25 |
| Lumber from the deep woods | a tree; one tree or two; a tree, and one wolf or two on half the runs | 15 |
| Scout the road to Highcrag | a bandit; a bandit and a wolf | 25, was 20 |
| Caravan to Highcrag, Caravan to Millbrook | a bandit, and a wolf on half the runs; a bandit and a wolf | 25, was 20 |
| Stone from the quarry face | an outcrop; one outcrop or two, and a wolf on half the runs | 15 |
| Goblins in the quarry | an outcrop and a goblin; two outcrops and a goblin | 25, was 20 |
| The deep seam | two veins and a goblin; two veins or three and two goblins | 35, was 30 |
| The old-growth stand | two trees and a bandit; two trees, a bandit and a wolf | 35, was 30 |

### What the conversion measures

Over 500 seeds per party, each pressing on from start to end (the job's own test under `packages/engine/test/adventure/`):

| Job | Party | Now |
| --- | --- | --- |
| Timber, the two ore jobs, the quarry face | every party played | Complete on every seed with no death, for the same hauls: villagers 60 to 72 timber and a lumberjack 84 to 100; 40 to 48 ore and a miner 56 to 64; 40 to 72 stone with a miner |
| Goblins in the old workings | four villagers | Complete on every seed; a hero is lost on 237, where it was most runs |
| Goblins in the old workings | a fighter and two villagers | Complete on 497; a hero is lost on 155 |
| Goblins in the old workings | a ranger and two villagers | Complete on every seed; a villager is lost on 15, where it was none |
| Goblins in the old workings | a ranger and a villager | Complete on every seed; the villager is lost on 328, where it was a few |
| Goblins in the old workings | a fighter and a ranger, with or without a villager | Complete on every seed with no death |
| Lumber from the deep woods | every party played | As before: a lone hero falls where two wolves roll, two villagers lose one on 57, and three villagers, a fighter with a villager and a lumberjack with a fighter, with or without a ranger, lose nobody |
| Scout the road to Highcrag | a fighter and a villager | Opens the road on every seed; a hero is lost on 22, where it was about a quarter |
| Scout the road to Highcrag | a fighter and a ranger | Opens it on every seed; the fighter is lost on 4, where it was about one in eight |
| Scout the road to Highcrag | three villagers; four villagers | Open it on every seed; a hero is lost on every seed; on 77 |
| Scout the road to Highcrag | a ranger and a villager | Defeated on every seed |
| Caravan to Highcrag | a fighter and one more hero or more; three or four villagers | Deliver on every seed |
| Caravan to Highcrag | two villagers; a ranger and a villager | Deliver on 191 and 249, where it was more than half; the cart arrives broken on most of the rest |
| Caravan to Millbrook | a miner and a knight; a miner and a fighter | Deliver on every seed; a hero is lost on 1 and on 4, where the miner and the knight lost none |
| Goblins in the quarry | a miner and a knight | Complete on every seed; a hero is lost on 2, where it was none |
| Goblins in the quarry | a miner and a fighter | Complete on 499; a hero is lost on 52 |
| Goblins in the quarry | a knight or a fighter with two miners | Complete on every seed with no death |
| The deep seam | a miner and a ranger | Complete on every seed; a hero is lost on 334, where it was a few |
| The deep seam | a ranger alone | Completes on 173, with no ore |
| The deep seam | a miner, a fighter and a ranger; a fighter, a ranger and two villagers | Complete on every seed with no death; 113 to 160 ore with the miner |
| The old-growth stand | a lumberjack and a fighter | Complete on every seed; a hero is lost on 26, where it was a few |
| The old-growth stand | a third hero beside them, a ranger or a fighter | Complete on every seed with no death, 170 to 199 timber |

**Harder for the smallest parties, on purpose, and three steps the owner may judge.** As with the wolves job, the pair or the trio that cleared a job with nothing to spare now loses a hero on some runs, and the party with one hero more still loses nobody. Three of those steps touch what the design calls safe. The goblins in the old workings: `docs/design/game.md` named a ranger with two villagers as the party that makes it safe, and it now loses a villager on about one run in thirty, while a ranger beside the fighter the progression has by then loses nobody. A caravan's pair with no fighter delivers on two runs in five to one in two, where it was more than half. And the deep seam's miner with a ranger loses a hero on two runs in three, where it was a few; a third hero still makes it safe.

**Verification:** a run is longer by its beats, and no job's run was timed against the old shape's, as Issue-474 timed the wolves job's; the time limits of every job still fit its largest roll for one villager and four, which the content's test plays.

## Considered and not chosen

- **A dialog at each stage's end, press on or head home, with a setting that turns it off.** Issue-474's recommendation. Declined by the owner: an adventure plays itself unless the player steps in.
- **A hold in the client alone.** It cannot make the retreat certain, as the Decision says, and a run held by one client and not by another would replay differently.
- **A stage of no length.** It would end in the step it began, and no order could land in it.
- **A formula that scales a stage's enemies.** A list of stages says exactly what a job is, and a job grows by a few stages, so a formula would hide what the content can say plainly.
- **Keeping the opening travel.** It adds four seconds in which nothing can happen, and the beat now does what travel was kept for, the walk the scene draws.

## Facts checked

- `packages/engine/src/adventure/engine.ts`, read 2026-11-29: `completeStage` ends the adventure as a retreat when retreat is selected, and otherwise enters the next stage in the same step. An order is taken at a step's start, stamped at `getNextEventTime()`.
- `packages/engine/src/adventure/replay.ts`, read 2026-11-29: an entry of the override log is handed in when its `acceptedAtSimTime` is at or before `getNextEventTime()`. `packages/engine/test/adventure/determinism.test.ts` plays the wolves job through its beats at frames of 1, 16, 33 and 5000 ms and gets the replay's timeline every time, and `engine.test.ts` a live run that orders the retreat on seeing a beat begin.

## Where it is described

- `docs/design/battle.md`: a job's stages, the beat, the retreat and Millbrook's board.
- `docs/design/game.md`: the first progression.
- `docs/architecture/adventure-loop.md`: the beat as built.
- `packages/engine/src/content.ts`: `BEAT`, the wolves job and, since Issue-475, every job but the first.
- `docs/design/game.md`: Highcrag's jobs, the road and the caravans, since Issue-475.
