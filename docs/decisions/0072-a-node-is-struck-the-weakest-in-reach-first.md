# 0072: No ability for a node: a node is struck, the weakest in reach first, and its look goes by what is hit

- **Status:** Decided; built by Issue-520.
- **Date:** 2026-12-03
- **Settles:** Issue-520: whether chop and mine stay as abilities once a hit gathers nothing, which node a regular attack takes, and how a blow at a node looks. The shape was agreed with the owner on 2026-12-03, while agreeing Issue-493 (items on an adventure), and its last open point, the replays, in the Issue-520 session.
- **Amends:** 0051, "Chop and mine stay as abilities for their look": they are gone, and the look is the node's. 0058, "A unit aims as it did, without the rating", where chop and mine are aimed at the nodes of their kind, and its second amendment, where a gather ability has no target while a monster is in its reach, and its table of a forced chop on the first job: there is no gather ability, and a forced strike takes the wolf. A shot at a node, decision 0052's, takes the weakest node in reach, where it took the closest. 0070, "Items on an adventure" and its list of tags: there is no chop or mine to take no bonus, and a blow at a node is a strike or a shot that takes its tag's.

## Decision

**There is no ability for a node.** The abilities `chop` and `mine` are gone, with the effect kind `gather` and the tag `gather`. Since decision 0058 a hit gathers nothing: a node's drops go by the highest level of the drop's trait among the party's heroes standing, whoever swung, and a chop or a mine landed exactly as a strike does, the same damage and the same 300 ms warmup. What was left of them was which node they aimed at, where in the list they were tried, their look, and a forced choice of their own. With Issue-493 an item adds to every melee strike, at a node too, and a chop that was a strike by another name would have taken no bonus where a fighter's strike at the same tree does.

**A node is hit by a regular attack, a strike or a shot, in the second walk of the list,** when nothing else is usable, as a fighter's and a ranger's were already (decision 0051). A monster in reach is struck before any node, in a unit's list and forced alike, so the second amendment of 0058, which kept a chop from turning its back on a wolf, holds with no rule of its own.

**A regular attack aimed at nodes takes the weakest node in reach,** whatever its own selection, so one node is finished before the next is started, which is what the chop's `weakest` gave. Before, a strike aimed at nodes took the closest, with ties drawn, and spread its blows along a line. Equally weak nodes are drawn between, and the one struck is then the weakest. There is no preference by kind: a lumberjack no longer fells the trees before the veins.

**The villager, the miner, the lumberjack and the blacksmith each have strike and move up,** and differ by their traits alone. A villager on the near line could neither chop nor strike and moved up either way; on the front, with no monster in reach, it strikes the tree in the second walk, as it chopped it in the first. The forced choices are the unit's list, so Chop and Mine leave the page with the abilities.

**The look of an action goes by what it lands on.** A blow that lands on a tree draws the chop's effect, on a vein or an outcrop the mine's, and on a unit the ability's own, the slash for a strike; a projectile's own impact plays wherever it lands. The node's effect is kept in `NODE_EFFECTS` and the effect's provenance names its nodes, `nodes`, beside `abilities`. The weapon stays the unit type's.

**A stored timeline keeps playing, and the schema version stays at 3.** A replay is a stored timeline played by the client without the engine, whose events name an ability by its id as a string; the client checks only the schema version before it plays one, looks an ability's name and warmup up only where the id is known, and draws a landing by `effectOf`, which gives an unknown id the node's effect on a node and nothing elsewhere. In version 3 a chop only ever landed on a tree and a mine on a vein or an outcrop, so a settled replay plays, and looks, as it did. A run open across the deploy is verified by the version that issued it, as any is.

### What it changed, measured

Fifteen parties over 500 seeds of every job, 210 rows, before and after: each of the eight unit types alone, two villagers, a villager behind a lumberjack, a miner, a fighter or a ranger, and a lumberjack or a miner behind a fighter, a miner behind a knight. 23 rows changed and none in its outcome: every run is 0.1 s to 0.3 s shorter, one node finished before the next, except a ranger with a villager in the deep woods, 0.1 s longer. The deaths changed in "Goblins in the quarry" alone, where a melee party strikes the weakest outcrop and so reaches the goblin a little sooner:

| Party | Complete/retreat/defeat | Deaths over 500 runs |
| --- | --- | --- |
| fighter with a villager, a lumberjack or a miner | 499/0/1 | 53 → 33 |
| knight with a miner | 500/0/0 | 2 → 1 |

The job's test plays its party the other way round, the miner first: a miner with a knight has 2 runs with a death and then 1, none incomplete; a miner with a fighter 52 deaths and then 34, with 1 run incomplete and then 3, inside the test's bound of 1 in 100. Every job's test passes, so the first progression is still paid, and "Pick up sticks" is completed by a lone villager with the wolf on every seed, forced to either of its actions every turn or not, by the same run; a lone lumberjack or miner, of the villager's body and list, fights it the same way. Where an earlier record's table measures a run this moves, its seconds or the quarry's deaths, those numbers are superseded by these (rule 13 of the index).

## Considered and not chosen

- **Amending 0051 and 0058 in place.** Two records each with an amendment would say half of one change, and 0051's status line already carries three. A record of its own, with both status lines pointing to it, reads as one decision.
- **Moving the timeline's schema version.** It would have stopped every settled replay that names a chop or a mine for no gain: the client plays an unknown id already, and the look by target draws it as it was drawn.
- **Keying the look by the striker's trait,** a woodcutter's blow the chop's wherever it lands. The look would then say who struck and not what was hit, and a fighter's blow at a tree, which fells it as well, would look like a sword at a wolf.
- **Keeping chop and mine as abilities for their look alone.** The look needs no ability once it goes by the target, and a second ability is a second forced choice and a second blow the item's bonus would have to name.

## Facts checked

- **A stored timeline with a `chop` plays.** `isPlayableTimeline` reads the schema version only; the client's scene guards the warmup and the name lookup with `Object.hasOwn`, and the engine drops a forced ability not on the unit's list. Checked in the code on 2026-12-03, and by the engine's test that `effectOf("chop", "tree")` is the chop's effect.

## Where it is described

- `docs/design/battle.md`: the lists, the nodes, the first job and the look of an action.
- `docs/design/game.md`: the first job's odds.
- `docs/process/assets.md`, rule 34: an effect's provenance names its abilities or its nodes.
- `packages/engine/src/battle/resolution.ts` (`pickTarget`), `packages/engine/src/content.ts` and `packages/engine/src/action-art.ts` (`NODE_EFFECTS`, `effectOf`).
