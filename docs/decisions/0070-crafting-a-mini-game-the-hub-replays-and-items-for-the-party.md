# 0070: Crafting: recipes at a facility, a mini game the hub replays, and items a party takes on an adventure

- **Status:** Decided; built by Issue-490: the forge, "Smelt copper", the crafting traits with the miner's smelting, and the craft's transaction at the standard result, which amended it on 2026-11-30, the owner's calls, in the amendment below: a batch is capped by what the facility's level crafts at once, where the Decision says "The count is what the player asks for, up to what the camp holds and the warehouse has room for"; a recipe has a place for its unlock; and the mutation is `craftRecipe`, where the Decision writes `craft`. Built by Issue-491: the smelting mini game, the hub's replay of its log and the rolls, with a second amendment of 2026-11-30 below, which gives the game's numbers and the owner's calls on leaving the game and on a page of another version, and says the one thing a repeat does not compare, its log. The forge's art and the two icons are Issue-489's, made. Built by Issue-499, on the scene's art of Issue-498: a mini game played in the stage, in a scene of its facility at work, the owner's call of 2026-11-30 at the end of the second amendment, with a third amendment of 2026-12-01 below, which says the frame every mini game plays in and the owner's calls on what the forge shows. Amended by Issue-502 on 2026-12-01, the owner's call, in a fourth amendment below: where the focus goes when the play ends, which the second amendment left not checked. Built by Issue-492: the blacksmith's, the blacksmith, the copper sword as a resource a camp crafts and holds, a recipe's upgraded output and the smithing game's core, with a fifth amendment of 2026-12-01 below, which gives the owner's calls, the smithing game and its numbers, how a roll won is recorded, and the split of the work: the art is Issue-504's, the working scene's art Issue-505's. Not built: Issue-506 the smithing game played in the stage, until which a sword is crafted without playing; Issue-493 the item on an adventure and the job's cap on items
- **Date:** 2026-11-30
- **Settles:** Issue-467. The owner raised crafting on 2026-11-29: facilities that craft, intermediates held as resources, usable items that are a one-time bonus on an adventure, a mini game for each kind of craft with a variable result, heroes who carry crafting traits, and recipes gated by a facility and a discovery. It replaces two items of `docs/design/game.md`, "Heroes", that no record decided: weapons as a hero's equipment that lasts a number of fights, and consumables carried in a pack.

## Decision

### Recipes and what is made

- **A recipe is content.** It names the facility and the level that offer it, what it takes, what it makes, the crafting trait and the level it needs, and the mini game of its kind of craft. A facility now posts jobs, offers recipes, or both. The forge is the first that offers recipes, and it posts no job.
- **Everything made is a resource.** An ingot and a sword are each one more resource: one count per camp, capped by the warehouse, debited, credited and carried by caravan as copper ore is (`docs/design/game.md`, "Resources"). Nothing made has stats of its own in the data: one copper sword is every copper sword, its numbers in the content.
- **An item is a resource the content gives an effect** ("Items on an adventure" below). The effect is all that sets a sword apart from an ingot.
- **A recipe may need an unlock, and the first ones need none.** A discovery is an unlock (decision 0059). Today an unlock is earned only by a job's arrival, so a recipe discovered by bringing home a resource, or by defeating an enemy with a trait standing, waits for the engine to gain that way of earning one. It is not among this record's build issues.

### Crafting traits and the hero who crafts

