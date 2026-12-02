import { screen, waitFor, within } from '@testing-library/angular/zoneless';
import type { UserEvent } from '@testing-library/user-event';

import { type CraftTier, playedTier, replaySmelting, replaySmithing, SMELTING, SMITHING, SMITHING_BEST } from '@heat/engine';

import { FRAME_LOOP } from '../../frame-loop';
import { Refusal } from '../../hub';
import { REDUCED_MOTION } from '../../reduced-motion';
import { BRAM, fakeCraftingGame, forgeCamp, renderCrafting, smithyCamp, TESS } from '../../testing/crafting-camp';
import { fakeFrameLoop } from '../../testing/fake-battle';
import { fakeWorkScene } from '../../testing/fake-camp-scene';
import { menu, pageItems, panel } from '../../testing/page';
import { textsOf } from '../../testing/texts-of';
import { WORK_SCENE_FACTORY } from '../camp';
import type { Fire } from '../scene/forge-work';
import { type Pip, PIP_CLASS } from './smithing-gauge';

/** The game of "Smelt copper" for Bram and a batch of two. */
const ADDRESS = 'forge/recipes/smelt-copper?hero=h1&count=2';

/**
 * Opens a recipe's mini game, with the page's frames in the test's hands:
 * `run` moves its clock on and waits for the page to draw. The working scene
 * draws nothing, on a phone's stage, and `work` holds which scenes were made
 * and what they were shown.
 */
async function open(game: ReturnType<typeof fakeCraftingGame>, { address = ADDRESS, lessMotion = false } = {}) {
  const frames = fakeFrameLoop();
  const work = fakeWorkScene();
  const view = await renderCrafting(game, address, [
    { provide: FRAME_LOOP, useValue: frames.loop },
    { provide: REDUCED_MOTION, useValue: () => lessMotion },
    { provide: WORK_SCENE_FACTORY, useValue: work.factory },
  ]);
  const run = async (ms: number) => {
    frames.advance(ms);
    await view.settle();
  };
  return { ...view, run, work };
}

/** The play's controls over the stage, as an element and to query within; they are there while the page has a gauge to show. */
const playBox = () => screen.getByRole('group', { name: 'Smelting' });
const play = () => within(playBox());
const heat = () => play().getByRole('button', { name: 'Heat' });
const unplayed = () => panel().getByRole('button', { name: 'Craft without playing' });
const back = () => panel().getByRole('link', { name: 'Back to Forge' });
const tryAgain = () => panel().getByRole('button', { name: 'Try again' });
const gauge = () => play().getByRole('meter', { name: 'Heat' });
const timeInBand = () => play().getByRole('meter', { name: 'Time in the band' });
/** The game's own controls, in the page's order, the stage before the panel; the panel has a lesson's beside them. */
const controls = () => screen.queryAllByRole('button', { name: /^(Heat|Craft without playing|Try again)$/ });
/** The fire the scene burns for where the gauge says the heat is. */
const FIRE_AT: Readonly<Record<string, Fire>> = { 'Below the band': 'cool', 'In the band': 'right', 'Above the band': 'hot' };
/** Where the page says what a craft made. */
const crafted = () => panel().getByRole('status', { name: 'Crafted' });
/** What it says, a line each; none until the craft is made. */
const result = () => textsOf(within(crafted()).queryAllByText(/./));

/** The pointer goes down on the button, and stays down. */
const hold = (user: UserEvent) => user.pointer({ keys: '[MouseLeft>]', target: heat() });
/** The pointer lifts, wherever it is. */
const letGo = (user: UserEvent) => user.pointer({ keys: '[/MouseLeft]' });

/** The whole play, in milliseconds. */
const PLAY_MS = (SMELTING.ticks * 1000) / SMELTING.ticksPerSecond;
/** The heat a second of holding raises from cold, and what a second of letting go takes back, as the gauge's meter says them: in 100. */
const SECOND_UP = (SMELTING.ticksPerSecond * SMELTING.rise * 100) / SMELTING.heatMax;
const SECOND_DOWN = (SMELTING.ticksPerSecond * SMELTING.fall * 100) / SMELTING.heatMax;

