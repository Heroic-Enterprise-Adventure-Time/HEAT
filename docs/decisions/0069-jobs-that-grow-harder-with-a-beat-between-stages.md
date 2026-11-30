# 0069: Jobs of easier stages that grow harder, with a beat between them where a retreat is certain

- **Status:** Decided; built by Issue-474: the beat, and "Wolves on the mill road" as the first job converted; not built: the other jobs converted and the travel kind out of the content, Issue-475
- **Date:** 2026-11-29
- **Amends:** 0058, its first numbers: the wolves job is three fights that grow harder, where it was a travel and two wolves, and arriving gives 30 XP, where it gave 20. 0066, the Retreat lesson: it is relevant in a beat as well as in a fight. 0031, the first progression: a fighter beside a villager is no longer safe on the wolves job, and a fighter beside two villagers is. The wolves job's rows in the tables of 0031, 0051 and 0052, which measure its old shape: this record's table is the wolves job's now. And 0059, its amendment of Issue-352: the road job's 20 XP is no longer the wolves job's, and the fighter with a villager it calls safe on the wolves job is not.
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
- `packages/engine/src/content.ts`: `BEAT` and the wolves job.
