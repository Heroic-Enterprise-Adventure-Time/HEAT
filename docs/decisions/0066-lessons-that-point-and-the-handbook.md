# 0066: Lessons that point, accomplished by doing, and the Handbook that lists them

- **Status:** Decided; the catalog, the record, the Handbook and the header's question mark built by Issue-451; amended 2026-11-28 by Issue-451 (the fourth lesson is "Recruit a specialist", where the table of "The first lessons" says "Pay for a hero"; where the lessons are built; the door on a phone; and the two facts "Facts checked" left to it); the pointer and the camp's lessons built by Issue-452; amended 2026-11-29 by Issue-452 (four rows of the table as built; the party step, which is round the party's heroes and on no one tile, on the page of the lesson's job and of no other; when the mark waits, stays and is brought into view; the mark's look; and what the walk of the first progression found, the second villager among it); the battle's lessons built by Issue-453; amended 2026-11-29 by Issue-453 (Retreat comes before the battle's other two; what "badly hurt" is; each page says where its lessons prompt; the target of Force an action); amended 2026-11-29 by Issue-458 (the owner's calls on what Issue-452 and Issue-453 left open: the silences stay, the mark stays dashed, "Tips off", the words of "Retire a hero", a full hall and an empty one said by the page every time, and "badly hurt" kept, with the retreat's odds left to Issue-460); amended 2026-11-29 by Issue-460 (the retreat's odds are not tuned against a fight that kills first, and what the Retreat lesson does when the party falls); amended 2026-11-29 by 0069, built by Issue-474 (the Retreat lesson is relevant in a beat between two fights as well as in a fight, the party pressing on and in trouble, with the same words).
- **Date:** 2026-11-28
- **Settles:** Issue-450: how a new player is led into the game, and how a feature is introduced to a player who is already playing. The owner asked for a tutorial that can be turned on and off, that tracks which lessons have and have not been accomplished, whose progress can be reset one lesson at a time, and that takes a new lesson in the middle of the existing progression. The owner's calls of 2026-11-28, in a design session.
- **Amends:** 0061, "the header bar keeps its four items": the Handbook's question mark is a fifth, from Issue-451 on.

## Decision

**A catalog of lessons, each placed by its own condition and not by a position in a sequence.** A lesson has six fields:

| Field | What it is |
| --- | --- |
| Title | Its name in the Handbook's list |
| Line | The one sentence the page shows, which may take a name from what made the lesson relevant, such as the facility's |
| Relevant when | A test over the player's data and the page; the lesson prompts only while it is true |
| Points at | A trail of page elements; the mark is on the furthest one on the page |
| Done when | An event the page sees, when the action succeeds |
| Already true | A test over the player's data that credits the lesson with no event; some lessons have none |

A lesson added later is one more entry with its own "relevant when", which is true for whoever has reached that point, a new player or one who has played for months. No other entry changes, and no player's record is migrated.

**A lesson is accomplished by doing, not by being shown.** Its event counts whether or not the lesson was prompting, so a player who finds a control alone is never taught it. "Already true" credits a player who did the thing before the lessons existed, or in another browser. Where it can, a lesson teaches an action that can be done again, "build a facility" and not "build the mine", so that a lesson that was reset can be accomplished again.

**A lesson's state is one of three: done, put away, or not yet.** It is done when its event was seen, or when it is already true and was not reset. Every prompt can be put away by hand, and "put away" is a state of its own, so the list never says the player did what they dismissed. A reset clears both for that one lesson and stops "already true" from crediting it, so it waits for its event.

**A lesson points and never blocks.** The pointer is two things: a mark on the target itself, a ring on a menu entry, a button or a tile, which does not rest on motion alone; and one short line at the top of the content area's panel, with "Put away" and "Turn off tips". Nothing is locked while a lesson prompts. The pointer is not a bubble that floats over the regions, which decision 0065 keeps for the dialog. A target is an element of the page, never a spot in the scene: every facility in the scene is in the menu too.

**A lesson points along a trail.** From another panel the mark is on the menu's entry; on the right panel it is on the button.

**One prompt shows at a time:** the first lesson in the catalog's order that is relevant, not done and not put away, and none while the switch is off. The order is a priority among the lessons that are relevant, not a sequence. The first progression (decision 0031) is carried by "relevant when" reading the camp's stock: "You can build the Mine now" is what leads a new player from one step to the next.

**One switch turns the prompts off and on** and leaves the record as it is. It is in the Handbook, and on every prompt's line.

**The record is the browser's, under a key that names the player's id.** It holds the switch, and for each lesson whether its event was seen, whether it was put away and whether it was reset. A lesson's id is every player's, so a key with no player in it would give two players who share a browser one record. What this gives up: the record does not follow the player to another browser or device, and it goes when the browser's data is cleared. There, "already true" still credits what the player's data shows, and the lessons that have no such test prompt once more, each until the player next does the thing. The owner accepted that, to start; the record can move to the hub later without changing what the page does.

**The Handbook is a page of its own at `/handbook`,** outside any camp as `/adventure` is, with the lessons as its first section, `/handbook/lessons`: the switch, and every lesson with its state and a reset. It is shaped to take more sections, recipes, a bestiary, an encyclopedia, each a design of its own and none designed here. The routes and the comment that lists the page's addresses are `packages/client/src/app/app.routes.ts`, which `/handbook` joins.

**Below the header bar the Handbook's page is one framed region,** at a width that reads well, on a wide window and a phone alike, with a link back to the camp. It has no scene, no facility menu and no bottom nav: it is a place to read, and nothing on it is done in a camp.

**Its door is a fifth item in the header bar,** a small yellow question mark, so that it opens from a battle's page too. `docs/design/game.md`, "The page", gave the bar four items and "nothing more". The four are drawn by `packages/client/src/app/header/header.html`, laid out in one line by `header.css`, whose rules for a phone were written for four, and tested by `header.spec.ts`; Issue-451 changes all three.

**A warning is not a lesson.** Something to know with nothing to do, such as what a job is likely to do to a lone villager, belongs in the job's description, and there will be few: failing, working out what went wrong and changing the party is part of the game.

**The catalog is a plain module in the client,** because its targets are the page's elements and the hub has no part while the record is the browser's. The record is a service with signals, as `docs/standards/angular.md` reads today.

### The first lessons

In the catalog's order. Decided: the nine lessons and their order. **Working assumption,** the whole table: each lesson's line, its condition, its targets and its two tests are a first draft, which the issues that build the lessons, and looking, change.

| Title | Line | Relevant when | Points at | Done when | Already true |
| --- | --- | --- | --- | --- | --- |
| Recruit a hero | "Recruit your first hero. A villager joins for nothing." | The camp recruits the villager, and has no living hero and a free slot | Heroes hall in the menu, then the villager's Recruit | A recruit succeeds | The player has ever had a hero |
| Send a party | "Send a hero on a job." | A living hero at the camp, no open adventure | Job board, the board's first job, a hero tile, Depart | An adventure starts | A hero has XP, a camp holds a resource, an adventure is open, or an unlock is held |
| Watch a battle | "The battle plays itself. Pause it or speed it up." | On the adventure's page, the run not over | The playback group | Pause or a speed is pressed | None |
| Pay for a hero | "You can pay for another hero now." | A living hero at the camp, room in the hall, and a stock that meets the cost of a recruit the hall offers | Heroes hall, then that Recruit | A paid recruit succeeds | The player has had two heroes or more |
| Build | "You can build the Mine now." | The camp can build a facility or a level now: the stock meets its cost, and nothing it needs first is missing | That facility in the menu, then Build | A build succeeds | Any facility above the level it starts at |
| A facility's jobs | "The Mine posts jobs of its own." | The camp has built a facility that posts jobs, and has a living hero and no open adventure | That facility, its first job, Depart | A facility's job starts | None |
| Force an action | "Pick a hero's next action." | In a fight, a hero alive | A hero's ability buttons | An action is forced | None |
| Retreat | "The party is in trouble. A retreat keeps what dropped." | In a fight, a hero down or badly hurt | Retreat | Retreat is ordered | None |
| Retire a hero | "Nobody is left. Retire a hero to make room." | The camp recruits the villager, has no living hero, and its hall is full | Heroes hall, a dead hero's tile, Retire | A retire succeeds | The player has a retired hero |

The lessons are fewer than the first progression's steps, because three of its six steps are a recruit. Retreat is relevant only when the party is in trouble, because ordering one costs the job's pay and cannot be done for practice. "Send a party"'s test is one-sided: where it is true the player has certainly started a job, and a player it misses is prompted until their next one.

Three conditions are narrower than they first read, each for a case the review of PR-454 found. "Pay for a hero" needs a living hero at the camp, because with none the next villager is free ("The heroes hall" in `docs/design/game.md`), and a free recruit would never clear a prompt that says "pay". "Recruit a hero" and "Retire a hero" apply only at a camp that recruits the villager, because Highcrag recruits none (decision 0059) and its hall has no Recruit to point at. "A facility's jobs" has no test of whether one of its jobs was ever started, which the player's data does not hold: it is relevant while the facility stands, and it stops prompting when the lesson is done, as every lesson does.

**The build is three issues, in this order:** the catalog, the record, the Handbook and its door, with the six camp lessons listed and nothing prompting (Issue-451); the pointer, and the camp's lessons prompting (Issue-452); the battle's three lessons (Issue-453), which are also the first added to a catalog that players already have a record against.

## Amendment: the fourth lesson, where the lessons are built, and the door on a phone (Issue-451, 2026-11-28)

**The fourth lesson is "Recruit a specialist", in place of "Pay for a hero".** Its row of the table in "The first lessons" is now:

| Title | Line | Relevant when | Points at | Done when | Already true |
| --- | --- | --- | --- | --- | --- |
| Recruit a specialist | "You can recruit a Fighter now." | Room in the hall, and a stock that meets the cost of a specialist the hall offers | Heroes hall, then that Recruit | A specialist's recruit succeeds | The player has ever had a specialist |

A specialist is a hero of a unit type that no camp ever recruits for nothing: every type but the villager, today. "Pay for a hero" was done when a paid recruit succeeds and already true for a player who has had two heroes or more. That test credits a player who never paid: the villager that replaces a dead one is free ("The heroes hall" in `docs/design/game.md`), and nothing in the player's data tells a villager that was paid for from one that was not. The owner changed the lesson on 2026-11-28, so that its event and its test ask the same thing, which a hero's unit type answers exactly. The condition the Decision gives "Pay for a hero", a living hero at the camp, went with it; the other two conditions under the table stand. What it gives up: the second villager of the first progression (decision 0031), the one paid recruit that is not a specialist, is no lesson's, so nothing prompts it; whether it needs a prompt is Issue-452's to settle by looking.

**Where the lessons are built.** Under `packages/client/src/app/lessons/`: `catalog.ts`, the lessons and the state of one; `lesson-record.ts`, what the browser keeps, checked as it is read; and `lessons.ts`, the service. The component that ran an action tells the service what succeeded, a recruit, a start, a build or a retire, and the catalog says which lessons that accomplishes; `Game` does not, because the service reads `Game` for the player. The service reads the browser's record again before each change it writes, so that a second tab's marks are not written over, and again when the browser says another tab wrote it, the `storage` event, so that a second tab's list is true without a reload.

**The door on the bar.** The mark is on the bar's right, before the player's address and sign-out, in a box of a rem and a half that does not shrink. On a phone the bar's items stand closer, a quarter of a rem apart, because the bar has no room for a fifth item at 375 pixels with an adventure open at its own gap. Measured on 2026-11-28 on the issue's stack, in Edge at the default font size: the five items with the gaps and the padding of `header.css` are 395 pixels wide, and the page scrolls sideways; with the phone's gap and padding they are 351; and with the title gone at the bar's own gap, 350. The tighter gap is built, and the owner chooses from the capture:

![The header bar 375 pixels wide with an adventure open, three ways, on the sandbox stack heat-sb451 at commit 930ebaa, 2026-11-28: at the bar's own gap, where sign-out is cut off; with the phone's tighter gap, as built; and with the title gone at the bar's own gap](../images/header-phone-layouts.png)

The question mark was drawn four ways on the same page, on a phone and on a wide bar: a plain gold mark, which is built, in a round outline, on a gold disc and in a square outline. The owner asked for gold and was not sure of an outline, and chooses from the capture:

![The Handbook's question mark in the header bar, four ways, on the sandbox stack heat-sb451 at commit 930ebaa, 2026-11-28: a plain gold mark, as built; in a round gold outline; on a gold disc; in a square gold outline](../images/header-question-mark-looks.png)

**The two facts "Facts checked" left to this issue.** `me.heroes` lists every hero the player ever had, the retired and the dead with the living, which "Recruit a hero", "Recruit a specialist" and "Retire a hero" read: checked in `packages/hub/src/db/repository.ts`, where `heroes` queries the player's hero items with no test of their status, and `retire` sets the item's status and deletes only the hero's sighting. The header's room at 375 pixels is measured above.

## Amendment: the pointer as built, the party's heroes, and what the walk found (Issue-452, 2026-11-29)

**Where the pointer is built.** Under `packages/client/src/app/lessons/`: `target-key.ts` names what a trail can point at; each camp lesson's `prompt` in `catalog.ts` gives its line and its trail from the player's data and the camp, or nothing while the lesson is not relevant; `lesson-pointer.ts` puts the mark on the furthest target of the prompting lesson's trail that is on the page and open to the player; `lesson-target.ts` is the directive by which a control says it is a target; and `lesson-line.ts` is the line. The pointer is a service the camp's page provides and no root service, so the line and the mark are on the same pages, and a hero's tile in a battle is never marked. The mark is the class `lesson-mark` of `primitives.css`, and the gallery shows it on each kind of control.

**Four rows of the table in "The first lessons" read differently as built.** A line takes a name as the page's other sentences spell it, "the mine" and "a lumberjack"; a level above a facility's first is an upgrade; and a trail to Depart goes by the party:

| Title | Line | Relevant when | Points at | Done when | Already true |
| --- | --- | --- | --- | --- | --- |
| Send a party | "Send a hero on a job." | A living hero at the camp, no open adventure, and a job on the board that can be started | Job board, the board's first job that can be started, the party's heroes, Depart | An adventure starts | A hero has XP, a camp holds a resource, an adventure is open, or an unlock is held |
| Recruit a specialist | "You can recruit a lumberjack now." | The camp can recruit a specialist now, by the engine's rule: room in the hall, and a stock that meets its cost; the first in the hall's order | Heroes hall, then that Recruit | A specialist's recruit succeeds | The player has ever had a specialist |
| Build | "You can build the mine now.", or "You can upgrade the heroes hall now." | The camp can build a facility or a level now, by the engine's rule; the first in the menu's order | That facility in the menu, then Build or Upgrade | A build succeeds | Any facility above the level it starts at |
| A facility's jobs | "The mine posts jobs of its own." | The camp has built a facility that posts a job that can be started, and has a living hero and no open adventure; the first in the menu's order | That facility, its first job that can be started, the party's heroes, Depart | A facility's job starts | None |

"Recruit a hero" is relevant only while one of the hall's recruits is free and the hall has a slot for it, and its line names that unit type; "Retire a hero" needs one of the dead at the camp to point at. Neither changes what its row says.

**The party step is round the party's heroes, and on no one of them.** The first build put the mark on the first hero's tile, since any hero makes a party. On the stack that tile was the lumberjack's for the mine's first job, two ore veins and a wolf, and the run ended "Victory! Nothing came home." The page does not say which hero suits a job (decision 0058), so a mark on one tile says what the page must not, and says it wrong. The mark is round the list until a hero is picked, and then on Depart. Not chosen: picking the tile by the hero's traits, which is the same thing said correctly.

**The party and Depart are marked on the page of the job the lesson names, and of no other.** As first built their targets were named by the poster alone, so a player who opened another job of the board had its party ringed and then its Depart: with "Send a hero on a job." pointing at "Pick up sticks", the page of "Wolves on the mill road" beckoned a new player to send a villager alone to the wolves, which it does not come back from. The lesson names the first job its poster lists that can be started, and the mark must not say more than the lesson does. The targets are named by the poster and the job; on the page of another job the mark is back on the poster's entry in the menu, which leads to the list, where the lesson's job is marked. Any job still accomplishes the lesson, since it is done by doing (the review of PR-457).

**The mark waits on the step the player can take, stays while the hub answers, and is brought into view.** A target that is on the page and cannot be pressed is not counted, so the mark is on the party while Depart is disabled. A request being out does not count as that: Recruit, Build and Depart keep the mark for the moment they are disabled by their own press, because otherwise it jumped back to the menu's entry and returned. When the mark arrives on a control the panel scrolls just far enough to show it, with no glide, clear of the phone's bottom nav: on the stack Depart, and on a short window the party, were marked below the panel's fold, and the line pointed at nothing the player could see. Checked at commit de6b927 at 1280 by 800, 1280 by 560, 375 by 812 and 375 by 600: every marked control of "Send a party" was in sight.

**The mark's look.** Built: a dashed ring three pixels thick in the panel's dark gold, standing off the control by its frame's outline; on the bar it is the bright gold and turned inward, because a menu entry fills its row. Where motion is allowed it beckons, the ring's distance from the control breathing every 1.2 seconds; with less motion asked for it stands still; and a framed button that has the keyboard's focus shows its focus ring in the mark's place. It is dashed because a solid line round a control already means two things here: the keyboard's focus, whose ring is the same dark gold, and a hero who is picked. What that costs: a cost the stock cannot meet is drawn with a dashed border too, in rust and thinner, and so is an empty slot of a party, so a dashed line is not the mark's alone. The owner chooses from the capture, which was taken with the page's own stylesheet changed in place for B, C and D:

![A lesson's mark in four looks, a dashed ring as built, a solid ring, a dotted ring, and a bright gold ring with an ink edge, on a framed button, a hero tile, the party's heroes, a menu entry and a menu entry on a phone, on the sandbox stack heat-sb452 at commit de6b927, 2026-11-29](../images/lesson-mark-looks.png)

![A lesson's line and its mark at a camp whose mine is built, on the sandbox stack heat-sb452 at commit de6b927, 2026-11-29, in a window 1280 by 800: the line "The mine posts jobs of its own." at the top of the heroes hall's panel with the mark on the menu's Mine entry, and the page of the job "Ore from the hill" with the mark round the party's two heroes](../images/lesson-line-and-mark.png)

Two things about the line are left to the owner's eye. At 1280 pixels wide its two buttons stand one under the other, which makes the strip 171 pixels tall; at 1366 and wider, and on a phone, they share a row and it is 94. And the line is at the top of the panel and scrolls with it, so where the mark is far down a job's page, as in the second picture, the line is out of sight while the mark is in it.

**What the walk of the first progression found.** Walked on 2026-11-28 and 2026-11-29 on the issue's stack as two test players from empty camps, following the mark and nothing else:

| The stock | What prompted | What the player did |
| --- | --- | --- |
| Nothing | "Recruit your first hero. A villager joins for nothing." | Recruit a villager |
| Nothing | "Send a hero on a job." | Job board, "Pick up sticks", a hero, Depart: 30 to 32 timber |
| 30 to 32 timber | Nothing | One more job with no prompt: 62 timber after "Pick up sticks" again, 98 and 3 cloth after "Timber from the near woods" |
| 62, or 98 | "You can recruit a lumberjack now." | Recruit a lumberjack |
| 22, or 58 | Nothing | One more job with no prompt |
| 100 timber, 6 cloth | "You can build the mine now." | Mine, Build |
| 40 timber, 3 cloth | "The mine posts jobs of its own." | Mine, "Ore from the hill", a hero, Depart |

Each prompt went when its action succeeded, and the next relevant one took its place with no reload. The pointer was silent twice, after the first job and after the lumberjack, each time until one more job had been run, which no lesson asked for: where no lesson is relevant the page says nothing, and the way on is another job, as it is in "Considered and not chosen", "No system, the content teaching by itself". The second silence ends only with a job that pays cloth, since the mine costs 3 of it: on the board that is "Timber from the near woods" or "Wolves on the mill road", and a player who only repeats "Pick up sticks" is never told to build.

**The second villager has no prompt, and the agent's lean is that it needs none.** It is where the pointer is silent for the first time: after the first job the stock is 30 to 36 timber by the tree's drop, 30 and 32 on the stack, a second villager costs 20 and the lumberjack 40, and nothing prompts. The silence lasted one job, which the player has just been shown how to start, and the lumberjack's prompt followed it. A prompt for the villager would spend 20 of that timber and put the lumberjack's two jobs away and not one; a lone villager finished both of the board's timber jobs; and nothing in the player's data tells a paid villager from a free one, which is why "Pay for a hero" became "Recruit a specialist". What the silence costs is a moment with no pointer, at a hall whose Recruit a villager is lit and whose lumberjack shows a cost not yet met. The owner decides.

**"A facility's jobs" prompts an established camp once in a new browser.** A player whose mine was built and had been worked, arriving in a new browser with an empty record, was shown "The mine posts jobs of its own." and nothing else, and it went with the next mine job. That is what the Decision says of a lesson with no "already true"; it is recorded here because it is the one camp lesson an established player meets.

## Amendment: the battle's lessons as built (Issue-453, 2026-11-29)

**Retreat comes before the battle's other two.** The catalog's order is now Recruit a hero, Send a party, Retreat, Watch a battle, Recruit a specialist, Build, A facility's jobs, Force an action, Retire a hero. In the table's order, Watch a battle and Force an action came before Retreat. One prompt shows at a time, so a party that got into trouble before the player had pressed a speed was told "Pause it or speed it up." while its heroes went down. Retreat is relevant only when the party is in trouble, so it gives way to no other lesson then and costs nothing at any other time. The owner chose that on 2026-11-29, and the Handbook lists Retreat before Watch a battle. What it costs: the Handbook's list no longer follows the order in which a new player meets the lessons.

**The three rows of the table as built:**

| Title | Line | Relevant when | Points at | Done when | Already true |
| --- | --- | --- | --- | --- | --- |
| Retreat | "The party is in trouble. A retreat keeps what dropped." | A fight under way, the party pressing on, and a hero down or at a third of its health or less | Retreat | Retreat is ordered | None |
| Watch a battle | "The battle plays itself. Pause it or speed it up." | On the adventure's page, the run not over | The playback group | Pause, Resume or a speed is pressed, on the adventure's page or on a replay's | None |
| Force an action | "Pick a hero's next action." | A fight under way, a hero standing | The first standing hero's ability buttons | An action is forced | None |

**"Badly hurt" is a third of a hero's health or less,** `BADLY_HURT_SHARE` in `packages/client/src/app/lessons/catalog.ts`. At a half the prompt would come in fights a party wins, and a retreat costs the job's pay. A fight is a `fight` stage whose clock is running. A gather has a clock too, and is not a fight: a retreat from the trees costs the pay as one from the wolves does, and the issue gave both lessons to a fight. Retreat is not relevant while the party is already retreating, because then there is nothing to press.

**Force an action marks one hero's group.** The mark is on the ability buttons of the first hero standing, in the party's order. It is not round every hero's group, because each would be brought into view in turn and the last would win, out of sight of the first. One hero's buttons are no choice of hero for a job, so marking them says nothing that decision 0058 keeps from the page, and any hero's forced action does the lesson.

**Each page says where its lessons prompt.** The camp's lessons read the camp on screen, and `Game` keeps the last camp shown while the adventure's page is open, so with a line on that page as well, the camp's lessons would have prompted there too. A page that shows the line now provides the place its lessons prompt at, `LESSON_PLACE` in `lesson-pointer.ts`: the camp provides its camp, and the adventure's page provides the battle `Play` is playing. The page's pointer works out the prompt there (`Lessons.promptAt`). A camp's lesson is relevant only where there is a camp, and a battle's only where there is a battle. This replaces the amendment of Issue-452, "Where the pointer is built", where the pointer was the camp's alone: the adventure's page provides one too, and a hero's ability buttons are marked there. A replay's page provides none, so its playback group is never marked and it prompts nothing.

**The events come from `Play`,** as the run takes them: a pause, a resume or a speed; a forced action, when the run queues it; and an order to retreat. A forced action is reported when queued, not when the hero's turn uses it, though the run drops one that is not usable then: the lesson teaches the control, and pressing it is the doing (the review of PR-459). A camp's action is reported when the hub answers. A battle's control is reported at once, because the run is the page's own and nothing of it reaches the hub until the end. A replay's pause and speeds are reported too, since they are the same control and a lesson is done by doing.

**No record changed.** The record keeps a lesson's marks under its id as text, so a player who already had a record against the six camp lessons meets the three new ones as not yet, and their marks for the other six stay as they were. `lessons.spec.ts` checks this.

**What the walk of the battle found.** Walked on 2026-11-29 on the issue's stack as a test player from an empty camp, following the mark:

| The battle | What prompted, and what it marked | What the player did |
| --- | --- | --- |
| "Pick up sticks", the first, as it set out | "The battle plays itself. Pause it or speed it up.", the playback group | 2×: the line went, and nothing prompted for the rest of the gather |
| "Wolves on the mill road", the fight begun, the villager at 30 of 30 | "Pick a hero's next action.", the villager's ability buttons | Strike: the line went |
| The same fight, the villager at 9 of 30 | "The party is in trouble. A retreat keeps what dropped.", Retreat | Retreat: the line went |
| "Pick up sticks" with the tips off | Nothing | Tips on in the Handbook: the line came back on the same battle's page |
| A replay of "Pick up sticks", Watch a battle reset | Nothing, and no mark | Nothing |

The Handbook listed all three as done after the fight. Reset made Watch a battle not yet. Its button is disabled for a lesson already not yet. The battle's lessons have no "already true", so a new browser starts them again, as "A facility's jobs" above.

**The retreat came too late for a lone villager.** The villager was at 9 of 30 when the line came, and Retreat was ordered at once. The attempts failed until the wolves took the rest, and nothing came home. That is the retreat's working assumption in `docs/design/battle.md`: an attempt every 2 s, 30% at first. Two numbers bear on it: the third of `BADLY_HURT_SHARE`, and the odds of the attempts. Both are working numbers that play will tune, and neither changed here.

## Amendment: the questions PR-457 and PR-459 left open (Issue-458, 2026-11-29)

The owner's calls of 2026-11-29, one for each question that the amendments of Issue-452 and Issue-453 left to the owner.

**The silences stay.** Neither the second villager nor a player who only repeats "Pick up sticks" is prompted. A prompt for the villager would spend 20 of the 30 to 36 timber the first job brings and put the lumberjack two jobs away and not one. A player who only repeats "Pick up sticks" is not stuck: the mine's entry is in the menu, and its Build shows a cost in cloth that the stock does not meet, which the board's other jobs pay. That is "No system, the content teaching by itself" below, which stays.

**The mark is the dashed ring, as built,** the first of the four looks in the capture of the amendment of Issue-452, for the reason given there: a solid ring in that gold is already the keyboard's focus and a picked hero.

**The line's second button says "Tips off",** where it said "Turn off tips", so that the two buttons share a row in a window 1280 pixels wide, where they stood one under the other and made the strip 171 pixels tall. Measured on 2026-11-29 on the issue's stack at commit bafccde, in Edge at the default font size, with "Recruit your first hero. A villager joins for nothing." on two lines: the two buttons share a row at 1280 by 800, 1366 by 768 and 375 by 812, and the strip is 118 pixels tall at all three; at 1280 the row has 14 pixels to spare, so a larger font size puts "Tips off" under "Put away" again, which is the page following the font. The line is not held at the top of the panel while the panel scrolls: the mark is brought into view, the line is the same sentence the player read on the panel before, and a strip that stood still would take its height off every scroll of a short window or a phone, and the scroll that brings the mark into view would have to allow for it.

**The lines stand but one.** "Retire a hero" says "Nobody is alive and the hall is full. Retire a hero to free a slot.", where it said "Nobody is left. Retire a hero to make room.", which did not say what the room is.

**A full hall says to retire every time, and the lesson still teaches once.** "Retire a hero" is the one lesson a player can need twice: a second wipe with a full hall was prompted nothing once the lesson was done. A lesson is done once, by the Decision, so the page says it in its place, at the control that is refused: a recruit refused because the hall is full says "The hall is full. Retire a hero to free a slot.", where it said "The hall is full.", both as the engine's reason under the button and as the hub's refusal. It is true of a hall full of the dead and of one full of the living.

**A hall with nobody alive and a slot free says the villager joins for nothing.** "Recruit a hero" is done by then, and the one cue was the villager's "Free": a tester who lost a whole roster at 2 of 4 and 3 of 4 was prompted nothing. The hall's "No living heroes." says "No living heroes. A villager joins for nothing." while the villager is free and the hall has a slot for it, as Highcrag's hall says how its heroes come (decision 0059). The job's page already said "No hero here is alive." with a link to recruit at the hall.

**`Job.id` stays a string.** The engine runs any job, and the engine's tests and the hub's write jobs with ids of their own, which `JobId` would make casts; `JOBS` is already keyed by `JobId`. `docs/standards/typescript-detail.md`, "Rule 30", gives the reason.

**The hub request of commit aa8985e was a refused recruit.** Read in `packages/hub/src/recruit.ts`: a `GetItem` for a repeat of the request, the camp's one `Query`, Millbrook needing no unlock and so no read of the unlocks, a refusal by the engine's rule, and a second `GetItem` for the hero before the refusal is answered, with no write. Which refusal is not recorded; a full hall, from the session's walks, fits.

**"Badly hurt" stays a third, and the retreat's odds are Issue-460.** No share would have saved the lone villager. Two wolves take 7.2 health a second, so a villager lasts 4.2 s from full and 2.1 s from a half, and the retreat's attempts come at 2, 4, 6, 8 and 10 s, at 30%, 50%, 70%, 90% and certain: prompted at a half it has one attempt at 30%, and ordered at full health 65%. At a half the prompt would also come in fights a party wins. What the walk found is that a fight can kill faster than a retreat's worst case, which `docs/design/battle.md`'s "bad luck alone cannot trap a party" does not allow for. That is the engine's content and battle.md, and a design conversation of its own.

## Amendment: the retreat's odds, and the Retreat lesson when the party falls (Issue-460, 2026-11-29)

**The odds stay, on purpose.** The owner's call of 2026-11-29: the player is not protected against a retreat that cannot come in time. A fight can kill a party faster than the retreat's worst case, as the lone villager against two wolves showed, and the odds are not tuned against that: an attempt every 2 s, 30% at first and 20 points more after each failure, as `docs/design/battle.md`, "Retreat", has had them. A retreat ordered late, or a party sent into a fight beyond it, can come home with nothing. No engine content changed, so no stored replay is touched.

**The lesson is not done by a death, and is not said once nothing can be ordered.** The owner asked for both, and the page did both already, by reading the code and the engine on `main` at 0bc7ad4:

| The case | What the page shows |
| --- | --- |
| Every hero down | The engine ends the battle, the stage and the adventure in the step whose blow takes the last hero down, so the page applies the run's end in the same frame, and the line and its mark go as the last hero falls. Only an order to retreat does the lesson (`Play.order`, which takes none once the run is over, and Retreat is disabled then), so the lesson stays not yet. |
| A hero down, between fights | Nothing: on the road and on arriving no fight's clock runs, and a gather is not a fight. |
| A hero down, at the next fight | The line again, as the fight begins, the others at full health or not: a party a hero short is in trouble, and a retreat can be ordered there. Kept. |
| The run ended by a retreat or a time limit | The line goes with the run's end, and a time limit does not do the lesson. |
| A replay | Nothing: its page provides no place to prompt, and has no orders. |

Walked on 2026-11-29 on the issue's stack, in Edge driven by Playwright, as a test player in a new browser: a lone villager sent against the wolves at the default speed, and Retreat never pressed. "The party is in trouble. A retreat keeps what dropped." came at 9 of 30 with Retreat marked, and stayed at 6 and at 3. In the first reading at 0 of 30, taken every 50 ms, the line was empty, the mark gone and Retreat disabled; "Defeat!" followed about a second later, and the Handbook listed Retreat as not yet. A hero down at the start of the next fight was not walked; `catalog.spec.ts` holds it, a hero down beside one standing.

`catalog.spec.ts` now checks that Retreat is not relevant once the run has an outcome, as it already checked the battle's other two, the whole party down included, and `adventure.spec.ts` that a lone villager the wolves take, with no order given, tells the lessons of no retreat and leaves Retreat disabled, on a run whose log the engine replays to a defeat.

## Considered and not chosen

- **A scripted first-run sequence,** a fixed chain of steps with the rest of the page locked, whose progress is the step reached. A lesson cannot be put into the middle of a chain without deciding what every player past that point has seen, and "off" means skipping all of it.
- **Hints that are accomplished by being shown.** The record would say what the page said, not what the player can do, and a reset would only show the words again.
- **A reference alone, or "new" badges alone.** A book of entries that unlock as features are reached does not get a new player moving, and a badge on what has not been opened teaches nothing. The Handbook is the first of these beside the lessons, not in place of them.
- **No system, the content teaching by itself.** It does already: the first job cannot be failed, each step is paid by one run of the job before it (decision 0031), and a disabled button says why. That stays. It does not say what to do next, and it does not say that a battle can be paused or a hero told what to do.
- **A lesson for each step of the first progression.** Three steps are the same action, and a lesson named for one facility could not be done again after a reset.
- **Blocking the page while a lesson prompts,** with a spotlight on the one control. The owner's call: point only. A battle plays itself, and a page that stops the player from doing anything else is the heaviest part of a scripted tutorial.
- **A bubble beside the target, floating over the regions.** The regions never overlap, and the one thing that stands over them is a dialog, which waits to be put away (decision 0065); a prompt does not wait.
- **A pointer into the scene.** It would need the scene's coordinates at every scale, for a facility the menu already lists.
- **The record in the hub,** an item for each lesson in the player's collection as an unlock has (decision 0059). It would follow the player to every device. It needs a key, a write and a field in the schema for something the page can mostly work out from the player's data. The owner's call: the browser to start, and move it if that proves wrong.
- **A key with no player in it,** as a job's last party has (decision 0064). That key is safe because a hero's id is the player's own; a lesson's id is not.
- **The Handbook's door as a last entry in the facility menu,** with the Handbook a panel under the camp. It was the agent's lean: the bar was cut to one line on a phone by Issue-444, and a panel would leave the scene in place. The owner chose to try the bar, kept small, because a yellow question mark is familiar. A door in the bar also opens from a battle's page, which has no menu, and the menu stays the scene's list of facilities.
- **Warnings as lessons.** A lone villager sent to the wolves dies in every run of decision 0031's table, and a lesson could say so. There is nothing for the player to do that would accomplish it, and the owner wants that loss to be found: failure is part of the loop.
- **Practising a retreat.** "Done when Retreat is ordered" would ask a player to give up a job's pay to clear a prompt. So the lesson is relevant only when a retreat is the right order.
- **The catalog in the engine's content,** beside the unlocks. The engine and the hub would carry a list neither reads. The ids move there only if the record moves to the hub.
- **NgRx SignalStore for the record.** Issue-204 would move the client's own state there and is not decided. The record is written as the standard reads today, and Issue-204 is told to convert it with the rest.

## Facts checked

- What the page reads of the player, from `packages/client/src/app/graphql/me.graphql`, `camp-fields.graphql` and `hero-fields.graphql` on 2026-11-28: each camp's facilities with their levels, its holdings and its counts of active and living heroes; each hero's level, XP, status and when it was recruited and retired; the open adventure; the unlocks. It holds no count of adventures and nothing that says which facility posted a job. So "Send a party" is credited from XP, a holding, an open adventure or an unlock, and "A facility's jobs" has no "already true".
- The client keeps two things in the browser's local storage already: a job's last party (`camp/panels/last-party.ts`, decision 0064) and an open adventure's saved run (`adventure/run.ts`).
- Not checked: whether `me.heroes` lists retired heroes, which "Recruit a hero" and "Retire a hero" read. The fragment asks for `retiredAt`, which suggests it; the hub's resolver was not read. Issue-451 checks it first.
- Not measured: whether the header bar has room for a fifth item at 375 pixels with an adventure open. Adding up the paddings and gaps of `header.css` with guessed text widths says the four items come close to the full width already. Issue-451 carries a capture at that width, and the owner chooses from it between a tighter gap on a phone and the title giving way.
- The shapes weighed, a scripted sequence, hints, guided objectives, an adaptive tutor, a reference and badges, are the common ones. The games named for each in the session were named from memory and not checked, so none is named here.

## Where it is described

`docs/design/game.md`, "The Handbook and its lessons" and "The page"; `docs/architecture/overview.md`, "Build order"; Issue-450, and the build issues Issue-451, Issue-452 and Issue-453; Issue-458, the questions they left open, and Issue-460, the retreat's odds.