describe("A recipe's mini game (Issue-491)", () => {
  it('opens on the craft the address asks for: who crafts how many and what a tier wins in the panel, with the craft that needs no play, and a cold gauge under the band and Heat over the stage', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    await open(game);
    expect(panel().getByRole('heading', { name: 'Smelt copper', level: 2 })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Forge' })).toHaveAttribute('href', '/camp/millbrook/forge');
    expect(panel().getByText('Bram crafts 2, with smelting 1.')).toBeInTheDocument();
    expect(panel().getByText('Each one crafted wins one more on 10 rolls in 100 at good and 20 at perfect.')).toBeInTheDocument();
    expect(gauge()).toHaveAttribute('aria-valuenow', '0');
    expect(gauge()).toHaveAttribute('aria-valuetext', 'Below the band');
    expect(timeInBand()).toHaveAttribute('aria-valuetext', 'In the band for 0% of the smelt: standard.');
    expect(play().getByText('15 seconds left')).toBeInTheDocument();
    expect(play().getByText('0% in the band: standard.')).toBeInTheDocument();
    expect(heat()).toBeEnabled();
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(unplayed()).toBeEnabled();
    // The stage comes before the panel, so Heat is met first; the panel says how to play and where the tiers begin.
    expect(textsOf(controls())).toEqual(['Heat', 'Craft without playing']);
    expect(panel().getByText('Hold Heat, or press and hold anywhere on the forge, to raise the heat, and let go to let it fall. Keep it in the band: the smelt starts at the first press and lasts 15 seconds.')).toBeInTheDocument();
    expect(panel().getByText('Good from 50%, perfect from 80%.')).toBeInTheDocument();
    expect(panel().queryByRole('meter')).not.toBeInTheDocument();
    // Nothing is said of a craft before one is made, and the region that will say it is already there.
    expect(crafted()).toBeEmptyDOMElement();
    expect(game.crafting()).toBe(false);
  });

  it('asks for one where the address gives no count', async () => {
    await open(fakeCraftingGame(forgeCamp(1, 40)), { address: 'forge/recipes/smelt-copper?hero=h3' });
    expect(panel().getByText('Cora crafts 1, with smelting 1.')).toBeInTheDocument();
  });

  it.each([
    ['a recipe the forge does not offer', 'forge/recipes/forge-sword?hero=h1&count=1'],
    ['a hero who does not smelt', 'forge/recipes/smelt-copper?hero=h2&count=1'],
    ['no hero', 'forge/recipes/smelt-copper?count=1'],
    ['more than the forge crafts at once', 'forge/recipes/smelt-copper?hero=h1&count=6'],
    ['a count that is no number', 'forge/recipes/smelt-copper?hero=h1&count=two'],
    ['a facility that offers no recipe', 'mine/recipes/smelt-copper?hero=h1&count=1'],
  ])('says the camp cannot make the craft, and offers no control, for %s', async (_what, address) => {
    await open(fakeCraftingGame(forgeCamp(1, 40)), { address });
    expect(panel().getByRole('heading', { name: 'Crafting', level: 2 })).toBeInTheDocument();
    expect(panel().getByText('The camp cannot make this craft now.')).toBeInTheDocument();
    expect(controls()).toEqual([]);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
  });

  it("moves the focus to Heat as the page opens, since Craft began the play's turn in the stage", async () => {
    await open(fakeCraftingGame(forgeCamp(1, 40)));
    expect(heat()).toHaveFocus();
  });

  it("stands the heat's scale beside the furnace of the scene under it, and sizes its words from the scene's scale", async () => {
    await open(fakeCraftingGame(forgeCamp(1, 40)));
    // The fake scene drew a phone's stage: the core at 2 CSS pixels to an art pixel, the scale's box 12 by 68 at 154, 18.
    expect(gauge()).toHaveStyle({ left: '308px', top: '36px', width: '24px', height: '136px' });
    expect(playBox().style.getPropertyValue('--art-px')).toBe('2px');
  });

  it("starts the play at the first press, and the page's frames move it: the heat rises while the button is held and falls when it is let go", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    // The clock does not run before the first press.
    await run(2000);
    expect(play().getByText('15 seconds left')).toBeInTheDocument();

    await hold(user);
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'true');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    expect(play().getByText('14 seconds left')).toBeInTheDocument();
    // The craft is taken: the page holds its reload, and the standard craft waits with the reason beside it.
    expect(game.crafting()).toBe(true);
    expect(unplayed()).toBeDisabled();
    expect(panel().getByText('The smelt is under way, and is crafted when its time runs out.')).toBeInTheDocument();

    await letGo(user);
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP - SECOND_DOWN));
    expect(game.crafted).toEqual([]);
  });

  it('takes a press anywhere on the stage as a press of Heat, and keeps the focus on Heat through it', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    await user.pointer({ keys: '[MouseLeft>]', target: playBox() });
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'true');
    expect(heat()).toHaveFocus();
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    await letGo(user);
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP - SECOND_DOWN));
    // The readings are part of the stage too.
    await user.pointer({ keys: '[MouseLeft>]', target: play().getByText('13 seconds left') });
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(2 * SECOND_UP - SECOND_DOWN));
  });

  it('begins nothing at a press of another button on the stage, which opens a menu or scrolls', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    await user.pointer({ keys: '[MouseRight>]', target: playBox() });
    await user.pointer({ keys: '[MouseMiddle>]', target: heat() });
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(gauge()).toHaveAttribute('aria-valuenow', '0');
    // The craft is still to be begun, either way.
    expect(unplayed()).toBeEnabled();
    expect(panel().getByText(/^Hold Heat, or press and hold anywhere on the forge/)).toBeInTheDocument();
  });

  it("shows the scene the same play the gauge reads: the craft's hero at the bellows, the fire of where the heat is, the bellows pumping while Heat is held", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run, work } = await open(game);
    // Before the first press the fire is banked and Bram, a miner, stands at ease.
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire:'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } });

    await hold(user);
    // A quarter of a pump: the bellows are half shut.
    await run(8000 / 12 / 4);
    const pressing = work.shown.at(-1);
    expect(pressing).toMatchObject({ scene: 'forge', fire: FIRE_AT[gauge().getAttribute('aria-valuetext') ?? ''], still: false, hero: { set: 'miner-01', pose: 'act' } });
    expect(pressing?.scene === 'forge' && pressing.shut).toBeCloseTo(0.5);

    await letGo(user);
    await run(1000);
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire:FIRE_AT[gauge().getAttribute('aria-valuetext') ?? ''], still: false, shut: 0, hero: { set: 'miner-01', pose: 'stance' } });

    // Held on, the heat passes through the band and over it, and at each frame the page draws the scene burns the fire the gauge names.
    await hold(user);
    const burned = new Set<Fire | undefined>();
    const fire = () => {
      const shown = work.shown.at(-1);
      return shown?.scene === 'forge' ? shown.fire : undefined;
    };
    for (let ms = 0; ms < 5000; ms += 100) {
      await run(100);
      expect(fire()).toBe(FIRE_AT[gauge().getAttribute('aria-valuetext') ?? '']);
      burned.add(fire());
    }
    expect(burned).toEqual(new Set<Fire>(['cool', 'right', 'hot']));
    await run(PLAY_MS);
    await waitFor(() => { expect(result()).not.toEqual([]); });
    // The play is over: the fire is banked again, the bellows stand and so does the hero.
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire:'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } });
    expect(work.made).toEqual(['forge']);
  });

  it("sends the log of presses under the page's request id when the time runs out, and says the tier, what was made and what the rolls won", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.rolls = { tier: 'good', bonus: 1, lost: 0 };
    const { user, run } = await open(game);
    await hold(user);
    await run(1000);
    await letGo(user);
    await run(500);
    await hold(user);
    await run(2000);
    await letGo(user);
    await run(PLAY_MS - 3500);

    await waitFor(() => { expect(result()).toEqual(['A good craft.', 'Made 3 copper ingots.', 'The rolls won 1 of them.']); });
    expect(game.crafted).toEqual([{ recipe: 'smelt-copper', heroId: 'h1', count: 2, requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/) as string, inputLog: [0, 60, 90, 210] }]);
    // The engine plays that log again, under that id, to the share of the smelt the gauge showed in the band: what the hub does.
    const [{ requestId, inputLog } = { requestId: '', inputLog: [] }] = game.crafted;
    expect(timeInBand()).toHaveAttribute('aria-valuenow', String(Math.floor((replaySmelting(requestId, inputLog) * 100) / SMELTING.ticks)));
    // The play is over: its last reading stays over the stage, and its controls are gone.
    expect(play().getByText('0 seconds left')).toBeInTheDocument();
    expect(controls()).toEqual([]);
    // Heat had the focus and is gone, so the focus is on the way back, and the result is told by its live region (Issue-502).
    expect(back()).toHaveFocus();
  });

  it('plays out a press let go before a frame came: the log is empty, the craft standard, and the gauge stays beside the result (seen on the stack, Issue-491)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    await hold(user);
    await letGo(user);
    await run(PLAY_MS);

    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(game.crafted).toMatchObject([{ inputLog: [] }]);
    expect(play().getByText('0 seconds left')).toBeInTheDocument();
    expect(timeInBand()).toHaveAttribute('aria-valuenow', '0');
  });

  it('crafts without playing: an empty log, the standard tier, no gauge over the stage, and the craft kept on screen though the camp can no longer make it', async () => {
    // 10 copper ore pay for the two and no more.
    const game = fakeCraftingGame(forgeCamp(1, 10));
    const { user } = await open(game);
    await user.click(unplayed());
    // Nothing is said of the rolls: the standard tier wins nothing at smelting 1, as the page said before.
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(game.crafted).toMatchObject([{ recipe: 'smelt-copper', heroId: 'h1', count: 2, inputLog: [] }]);
    expect(panel().getByRole('heading', { name: 'Smelt copper', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
    expect(panel().queryByText('Good from 50%, perfect from 80%.')).not.toBeInTheDocument();
    expect(game.crafting()).toBe(true);
    // The button that sent it is gone, and the focus has gone on to the way back (Issue-502).
    expect(back()).toHaveFocus();
  });

  it('says what the rolls won that the warehouse had no room for', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.rolls = { tier: 'perfect', bonus: 1, lost: 1 };
    const { user, run } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    await waitFor(() => { expect(result()).toEqual(['A perfect craft.', 'Made 3 copper ingots.', 'The rolls won 1 of them.', 'The rolls won 1 more that the warehouse had no room for.']); });
  });

  it('holds both controls while the hub answers a play, and says so', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.answer = 'never';
    const { user, run } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    expect(await panel().findByText('Crafting…')).toBeInTheDocument();
    expect(heat()).toBeDisabled();
    expect(unplayed()).toBeDisabled();
    expect(game.crafted).toHaveLength(1);
  });

  it('holds the craft that needs no play while the hub answers it, with the gauge and Heat gone from the stage', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.answer = 'never';
    const { user } = await open(game);
    await user.click(unplayed());
    expect(await panel().findByText('Crafting…')).toBeInTheDocument();
    expect(textsOf(controls())).toEqual(['Craft without playing']);
    expect(unplayed()).toBeDisabled();
    expect(game.crafted).toHaveLength(1);
  });

  it("shows a refusal in the player's words, or as it was put where the page does not know it, and sends the same request again when asked", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.answer = new Refusal('WarehouseFull', 'The warehouse is short of room for copper ingots: this makes 2, and it has room for 0.');
    const { user, run } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    expect(await panel().findByRole('alert')).toHaveTextContent(/^The warehouse has no room for what this makes\.$/);
    expect(result()).toEqual([]);
    // Heat went with the play, and the focus is on what the refusal offers (Issue-502).
    expect(tryAgain()).toHaveFocus();

    // The hub was not reached: no refusal of the game's, said as the failure put it.
    game.answer = new Error('the hub answered 502');
    await user.click(tryAgain());
    await waitFor(() => { expect(panel().getByRole('alert')).toHaveTextContent(/^the hub answered 502$/); });
    expect(tryAgain()).toHaveFocus();

    game.answer = null;
    await user.click(tryAgain());
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(panel().queryByRole('alert')).not.toBeInTheDocument();
    expect(back()).toHaveFocus();
    // The same request each time: the hub makes a craft once for an id, and plays the same log to the same tier.
    expect(game.crafted).toHaveLength(3);
    expect(new Set(game.crafted.map((sent) => sent.requestId)).size).toBe(1);
    expect(game.crafted.map((sent) => sent.inputLog)).toEqual([[0], [0], [0]]);
  });

  it('says nothing was crafted where the game was updated under the play, offers no second try, and holds the reload until the player goes back (decision 0030)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.answer = new Refusal('EngineUpdated', 'The game has been updated since this was played, so nothing was crafted.');
    const { user, run, router } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    expect(await panel().findByRole('alert')).toHaveTextContent(/^The game was updated while this was played, so nothing was crafted\. Go back, and the page loads the new game\.$/);
    expect(panel().queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(game.crafting()).toBe(true);
    expect(back()).toHaveFocus();

    await user.click(back());
    await waitFor(() => { expect(router.url).toBe('/camp/millbrook/forge'); });
    expect(game.crafting()).toBe(false);
  });

  it('leaves the focus where the player took it during the play, away from Heat, when the play ends (Issue-502)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    await hold(user);
    await run(1000);
    await letGo(user);
    // The player takes the focus from Heat with the keyboard, to the menu after the stage.
    await user.tab();
    const heroesHall = menu().getByRole('link', { name: 'Heroes hall' });
    expect(heroesHall).toHaveFocus();
    await run(PLAY_MS);
    await waitFor(() => { expect(result()).not.toEqual([]); });
    expect(heroesHall).toHaveFocus();
  });

  it('leaves the focus where the player took it while the craft was out, away from the way back, when a refusal comes (the review of PR-503)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    let refuse = (): void => undefined;
    game.craft = () => new Promise((_resolve, reject) => {
      refuse = () => { reject(new Refusal('WarehouseFull', 'The warehouse is short of room for copper ingots: this makes 2, and it has room for 0.')); };
    });
    const { user, run } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    expect(back()).toHaveFocus();
    // While the craft is out, the player takes the focus from the way back with the keyboard, to the lesson's control before it.
    await user.tab({ shift: true });
    const tipsOff = screen.getByRole('button', { name: 'Tips off' });
    expect(tipsOff).toHaveFocus();
    refuse();
    expect(await panel().findByRole('alert')).toHaveTextContent(/^The warehouse has no room for what this makes\.$/);
    expect(tipsOff).toHaveFocus();
    expect(tryAgain()).not.toHaveFocus();
  });

  it('crafts nothing for a player who leaves before the time runs out: the play stops, its controls leave the stage, the forge is at rest, and the page may reload again', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run, router, work } = await open(game);
    await hold(user);
    await run(1000);
    expect(game.crafting()).toBe(true);
    await router.navigateByUrl('/camp/millbrook/forge');
    await run(PLAY_MS);
    expect(game.crafted).toEqual([]);
    expect(game.crafting()).toBe(false);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
    // The forge's panel shows the same scene, with nobody at the bellows.
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire:'banked', still: false, shut: 0, hero: null });
    expect(work.made).toEqual(['forge']);
  });

  it('is played from the keyboard, Space or Enter held on the button, and lets go when the window loses the keyboard', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    // The focus is on Heat from the page's opening, so the keys go there.
    await user.keyboard('[Space>]');
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'true');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    await user.keyboard('[/Space]');
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP - SECOND_DOWN));

    await user.keyboard('[Enter>]');
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(2 * SECOND_UP - SECOND_DOWN));
    window.dispatchEvent(new Event('blur'));
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(2 * SECOND_UP - 2 * SECOND_DOWN));
  });

  it('leads with the craft that needs no motion for a player who asked for less, which is where the focus goes, and still plays the gauge for one who presses (angular.md, rule 23)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run, work } = await open(game, { lessMotion: true });
    expect(panel().getByText('The forge moves while the smelt is played. Crafting without playing makes the same batch at the standard tier.')).toBeInTheDocument();
    expect(unplayed()).toHaveFocus();
    expect(unplayed()).toHaveClass('primary');
    expect(heat()).not.toHaveClass('primary');
    await hold(user);
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    // The scene steps between still pictures: the bellows are shut with the button, with no frame between, and open without it.
    expect(work.shown.every((shown) => shown.still)).toBe(true);
    expect(work.shown.at(-1)).toMatchObject({ shut: 1, hero: { pose: 'act' } });
    await letGo(user);
    await run(100);
    expect(work.shown.at(-1)).toMatchObject({ shut: 0, hero: { pose: 'stance' } });
    expect(new Set(work.shown.map((shown) => shown.scene === 'forge' && shown.shut))).toEqual(new Set([0, 1]));
  });

  it('moves the focus on to the way back when a player who asked for less motion crafts without playing from the keyboard (Issue-502)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user } = await open(game, { lessMotion: true });
    await user.keyboard('[Enter]');
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(back()).toHaveFocus();
  });
});