- **A crafting trait is the unit type's, as a gathering trait is** (decision 0058): named for the craft, `smelting` and `smithing`, with a level from 1, in the unit type's one list of traits. The miner carries smelting 1; the blacksmith, a new unit type, smelting 2 and smithing 2 (the owner's example).
- **A craft names its hero.** The hero is the player's, at that camp, alive and on no adventure, and carries the recipe's trait at its level or above. Crafting does not mark the hero, takes no time (decision 0002) and gives no XP. Naming the hero is what a later cost per hero would attach to; nothing is built toward energy (Issue-337).

### The craft

- **One request, one transaction.** The `craft` mutation carries a request id, the camp, the recipe, the hero, a count and the mini game's input log. It names a location, so a location the player has not unlocked is refused as every verb that names one refuses it: by its read, and by a check on the unlock's item in its transaction (decision 0059; `docs/architecture/camps.md`). Its transaction debits each input, count times, on the condition that the balance covers it; credits the output on the condition that the balance and the warehouse's level are those read; and writes a record of the craft under the request id, once. A repeat of the request answers that record, so a retry crafts nothing more and rolls nothing again.
- **One play crafts a batch.** The count is what the player asks for, up to what the camp holds and the warehouse has room for, so twenty ingots is one game and not twenty.
- **A craft that does not fit is refused.** Where the standard output would pass the warehouse's cap, the craft is refused and says the room. A drop over the cap is lost because the job did not say what it drops; a craft hides nothing. What a bonus adds stops at the cap, and the result says what was lost.
- **A recipe does not take what it makes,** because a DynamoDB transaction touches an item once (decision 0059, "Facts checked"). The content's test refuses such a recipe.

### The mini game

- **Each kind of craft has one, and it is deterministic.** Its core is in the engine package, stepped in fixed ticks with no clock of its own: a seed and an input log give a score, and the content's thresholds turn the score into a tier, standard, good or perfect. The seed is the craft's request id.
- **The hub replays the log and trusts nothing else.** The browser sends what the player did, not how well it went. The hub replays the log with the same seed to a tier. A log is bounded in length and refused beyond it.
- **The tier buys odds, and the hub rolls.** A recipe has a row for each level of its trait, as a drop has (decision 0058), and a row gives each tier a chance. The hub rolls once for each unit crafted, with its own randomness, as it draws a recruit's name. For a resource a roll won adds one more of it. For an item a roll won makes that unit the recipe's upgraded output. The record of the craft keeps the tier and what the rolls did.
- **No play is the standard tier.** An empty log crafts at standard, so a player who cannot or will not play still crafts, and the stack test and `dev`'s smoke test craft as they submit an adventure, with an empty log. The smoke test of `prod` signs in as no one and writes nothing, so it does not craft.
- **What the replay proves.** It proves the tier is reachable under the rules with that seed. It does not prove a person played: the seed is the browser's own, and a modified client can work out a perfect log. So the perfect tier's chance is one we are content for every player to have, and the trait's level, which is the hub's own data, carries more of the reward than the play.
- **Working assumption, the smelting game,** agreed with the owner: one button, held and released to keep the heat inside a band for about fifteen seconds, by mouse, touch or key. The heat rises while the button is held and falls while it is not, the band drifts by the seed, and the score is the share of ticks inside the band. The smithing game is agreed when Issue-492 starts.
- **A craft and its mini game are built together** (the owner, 2026-11-29): each kind of craft is a whole slice, and its game is not a second project. Issue-490 and Issue-491 are one after the other for the size of a pull request, and the forge is not finished until both are merged.

### Items on an adventure

- **An item serves the whole party** (the owner, 2026-11-30). Nothing is equipped and no hero holds one. An item's effect says what it adds and to which of the party's actions, by the ability's tag: a copper sword adds 1 to the damage of every melee attack the party makes.
- **The effect is a whole number, not a share.** A hero's damage is 4 to 7 and the battle subtracts it whole, so a tenth of it is nothing. The owner's example of 10% and 40% becomes +1 for the standard sword and more for a better one.
- **The battle adds it where the tagged ability lands.** The snapshot names the items the party took. A hero's strike deals its damage and the party's bonus for `melee-attack`; a chop, a mine and a shot carry other tags and take none, and a monster's attacks take none. Adding the bonus to a hero's damage in the snapshot would have left the battle unchanged, and would have made a villager chop faster for carrying a sword.
- **Taken at the start, used up by the run.** The player picks the items on the job's page from the camp's stock. The start's transaction debits them as it debits a caravan's cargo. They are used up however the run ends, an arrival, a retreat or a party all down; a discard returns them to the camp up to its cap, as it returns a cargo (decision 0059).
- **A result says what the party took.** A result and a replay are public, and the bonus is in every blow of the replay, so the items are said as the drops are.
- **The cap on items is a mechanic of its own** (the owner, 2026-11-30). A job says how many items its party may take, and a level of a facility at the camp may add to that, so where the cap allows more than one, effects add. At first every job says 1 and no facility adds.
- **Decided (direction): a job says how large its party may be,** as it says its cap on items (the owner, 2026-11-30). Today every job takes one to four. The owner's example is the scheduled event of step 5, one hero and one item. It is built with the first job that says fewer than four, and designed with that event (Issue-469).
- **Later, a kind of effect used through an override,** such as a heal: the same resource, the same pick and the same debit, with an effect the player spends during the run. This is where the consumables of `docs/design/game.md`, "Heroes", went.

### What it replaces

- **A weapon is not a hero's equipment.** `docs/design/game.md`, "Heroes", had each unit type use one weapon kind, crafted, lasting a number of fights, with unarmed numbers when it broke. None of it was built. A sword is now an item the party takes. The weapon a unit is drawn with stays its unit type's (`docs/design/battle.md`).
- **A consumable is an item.** The pack chosen at the start is the pick of items, within the job's cap.
- **Found by a search of the code, the art and the procedures, and corrected with this record** (`docs/README.md`, rule 15). Two comments said a hero's own weapon would one day replace the lookup by unit type: the header of `packages/engine/src/action-art.ts`, and the one on `weaponOf` in `packages/client/src/app/adventure/battle/battle-scene.ts`. `docs/process/assets.md`, rule 32, `scripts/prop-sprite-set.mjs` and the provenance of the seven sets under `art/weapons/` called a weapon's still picture its icon in the inventory. No code read either: the lookup stays by unit type, and an item's icon is a resource's, made by `docs/runbooks/resource-icon.md`.

### Open

- Whether a party may take two of the same item where a cap allows two: settled in Issue-493, or when the first cap above 1 exists.
- Which facility's level raises the cap, and whether a job such as the scheduled event takes that addition.
- A craft by more than one hero. No first recipe needs it.
- What earns a discovery, beyond a job's arrival.
- Whether any item raises the chance of a retreat, as `docs/design/battle.md` supposed before this record. It would be a kind of effect of its own, since a retreat is no tagged ability.

### The first numbers

Working assumptions, the content's, each checked by the issue that builds it.

| What | Costs or takes | Gives or needs |
| --- | --- | --- |
| The forge, Millbrook, level 1 | 60 pine logs, 40 copper ore | "Smelt copper" |
| Smelt copper | 5 copper ore | 1 copper ingot; smelting 1 |
| The blacksmith's, Millbrook, level 1 | 80 pine logs, 10 copper ingots; the forge at level 1 | "Forge a copper sword" |
| A blacksmith | 10 copper ingots, 20 pine logs | smelting 2, smithing 2; fights as a villager |
| Forge a copper sword | 5 copper ingots, 10 pine logs | 1 copper sword, or a fine one on a roll won; smithing 1 |
| A copper sword, a fine copper sword | | +1 and +2 to the party's melee damage |

| The chance of a roll won, in 100 | Standard | Good | Perfect |
| --- | --- | --- | --- |
| Smelting 1 | 0 | 10 | 20 |
| Smelting 2 | 10 | 20 | 35 |
| Smithing 1 | 0 | 5 | 10 |
| Smithing 2 | 5 | 15 | 25 |

Copper ingots pay for nothing until Issue-492, as hide paid for nothing at first (decision 0058), which the owner accepted.

## Amendment: the forge and the craft at the standard result, as built (Issue-490, 2026-11-30)

**A batch is capped by the facility's level.** The owner's call, 2026-11-30, when the issue's shape was agreed: plan for batches of one recipe, where a larger batch may need the facility upgraded. So a facility's level says how many of a recipe it crafts at once, `batch` beside its cost in the engine's `FACILITIES`, and a craft's count is at most that, as well as what the camp holds and the warehouse has room for, which are the two limits the Decision gives. A count within a higher level's batch than the one built is refused with `Requires`, naming that level, as a job that needs its facility higher is; a count no level crafts is malformed input. **Working assumption:** the forge's one level crafts 5 at once. No facility has a second level that crafts more, so that refusal is proven with levels the tests pass, and not with the content.

**A recipe has a place for its unlock.** The owner's call, the same day: leave room for recipes gated by discoveries. `Recipe.unlock` is optional and no recipe names one. Where one does, the hub reads the player's unlocks before the craft and its transaction checks the unlock's item, as a location's is checked, and a recipe the player does not know is refused in the words of a recipe the camp does not have, so it is not said to exist; the page lists only the recipes the player knows. What earns a discovery is open, as the Decision leaves it. The hub's tests craft a recipe they add to the content; the page's filter has no recipe to be tried on.

**The mutation is `craftRecipe`,** a verb phrase naming what it does to what (`docs/standards/graphql.md`, rule 3), where the Decision writes `craft`. It carries no input log, and its record no tier, until Issue-491. The record says when the craft was made as `madeAt`, because the schema's lint refuses a field that opens with its type's name. A craft the warehouse has no room for is a refusal of its own, `WarehouseFull`, with the resource, the amount the craft makes and the room.

**The order of the refusals:** the facility, then the hero, then what the camp holds, then the warehouse's room. A camp with no forge is told so whoever it names, and a hero who cannot go is named before the stock is counted. A hero whose unit type does not carry the recipe's trait at its level is malformed input, because the page offers only the heroes who do.

**The API's enum of traits is `Trait`,** which was `GatheringTrait`: a unit's one list carries both kinds, as the Decision says, so one enum names them. The engine keeps `GATHERING_TRAITS`, which the drops read, and adds `CRAFTING_TRAITS`, the two together being `TRAITS`. No value on the wire changed and no operation of the client names the type.

**The page.** The forge's panel lists its recipes above its build section: what a batch takes beside the camp's balance, what it makes beside the warehouse's room, the heroes at the camp who can craft it, the highest level first, and the count, set by the steps that set a caravan's cargo, which became one shared control for the two. The reason the camp cannot craft one is the engine's rule, said beside the disabled button; the hub's refusal and what a craft made are said in place. The forge stands at (308, 214) in Millbrook's layout, across the lower grass from the caravan hub and beside the stand-in site of the art's mock-up (Issue-489, `art/mockups/millbrook-forge-400x225-3x.png`): the owner's call, 2026-11-30, seen in the scene on the issue's stack. **Working assumption:** the Craft button carries the build icon.

**The stack test crafts on a sandbox stack alone,** where the playtest grant (decision 0067) gives what the forge, a miner and one smelt cost. `dev` has no grant, and the test builds no forge there, so on `dev`, as on every stack, it checks only that a craft by the villager, who carries no smelting, is refused as malformed (`docs/process/development.md`, rule 1).

**Not proven with the content,** because the content cannot show it yet: the best hero first among heroes of different levels, since the miner alone smelts, which the panel's spec shows with an offer it is handed; and the two above, a batch that needs a higher level and a recipe that needs a discovery.

## Amendment: the smelting mini game, the replay and the rolls, as built (Issue-491, 2026-11-30)

**The game's numbers. Working assumption,** every one, the game's feel being the owner's to judge at a stack. The core steps 60 ticks a second for 900 ticks, fifteen seconds (`SMELTING`, `packages/engine/src/mini-game/smelting.ts`). The heat runs from 0 to 1000, starts cold, rises 7 a tick while the button is held and falls 5 a tick while it is not. The band is 200 wide and its centre moves between 200 and 880, toward a place the seed draws, at a pace the seed draws, 1 to 4 a tick, and draws again on arriving: its foot is always above cold, so a furnace nobody heats scores nothing, and it always moves slower than the heat, so it can be followed. The score is the ticks the heat spent in the band; good is half of the play's ticks and perfect four fifths (`MINI_GAME_RULES`). Every number is whole and every step adds, subtracts or compares, so a browser and the hub count the same. A recipe names its game and its rows of chances: smelting 1 wins on no roll in 100 at standard, 10 at good and 20 at perfect, the Decision's working assumption, and a row for smelting 2 is written, 10, 20 and 35, which no unit type holds until the blacksmith (Issue-492).

**The input log** is the ticks at which the button changed, ascending, the first a press. The button changes at most once a tick, so a log is never longer than its game, 900 entries, which is the bound the Decision asks for, held by the schema and by the hub. A log out of order, past the play's end or longer is malformed input, and an empty one is the standard tier with no play.

**What a play reaches,** measured once on 2026-11-30 over 500 seeds and held by no test (`docs/standards/typescript.md`, rule 27): a player modelled as holding the button while the heat is under the band's middle, deciding at an interval on what it saw a lag earlier. It is a model of reacting and not of a person, who also sees where the band is going.

| Decides every | On what it saw | Share of the smelt in the band, median | Tenth to ninetieth seed |
| --- | --- | --- | --- |
| tick | now | 97.7% | least 96.3% |
| 100 ms | 100 ms ago | 97.1% | |
| 200 ms | 200 ms ago | 78.0% | 69.4% to 85.1%, least 55.2% |
| 250 ms | 250 ms ago | 67.6% | 59.1% to 74.6% |
| 333 ms | 250 ms ago | 58.0% | |
| 400 ms | 300 ms ago | 49.6% | |
| 500 ms | 333 ms ago | 44.8% | |
| 667 ms | 333 ms ago | 41.0% | |
| 1 s | 500 ms ago | 28.6% | |

So a program is perfect on every seed, as the Decision expects; a quick reaction alone is good and sometimes perfect; and a slow one is standard, which costs nothing but the chance.

**What the replay costs:** a replay of the longest log, 900 entries, took 0.006 ms, the mean of 2000 in Node on the owner's laptop on 2026-11-30, measured once. It is nothing inside a request, which settles the first of the two things the Decision left unchecked for this issue.

**A page on another version** is the second. The owner's call, 2026-11-30: a craft whose log is not empty, from a page whose `heat-version` header is not the hub's own version, or that sends none, is refused with `EngineUpdated`, naming the hub's, and nothing is written; the page says so, offers no retry, since the same log would be refused again, and loads the new version once the player leaves the game. The previous deploy's route (decision 0030) is not used: it exists for an adventure opened under one deploy and submitted under the next, and a craft is one request with nothing in flight between two, so what a deploy in the middle of a play costs is fifteen seconds of play and no resources. The page's reload for a new version is held while a craft is played or sent, as it is held while an adventure is open. An empty log needs no engine and is taken from any page, which is how the stack test crafts. A page loaded before this issue's deploy sends no log at all, and the schema, which requires one, refuses its craft at validation with HTTP 400. That refusal carries the hub's flag for a page of another version, so the page loads the new one, and nothing is taken. It is one deploy's break, of `dev`, where Issue-490's craft was live, and of no other environment, `prod` having had no craft; it is said and not designed around with a default of an empty log, which would stay in the schema and let any later page leave the log out unnoticed (`docs/standards/angular.md`, rule 19; the review of PR-497). A repeat is answered before the version is asked, because its craft is made.

**Leaving the game,** the owner's calls, the same day. The game's page has a button, "Craft without playing", which sends the empty log, and going back before the first press crafts nothing. Leaving once the play has begun drops the play and crafts nothing, since nothing is sent before the play's end. What follows from that and is accepted: a play going badly can be left and begun again under a new request id, at the cost of the time alone, the tier buying only a chance.

**A repeat's log is not compared.** `docs/standards/graphql.md`, rule 7, refuses a request id reused with other input, and a craft's location, recipe, hero and count are compared as before. The log is the one input excepted, and rule 7 now says so: the record keeps the tier and not the log, up to 900 numbers nobody reads again, and with the craft made and its rolls rolled, a log that differed could change nothing. What it gives up: a client that sent two logs under one id would not be told. The record gains `tier`, `bonus` and `lost`, and one made before this issue holds none of them and is read as standard with nothing added, which is what it was, so no migration (decision 0068) writes them.

**The rolls.** One draw in 100 for each unit of the batch, `node:crypto`'s, made once for a request however often it reads the camp again, against the chance of the tier in the row of the hero's trait level; each draw won adds one more of the output. The standard result is what a craft that does not fit is refused for, and what the rolls won is credited with it up to the warehouse's cap, the record and the ledger saying what the cap turned away, as the Decision has it.

**The page.** A recipe's Craft button opens the game, a panel of its own under the facility's, `/camp/<location>/<facility>/recipes/<recipe>` with the hero and the count in the query, and the craft is made there. The request's id is made as the page opens, because it seeds the play. The clock starts at the first press and is stepped by the page's frame loop, so a play stands still in a hidden tab. The button is held by pointer, or by Space or Enter, and is let go wherever the pointer lifts and when the window loses the keyboard. The gauge shows the heat, the band, the seconds left and the share of the smelt spent in the band against the two thresholds; it is the page's own elements and stylesheet, in relative units, and not the PixiJS scene. "Craft without playing" is disabled once a play begins, so a slip cannot throw the play away. The result says the tier, what was made, what the rolls added and what the warehouse had no room for; a refusal is said in place, with a way to send the same request again, the same id and the same log. A player who asked for less motion is given the same game, since its motion is the play, on a page that leads with "Craft without playing", so that nothing moves unless they choose to play (`docs/standards/angular.md`, rule 23, which gains the sentence).

**Where a mini game plays, decided since (the owner, 2026-11-30, with this issue's pull request open) and built by Issue-499, in the amendment below.** The game in the panel is what this issue built, and it is not where it stays. A mini game plays in the stage, the main area of the page, in a scene of its facility at work: for the forge, the furnace, its fire and the bellows. The stage shows that scene whenever the facility's panel is open, not only during a play. The gauge and the button go to the stage with the game, and the panel keeps the choice of recipe, hero and count, and the words. It is the frame for every mini game, smithing's and those after it, so Issue-492 builds smithing into the stage and never into the panel. It was not done in this issue because the scene's art has to exist first, and nothing built here is lost by the move: the core, the log, the hub and the page's parts stay, and only where the page puts them changes. The art is Issue-498 and the move Issue-499, which amended this record when it was built.

**The initial bundle,** the fix that rides with this issue by the owner's call of 2026-11-30: it was 757.40 kB on `main` after Issue-490, over the 750 kB at which the build warns. Every panel of the camp but the heroes hall, where the camp opens, is now loaded on first use, which brought it to 689.84 kB, and with the game's page, a chunk of its own, and what `Game` gained, it is 692.42 kB. The warning stays at 750 kB (`docs/standards/angular.md`, rules 8 and 22).

**Not proven with the content,** because the content cannot show it yet: the second row of chances, smelting 2's, which the hub's tests roll with a recipe they pass. **Checked by the owner:** the game's feel. The owner played the smelt on the branch's stack on 2026-11-30 and found it good, so the numbers stand as they are. **Not checked:** the game with a screen reader; where the focus should go when the play ends; and a real phone's touch screen, the pointer events having been tried in the session's browser alone.

## Amendment: a mini game plays in the stage, as built (Issue-499, 2026-12-01)

**The frame for every mini game.** While the panel open is a facility's that has a working scene, or a page under it, and the camp has built that facility, the stage draws the working scene in place of the camp's. The forge is the first. A facility not yet built shows the camp, as before: it has no fire to bank. One scene stands on the stage at a time, and the one before stays until the next has drawn, so the stage is never empty between them, and a scene whose art does not load leaves nothing of itself there: the one before stays, and the failure is reported as the page's own error; the stage's box keeps the camp's size, so the page does not jump; the camp's scene is made again when the player leaves the facility. At rest the forge's fire is banked, its bellows stand open and nobody is at them. A recipe's game keeps its address, `/camp/<location>/<facility>/recipes/<recipe>` with the hero and the count in the query, and is still a page under the facility's panel: the panel keeps the craft's words, "Craft without playing", how to play, the result and a refusal, and the gauge and Heat stand over the stage.

**One clock.** The scene reads the play's state, the one the gauge reads, and keeps no clock of the play, only its fire's own loop: the game's page hands the camp what the scene shows, the fire by where the heat stands against the band, banked outside a play, how far the bellows are shut, and the hero's pose (`packages/client/src/app/camp/scene/forge-work.ts`, plain functions of the play). So the scene and the gauge cannot disagree, and the log is what it was. Nothing of the second amendment changes: the engine's core, the input log, the hub's replay and rolls, the request id as the seed, leaving before the play ends crafting nothing, `EngineUpdated`, and the reload held while a craft is under way.

**The gauge and Heat** are the page's own elements over the stage, in relative units, and not drawn on the canvas, so a screen reader meets the same two meters and the one button as before. The heat's scale stands beside the furnace at every scale, placed by the scene's own arithmetic from the view the scene reports and never by a second copy of it, so it is not drawn until the scene has reported one (`forge-layout.ts`; `docs/process/best-practices.md`, rule 10); the readings, where the heat is, the seconds left and the share of the smelt in the band, are in the stage's top corner, and Heat at its foot. Their words grow with the scene's scale and never fall below the player's own font size. A press anywhere on the stage, by a finger or the mouse's primary button, is a press of Heat while the play can be played, and another button keeps what it does on any page: it is the one control, which a keyboard and a screen reader meet as a button, with its reach stretched over the stage. What that gives up: a finger dragged on the stage does not scroll the page while a play can be played. Craft opens the game's page and the page moves the focus to Heat, where Space or Enter plays; a press on the stage leaves the focus there.

**What the forge shows, the owner's calls of 2026-12-01,** agreed before the work and recorded on the issue. The hero the craft names stands at the bellows, facing east, from the moment Craft opens the game, and the place is empty at rest; choosing a recipe, a hero or a count shows nothing in the scene before Craft. The hero stands at ease before the first press, holds the frame its act holds while Heat is held, and stands ready while it is let go. The hand does not follow the handle, the art being out of this issue's scope. The bellows pump, shut and open again, for as long as Heat is held, the press's five frames there and back at 12 a second, two thirds of a second a pump; let go, they open from where they are and stand. When the play ends the fire banks, the bellows stand and the hero stands at ease, and the gauge keeps its last reading beside the result. The scene is drawn at the largest whole number of device pixels to an art pixel at which the room's core, 176 by 112, fits the stage, and at no more than 6 CSS pixels: 2 on a phone's stage, 6 on the widest page's, where it shows more of the room and not a larger furnace. For a player who asked for less motion the scene steps between still pictures, one frame of each fire and the bellows open or shut with the button and nothing between, and the focus goes to "Craft without playing" in place of Heat, so that nothing moves unless they choose it (`docs/standards/angular.md`, rule 23).

**What the next mini game finds, and what is still the forge's alone.** The frame is `WorkStage` (`packages/client/src/app/camp/work-stage.ts`), which the camp provides: a game hands it the template of its controls, which the camp draws over the stage, and what the scene shows of its play, and reads back the view the scene drew. The art build publishes a scene's parts by the list `WORK_SETS` (`docs/standards/angular-detail.md`, "Rule 22"). What is written for the forge and for nothing else yet: the camp knows one working scene, by the facility's kind, and what a scene is shown is the forge's own shape, a fire, the bellows and a hero. Issue-492, which builds smithing into the stage, widens both; they were not made general here because one scene does not say what two have in common.

**Smaller things the agent chose, each a working assumption for the owner to judge on the stack.** No control stands over the stage at rest. The gauge and Heat leave the stage when a craft is sent without a play, as the gauge left the panel. The line under the share's meter is short over the stage, "62% in the band: good.", the meter's own value keeping the full sentence, and where the tiers begin is said in the panel. The still frame of each fire is the agent's pick.

**The initial bundle** is 694.98 kB with this issue, from the production build's own report, read once on 2026-12-01, under the 750 kB at which the build warns: the forge's scene and its art's loader are a chunk of their own, loaded when the forge's panel first opens, and what the first load gained is the camp's side of the frame.

## Amendment: the focus at the play's end, as built (Issue-502, 2026-12-01)

The second amendment left one thing not checked that this one decides: where the focus goes when the play ends. Sending a craft takes away the control that sent it, Heat at the play's end, "Craft without playing", or Try again, and the focus would fall to the page's body, so a keyboard player would begin again at the top of the page.

**The owner's call of 2026-12-01,** agreed before the work and recorded on the issue: the focus goes on to "Back to Forge" as the craft is sent, and on to Try again where a refusal offers it, since that is the next thing to press. The result is not given the focus; it is told by its live region, and a refusal by its alert (`docs/standards/angular.md`, rules 14 and 23).

**The agent's conditions, for the owner to judge.** The focus moves only where it was on the control taken away, so a player who took it elsewhere during the play keeps it there; and it goes on to Try again only while it is still on the way back, so a player who moved it while the request was out keeps it there too. It moves without scrolling the page, as a press on the stage moves it to Heat, so a phone's page does not jump under the finger when the play ends (`packages/client/src/app/camp/panels/craft-game.ts`).

## Amendment: the blacksmith's, the blacksmith and the copper sword, as built (Issue-492, 2026-12-01)

**The split,** agreed with the owner on 2026-12-01 as the issue's session opened. The issue was the whole slice and is four: the art is Issue-504, the building with its mock-up in Millbrook, the icons, the blacksmith's two sprite sets and its hammer, made; the blacksmith's working scene, its art, is Issue-505; the smithing game played in the stage is Issue-506, on that art, as Issue-499 was on Issue-498's; and this issue is the content, the game's core, the hub and the words. The Decision has a craft and its mini game built together. They still are, in the sense it gives: the blacksmith's is not finished until Issue-506 is merged. Until then a sword is crafted only by "Craft without playing", at the standard tier, where the blacksmith's row still gives it a chance.

**What it is called in the content:** the facility `smithy`, shown as "Blacksmith's"; the unit type `blacksmith`; the trait `smithing`; the resources `copper-swords` and `fine-copper-swords`; the recipe `forge-copper-sword`, "Forge a copper sword".

**The owner's calls of 2026-12-01.**

- **A roll won that the warehouse has no room for makes that sword standard,** and the result says so. The Decision turns away what the rolls add beyond the cap, which for a resource is one more of it; for an item the roll adds nothing, so there is nothing to turn away, and the player keeps the sword.
- **The blacksmith carries smelting 2 and smithing 2 and nothing else,** with a villager's stats and a villager's actions. It has no gathering trait, so it brings home nothing from a tree, a vein or a wolf.
- **The blacksmith's crafts five at once,** as the forge does.
- **Where the blacksmith's stands in Millbrook** is settled on Issue-504's mock-up, as the forge's place was on Issue-489's: the owner picked site A, beside the forge at the foot of the square.
- **The blacksmith is drawn with a smith's hammer,** a weapon of its own, `hammer-01`.

**The upgraded output.** A recipe may name one, `Recipe.upgraded`, a resource of its own that the recipe neither makes nor takes, which the engine's test holds the content to, because the craft's transaction credits each holding once. A roll won makes that unit the upgraded output in place of the standard one, so a batch of three makes three. Each of the two is credited under its own cap, with a ledger entry of its own. The refusal for want of room is read on the standard output alone, before any draw, as it is for every recipe: a batch that would not fit as standard swords is refused, whatever room the fine ones have. The record's `made` is what was made standard, which may be none; `upgraded` is the resource and the amount made as it, absent where none was; `bonus` is that amount; and `lost` is what the rolls won that was made standard for want of room. `Craft.upgraded` says it on the graph. The keys and the transaction are `docs/architecture/camps.md`.

**The smithing game: timed blows,** agreed with the owner on 2026-12-01. One button, as smelting has, and the other skill: timing, where smelting is balance. A marker runs along a bar and a press is a hammer blow, scored by where the marker stood against a mark. **Its numbers are working assumptions,** every one, the game's feel being the owner's to judge once it is played in the stage (Issue-506). The core steps 60 ticks a second (`SMITHING`, `packages/engine/src/mini-game/smithing.ts`). A play is 8 blows. A blow may take 150 ticks, two and a half seconds, and opens with the hammer lifting for 30 of them, when the marker stands at the bar's foot and a press does nothing: that takes the press that starts the play, and it makes mashing the button miss, since a press as the marker sets out is a blow, and spends it. The bar runs from 0 to 1000. The seed draws each blow's mark, between 300 and 880, and its pace, 10 to 20 a tick, all before the first tick, so nothing the player does reaches the generator; the marker turns at each end of the bar. A blow within 40 of the mark scores 10, one within 120 scores 5, and one further off, or not struck in its time, scores nothing. The next blow opens as the one before lands, so a play is as long as the player makes it and never longer than 1200 ticks, twenty seconds, which is now the bound on every input log (`MAX_INPUT_LOG`), where smelting's 900 was. Good is half of the best score, 40 of 80, which is every blow near the mark, and perfect four fifths, 64, which is five blows on the mark and the rest near (`MINI_GAME_RULES`). A run of either game is a `MiniGameRun`, and one function, `replayRun`, plays a log through it.

**What a play reaches,** measured once on 2026-12-01 over 500 seeds and held by no test (`docs/standards/typescript.md`, rule 27): a player modelled as pressing when the marker first reaches the mark, off by a number of whole ticks drawn evenly, for each blow, between that many early and that many late. It is a model of a steady hand and not of a person, who is late more often than early; a second model, the same and always three ticks late, 50 ms, is the last two rows.

| Off by up to | Late by | Median score, of 80 | Perfect | Good | Standard |
| --- | --- | --- | --- | --- | --- |
| 33 ms | | 80 | 100% | | |
| 50 ms | | 70 | 93.6% | 6.4% | |
| 67 ms | | 65 | 65.4% | 34.6% | |
| 100 ms | | 55 | 22.4% | 77.6% | |
| 133 ms | | 50 | 6.6% | 85.0% | 8.4% |
| 167 ms | | 45 | 2.4% | 67.6% | 30.0% |
| 200 ms | | 35 | 0.2% | 47.0% | 52.8% |
| 250 ms | | 30 | 0.4% | 21.0% | 78.6% |
| 50 ms | 50 ms | 60 | 30.8% | 69.0% | 0.2% |
| 100 ms | 50 ms | 55 | 16.0% | 78.4% | 5.6% |

So a program is perfect on every seed, as the Decision expects; a good hand is perfect more often than not; an ordinary one is good; and a careless one is standard, which costs nothing but the chance. A play struck on every mark lasts 472 to 714 ticks, eight to twelve seconds. Mashing the button, a change every one to four ticks, scores nothing on every seed the engine's test tries. A replay of the longest log, 1200 entries, took 0.008 ms, the mean of 2000 in Node on the owner's laptop, measured once.

**The first numbers stand as the Decision wrote them,** and are the content's now: the blacksmith's for 80 pine logs and 10 copper ingots, with the forge at level 1; a blacksmith for 10 copper ingots and 20 pine logs; a sword for 5 copper ingots and 10 pine logs, by smithing 1; and the rows of chances, 0, 5 and 10 for smithing 1, which no unit type holds, and 5, 15 and 25 for smithing 2. The second row of smelting, which Issue-491 could not show with the content, is now the blacksmith's at the forge.

**The agent's choices, for the owner to judge.**

- **A blacksmith is recruited at heroes hall level 1 and needs no blacksmith's.** `docs/design/game.md` had it recruited "once the blacksmith's is built", and the table of first numbers gives it a cost and no such condition. The content follows the table: a recruit has no gate on a facility, the ingots in its cost already put the forge first, and a blacksmith is worth having before the blacksmith's is built, since it smelts by the better row. `docs/design/game.md` now says the same.
- **The recipe's panel says what a roll won makes,** in a row of its own, "On a roll won", beside the room the warehouse has for it; the result says what was made of each resource, and what the rolls won that there was no room for (`packages/client/src/app/camp/panels/crafting-words.ts`).
- **The game's page opens for a recipe whose game it does not play yet,** with no gauge and nothing handed to the stage, leading with "Craft without playing" and saying that the craft has no game to play yet (`PLAYED`, `craft-game.ts`). Issue-506 takes that away.
- **The blacksmith comes last among Millbrook's recruits.**

**Proven by** the engine's tests of the content, of the smithing core and of the blacksmith played over seeds on the jobs a villager is measured on, where it finishes as a villager does and brings home nothing; by the hub's tests of a craft whose rolls change the output, with none won, some and all, at the upgraded output's cap, refused for want of room, repeated, and raced by a fine sword that arrives between the read and the write; by the client's tests of the words and of the page that does not play; and by the stack test, which builds the blacksmith's, recruits a blacksmith and forges one sword without playing. **Not proven:** the smithing game played by a person, which is Issue-506's, with its feel.

## Considered and not chosen

- **A bonus as a percentage,** the owner's first example. It rounds to nothing on a damage of 6. Multiplying every stat by ten to make room would move every measured table of decisions 0031 to 0069 and every stored replay, for a bonus a whole number already states.
- **One item for each hero,** the agent's first recommendation, which made stacking impossible by giving each hero one slot. The owner chose the party's item and a cap that the job and the camp's buildings set, because how many items a run may take is meant to vary and to be worth building toward.
- **The browser reports its tier,** with no core in the engine and no replay. It saves a deterministic core for each mini game. It makes the best result one edited field in a request, where the replay makes it a program that plays the game, and it would be the one place the hub takes the browser's word for an outcome (decision 0001). Offered as the shortcut and not taken.
- **A seed the hub issues in a request before the play,** as an adventure's is. A second request and a record of a craft in flight, and it proves nothing more: the client holds the seed either way (`docs/architecture/adventure-loop.md`, "What verification proves").
- **Skill that buys a certainty,** a perfect play always giving the extra ingot. Then a modified client always has it, and the honest player is the one who goes without.
- **A craft that takes time.** Decision 0002: nothing gates on the clock.
- **A made thing as a kind of its own, beside resources.** A second model of holding, cap, ledger and cargo for a count that behaves as a resource does.
- **A craft whose output over the cap is lost,** as a drop's is. A click that destroys what the player just paid for, where the page could have said no.
- **The gauge drawn on the canvas, with the scene.** One picture, scaled together. It would take the two meters and their words away from a screen reader, or keep a hidden second copy for one, where the page's own elements placed by the scene's arithmetic are one copy that every player reads (Issue-499).
- **A second control for the stage,** a region of its own that takes the press. Two controls for one act, one of which a keyboard cannot reach; the press on the stage is Heat's own, so there is one (Issue-499).
- **Crafting first and the mini games later, as a second project.** A second project is one that can be put off, and until it came a forge would be a menu with a cost, where the owner raised crafting as a craft with a game of its kind.

## Facts checked

- `packages/engine/src/content.ts`, `UNIT_PROFILES`, read 2026-11-30: damage is 4 for the villager, the miner and the lumberjack, 6 for the fighter and the ranger, 7 for the knight. Strike and its kin carry the tag `melee-attack`, shoot `ranged-attack`, chop and mine `gather`.
- `packages/engine/src/battle/engine.ts`, read 2026-11-30: a damage or gather effect subtracts `state.stats.damage` whole. Nothing multiplies or modifies a stat.
- `packages/hub/src/start.ts`, `snapshotHero`, read 2026-11-30: a hero's stats in the snapshot are its unit type's, copied.
- Read by a search of the code in this session, 2026-11-30, and not each opened again: no transaction of `packages/hub/src/db/repository.ts` both debits and credits a holding, and its `debited` and `cappedCredits` are private to it; an unlock is earned only on arrival, from the job's `grants` (`packages/engine/src/adventure/engine.ts`); the hub's own draws are `packages/hub/src/random.ts`, used by the recruit; a sandbox grant is written once under `GRANT#<requestId>` (decision 0067), the shape the craft's record takes; `scripts/e2e.mjs` submits every adventure with an empty log; `MAX_PARTY` is 4 and no job says a party's size.
- Not checked: what +1 damage does to how many blows each enemy takes, which Issue-493 measures over seeds; what a replay of a mini game costs inside a request; how a browser on another version of the engine is turned away from a craft, which Issue-491 checks against decision 0030; the PixelLab balance for the art.

## Where it is described

- `docs/design/game.md`: "Heroes", the items and what they replaced; "Resources", what is made and where; "Crafting"; "The page", the stage while a facility's panel with a working scene is open.
- `docs/design/battle.md`: the weapon a unit is drawn with; the pointers on the unit types, a unit's stats, the traits and the retreat's chance.
- `docs/architecture/camps.md`: the keys; the craft's record and its transaction, built by Issue-490; the play, the tier and the rolls, built by Issue-491; the second game and the upgraded output, built by Issue-492; the client's lines of the craft, with the stage, built by Issue-499; the items debited at the start.
- `docs/architecture/adventure-loop.md`: "The loop", the snapshot and the discard; "What verification proves", the mini game.
- `docs/architecture/overview.md`: the build order; the player table's row; the working assumption on private causes.
- `docs/process/assets.md`, rule 32: a weapon's still picture.
- `docs/standards/graphql.md`, rule 7: a repeat's log is not compared. `docs/standards/angular.md`, rules 8 and 22, the panels loaded on first use, and rule 23, motion that is the play.