describe("The smithing game, a blacksmith's recipe's (Issue-506)", () => {
  /** "Forge a copper sword" for Tess, the blacksmith, and a batch of two. */
  const SWORD = 'smithy/recipes/forge-copper-sword?hero=h4&count=2';
  /** Millbrook with a blacksmith's and 20 copper ingots, a miner and a blacksmith there. */
  const smithing = () => fakeCraftingGame(smithyCamp(20), [BRAM, TESS]);
  const openSword = (game = smithing(), lessMotion = false) => open(game, { address: SWORD, lessMotion });

  const smithyBox = () => screen.getByRole('group', { name: 'Smithing' });
  const smithy = () => within(smithyBox());
  const strike = () => smithy().getByRole('button', { name: 'Strike' });
  const bar = () => smithy().getByRole('meter', { name: 'Hammer' });
  const score = () => smithy().getByRole('meter', { name: 'Score' });
  /** Where the bar says the marker is against the mark. */
  const marker = () => bar().getAttribute('aria-valuetext');
  /** The readings' pips, one for each blow of a play: how each says its blow landed, and the shape each is drawn in. */
  const pips = () => textsOf(pageItems('Blows'));
  const shapes = () => pageItems('Blows').map((pip) => pip.className);
  const shapesOf = (...drawn: Pip[]) => drawn.map((pip) => PIP_CLASS[pip]);

  /** Three ticks of the play: a frame short enough that the marker cannot pass the mark between two of them. */
  const FRAME_MS = 50;
  /** The hammer's lift, in milliseconds. */
  const LIFT_MS = (SMITHING.liftTicks * 1000) / SMITHING.ticksPerSecond;
  /** The longest a blow lasts, in milliseconds. */
  const BLOW_MS = (SMITHING.blowTicks * 1000) / SMITHING.ticksPerSecond;

  /** A tap of Strike: down and up again before the page draws a frame. */
  const tap = async (user: UserEvent) => {
    await user.pointer({ keys: '[MouseLeft>]', target: strike() });
    await user.pointer({ keys: '[/MouseLeft]' });
  };

  /** Lets the marker run until the bar says it is at one of these places, as a player watching it does, and strikes there. */
  async function strikeAt(user: UserEvent, run: (ms: number) => Promise<void>, ...places: string[]): Promise<void> {
    for (let frames = 0; !places.includes(marker() ?? ''); frames++) {
      if (frames > BLOW_MS / FRAME_MS) throw new Error(`the marker never came to ${places.join(' or ')}`);
      await run(FRAME_MS);
    }
    await tap(user);
    await run(FRAME_MS);
  }

  /** Plays a whole play, every blow struck where the bar says one of these: the tap that begins it, and then the eight. */
  async function playAt(user: UserEvent, run: (ms: number) => Promise<void>, ...places: string[]): Promise<void> {
    await tap(user);
    await run(FRAME_MS);
    for (let blow = 0; blow < SMITHING.blows; blow++) await strikeAt(user, run, ...places);
  }

  it('opens on the craft, with what a tier makes of each one and the craft that needs no play in the panel, and over the stage the bar with its mark, the readings of a play not begun and Strike, which holds the focus', async () => {
    const game = smithing();
    await openSword(game);
    expect(panel().getByRole('heading', { name: 'Forge a copper sword', level: 2 })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: "Back to Blacksmith's" })).toHaveAttribute('href', '/camp/millbrook/smithy');
    expect(panel().getByText('Tess crafts 2, with smithing 2.')).toBeInTheDocument();
    expect(panel().getByText('Each one crafted is made as 1 fine copper sword on 5 rolls in 100 at standard, 15 at good and 25 at perfect.')).toBeInTheDocument();
    expect(panel().getByText('Press Strike, or anywhere on the smithy, as the marker crosses the mark: a blow on the mark scores 10, and one near it 5. The work starts at the first press and is 8 blows, each struck once the hammer has lifted.')).toBeInTheDocument();
    expect(panel().getByText('Good from 40 points, perfect from 64.')).toBeInTheDocument();
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
    expect(marker()).toBe('The hammer is at rest');
    expect(score()).toHaveAttribute('aria-valuenow', '0');
    expect(score()).toHaveAttribute('aria-valuetext', '0 points of 80: standard.');
    expect(smithy().getByText('Blow 1 of 8')).toBeInTheDocument();
    expect(smithy().getByText('0 of 80: standard.')).toBeInTheDocument();
    expect(pips()).toEqual(Array<string>(SMITHING.blows).fill('To come'));
    expect(shapes()).toEqual(Array<string>(SMITHING.blows).fill(PIP_CLASS.left));
    expect(strike()).toBeEnabled();
    expect(strike()).toHaveFocus();
    // Strike is struck and not held, so it does not say whether it is down.
    expect(strike()).not.toHaveAttribute('aria-pressed');
    expect(unplayed()).toBeEnabled();
    expect(panel().queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
    expect(crafted()).toBeEmptyDOMElement();
    expect(game.crafting()).toBe(false);
  });

  it("stands the bar between the anvil and the barrel of the scene under it, and sizes its words from the scene's scale", async () => {
    await openSword();
    // The fake scene drew a phone's stage: the core at 2 CSS pixels to an art pixel, the bar's box 9 by 56 at 134, 26.
    expect(bar()).toHaveStyle({ left: '268px', top: '52px', width: '18px', height: '112px' });
    expect(smithyBox().style.getPropertyValue('--art-px')).toBe('2px');
  });

  it("starts the play at the first press, which lifts the hammer and strikes nothing, and the page's frames move it: the marker sets out when the hammer has lifted", async () => {
    const game = smithing();
    const { user, run } = await openSword(game);
    // The clock does not run before the first press.
    await run(2000);
    expect(marker()).toBe('The hammer is at rest');

    await tap(user);
    await run(FRAME_MS);
    expect(marker()).toBe('The hammer is lifting');
    expect(smithy().getByText('Blow 1 of 8')).toBeInTheDocument();
    // The craft is taken: the page holds its reload, and the standard craft waits with the reason beside it.
    expect(game.crafting()).toBe(true);
    expect(unplayed()).toBeDisabled();
    expect(panel().getByText('The work is under way, and is crafted when its last blow is spent.')).toBeInTheDocument();

    await run(LIFT_MS);
    expect(marker()).toBe('Off the mark');
    expect(Number(bar().getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    expect(game.crafted).toEqual([]);
  });

  it('takes a press anywhere on the stage as a blow, and keeps the focus on Strike through it', async () => {
    const { user, run } = await openSword();
    await user.pointer({ keys: '[MouseLeft>]', target: smithyBox() });
    await user.pointer({ keys: '[/MouseLeft]' });
    await run(LIFT_MS);
    expect(strike()).toHaveFocus();
    expect(marker()).toBe('Off the mark');
    // The readings are part of the stage too: a press on them is the first blow, struck off the mark.
    await user.pointer({ keys: '[MouseLeft>]', target: smithy().getByText('Blow 1 of 8') });
    await user.pointer({ keys: '[/MouseLeft]' });
    await run(FRAME_MS);
    expect(smithy().getByText('Blow 2 of 8')).toBeInTheDocument();
    expect(smithy().getByText('Missed', { selector: 'p' })).toBeInTheDocument();
    expect(pips().slice(0, 2)).toEqual(['Missed', 'To come']);
  });

  it('is played from the keyboard, Space or Enter on the button, each press of a key one blow however long it is held', async () => {
    const { user, run } = await openSword();
    // The focus is on Strike from the page's opening, so the keys go there.
    await user.keyboard('[Space]');
    await run(LIFT_MS);
    await user.keyboard('[Enter>]');
    await run(FRAME_MS);
    expect(smithy().getByText('Blow 2 of 8')).toBeInTheDocument();
    // Held on through the next blow's lift and past it: no second blow is struck until the key is let go and pressed again.
    await run(LIFT_MS + 4 * FRAME_MS);
    expect(smithy().getByText('Blow 2 of 8')).toBeInTheDocument();
    await user.keyboard('[/Enter]');
    await run(FRAME_MS);
    await user.keyboard('[Space]');
    await run(FRAME_MS);
    expect(smithy().getByText('Blow 3 of 8')).toBeInTheDocument();
  });

  it.each<[CraftTier, string[], number, Pip, string]>([
    ['perfect', ['On the mark'], SMITHING_BEST, 'true', 'On the mark'],
    ['good', ['Near the mark', 'On the mark'], SMITHING.blows * SMITHING.nearPoints, 'near', 'Near the mark'],
    ['standard', ['Off the mark'], 0, 'miss', 'Missed'],
  ])("is played to the %s tier by blows struck where the bar says %j: the readings count the score, and the log sent under the page's request id is one the engine plays again to it", async (tier, places, points, pip, landed) => {
    const game = smithing();
    game.rolls = { tier, bonus: 0, lost: 0 };
    const { user, run } = await openSword(game);
    await playAt(user, run, ...places);

    await waitFor(() => { expect(result()).toEqual([`A ${tier} craft.`, 'Made 2 copper swords.', 'The rolls made none of them fine copper swords this time.']); });
    expect(score()).toHaveAttribute('aria-valuetext', `${String(points)} points of 80: ${tier}.`);
    expect(score()).toHaveAttribute('aria-valuenow', String((points * 100) / SMITHING_BEST));
    expect(smithy().getByText(`${String(points)} of 80: ${tier}.`)).toBeInTheDocument();
    expect(smithy().getByText('8 blows spent')).toBeInTheDocument();
    expect(pips()).toEqual(Array<string>(SMITHING.blows).fill(landed));
    expect(shapes()).toEqual(Array<string>(SMITHING.blows).fill(PIP_CLASS[pip]));
    expect(marker()).toBe('Every blow is spent');
    // The hub is sent the log and nothing of the score, and plays it again under the same id: what the engine does here.
    const [{ recipe, heroId, count, requestId, inputLog } = { recipe: '', heroId: '', count: 0, requestId: '', inputLog: [] }] = game.crafted;
    expect(game.crafted).toHaveLength(1);
    expect([recipe, heroId, count]).toEqual(['forge-copper-sword', 'h4', 2]);
    expect(replaySmithing(requestId, inputLog)).toBe(points);
    expect(playedTier('smithing', requestId, inputLog)).toBe(tier);
    // The play is over: its last reading stays over the stage, its controls are gone, and the focus is on the way back (Issue-502).
    expect(controls()).toEqual([]);
    expect(panel().getByRole('link', { name: "Back to Blacksmith's" })).toHaveFocus();
  });

  it("shows the scene the same play the readings count: the craft's hero at the anvil, the hammer lifted and brought down with each blow, the piece worked on and the sparks of how each landed", async () => {
    const { user, run, work } = await openSword();
    const shown = () => work.shown.at(-1);
    // Before the first press Tess, a blacksmith, stands at ease, and the piece lies as it was laid.
    expect(shown()).toEqual({ scene: 'smithy', still: false, piece: 0, hero: { set: 'blacksmith-01', hammer: null }, sparks: null });

    await tap(user);
    await run(FRAME_MS);
    expect(shown()).toEqual({ scene: 'smithy', still: false, piece: 0, hero: { set: 'blacksmith-01', hammer: 'lifted' }, sparks: null });

    await strikeAt(user, run, 'On the mark');
    expect(shown()).toEqual({ scene: 'smithy', still: false, piece: 1 / 8, hero: { set: 'blacksmith-01', hammer: 'down' }, sparks: { blow: 1, result: 'true' } });
    // The hammer rests on the piece for as long as it lifts, and is up again as the marker sets out.
    await run(LIFT_MS);
    expect(shown()).toMatchObject({ hero: { hammer: 'lifted' }, sparks: { blow: 1, result: 'true' } });

    await strikeAt(user, run, 'Near the mark');
    expect(shown()).toMatchObject({ piece: 2 / 8, hero: { hammer: 'down' }, sparks: { blow: 2, result: 'near' } });
    // Nobody strikes the third blow: its time runs out, the piece is worked on all the same, and no sparks fly.
    await run(LIFT_MS + BLOW_MS);
    expect(shown()).toMatchObject({ piece: 3 / 8, hero: { hammer: 'lifted' }, sparks: null });
    expect(smithy().getByText('Not struck', { selector: 'p' })).toBeInTheDocument();
    expect(pips().slice(0, 4)).toEqual(['On the mark', 'Near the mark', 'Not struck', 'To come']);
    // Each is told apart by its shape as well: full, half, struck through and empty.
    expect(shapes().slice(0, 4)).toEqual(shapesOf('true', 'near', 'unstruck', 'left'));
    expect(work.made).toEqual(['smithy']);
  });

  it('sends the craft the moment the last blow lands, and lets the scene show that blow out: the hammer down for its rest, then put away, with the piece worked whole', async () => {
    const game = smithing();
    const { user, run, work } = await openSword(game);
    await playAt(user, run, 'On the mark');
    // That frame struck the last blow: the craft is out, and the hammer is on the piece.
    expect(game.crafted).toHaveLength(1);
    expect(work.shown.at(-1)).toEqual({ scene: 'smithy', still: false, piece: 1, hero: { set: 'blacksmith-01', hammer: 'down' }, sparks: { blow: 8, result: 'true' } });
    await run(LIFT_MS);
    expect(work.shown.at(-1)).toEqual({ scene: 'smithy', still: false, piece: 1, hero: { set: 'blacksmith-01', hammer: null }, sparks: { blow: 8, result: 'true' } });
    // The play is sent once, and the frames have stopped: nothing more is shown.
    const shown = work.shown.length;
    await run(1000);
    expect(work.shown).toHaveLength(shown);
    expect(game.crafted).toHaveLength(1);
  });

  it('plays out a play nobody strikes after the press that began it: every blow runs out, the craft is standard, and the readings stay beside the result', async () => {
    const game = smithing();
    const { user, run } = await openSword(game);
    await tap(user);
    await run(SMITHING.blows * BLOW_MS);

    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper swords.', 'The rolls made none of them fine copper swords this time.']); });
    expect(game.crafted).toMatchObject([{ inputLog: [0, expect.any(Number) as number] }]);
    expect(smithy().getByText('Not struck', { selector: 'p' })).toBeInTheDocument();
    expect(smithy().getByText('8 blows spent')).toBeInTheDocument();
    expect(score()).toHaveAttribute('aria-valuenow', '0');
  });

  it('crafts nothing for a player who leaves before the last blow: the play stops, its controls leave the stage, the smithy is at rest, and the page may reload again', async () => {
    const game = smithing();
    const { user, run, router, work } = await openSword(game);
    await tap(user);
    await run(LIFT_MS);
    await strikeAt(user, run, 'On the mark');
    expect(game.crafting()).toBe(true);
    await router.navigateByUrl('/camp/millbrook/smithy');
    await run(SMITHING.blows * BLOW_MS);
    expect(game.crafted).toEqual([]);
    expect(game.crafting()).toBe(false);
    expect(screen.queryByRole('group', { name: 'Smithing' })).not.toBeInTheDocument();
    // The blacksmith's panel shows the same scene, with nobody at the anvil and nothing on it.
    expect(work.shown.at(-1)).toEqual({ scene: 'smithy', still: false, piece: null, hero: null, sparks: null });
    expect(work.made).toEqual(['smithy']);
  });

  it('crafts without playing, an empty log, with no bar and no readings over the stage, and says what was made of each where a roll made one the upgraded output', async () => {
    const game = smithing();
    game.rolls = { tier: 'standard', bonus: 1, lost: 0 };
    const { user } = await openSword(game);
    await user.click(unplayed());
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 1 copper sword and 1 fine copper sword.']); });
    expect(game.crafted).toMatchObject([{ recipe: 'forge-copper-sword', heroId: 'h4', count: 2, inputLog: [] }]);
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Smithing' })).not.toBeInTheDocument();
    expect(panel().queryByText('Good from 40 points, perfect from 64.')).not.toBeInTheDocument();
    expect(panel().getByRole('link', { name: "Back to Blacksmith's" })).toHaveFocus();
  });

  it('says that the rolls made none of them the upgraded output, since the standard tier had a chance to', async () => {
    const { user } = await openSword();
    await user.click(unplayed());
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper swords.', 'The rolls made none of them fine copper swords this time.']); });
  });

  it('says what the rolls won that the warehouse had no room for as the upgraded output, which was made as the recipe names it', async () => {
    const game = smithing();
    game.rolls = { tier: 'standard', bonus: 0, lost: 1 };
    const { user } = await openSword(game);
    await user.click(unplayed());
    const lost = 'The rolls won 1 more as fine copper swords that the warehouse had no room for, so they were made as copper swords.';
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper swords.', lost]); });
  });

  it('leads with the craft that needs no motion for a player who asked for less, which is where the focus goes, and still plays the bar for one who presses, the scene stepping between still pictures (angular.md, rule 23)', async () => {
    const { user, run, work } = await openSword(smithing(), true);
    expect(panel().getByText('The smithy moves while the work is played. Crafting without playing makes the same batch at the standard tier.')).toBeInTheDocument();
    expect(unplayed()).toHaveFocus();
    expect(unplayed()).toHaveClass('primary');
    expect(strike()).not.toHaveClass('primary');

    await tap(user);
    await run(LIFT_MS);
    await strikeAt(user, run, 'On the mark');
    expect(smithy().getByText('Blow 2 of 8')).toBeInTheDocument();
    expect(work.shown.every((shown) => shown.still)).toBe(true);
    // The sparks are one picture, there while the hammer is down and gone when it is lifted.
    expect(work.shown.at(-1)).toMatchObject({ hero: { hammer: 'down' }, sparks: { blow: 1, result: 'true' } });
    await run(LIFT_MS);
    expect(work.shown.at(-1)).toMatchObject({ hero: { hammer: 'lifted' }, sparks: null });
  });
});
