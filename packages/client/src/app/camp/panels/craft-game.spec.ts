import { screen, waitFor, within } from '@testing-library/angular/zoneless';
import type { UserEvent } from '@testing-library/user-event';

import { replaySmelting, SMELTING } from '@heat/engine';

import { FRAME_LOOP } from '../../frame-loop';
import { Refusal } from '../../hub';
import { REDUCED_MOTION } from '../../reduced-motion';
import { BRAM, fakeCraftingGame, forgeCamp, renderCrafting, smithyCamp, TESS } from '../../testing/crafting-camp';
import { fakeFrameLoop } from '../../testing/fake-battle';
import { fakeForgeScene } from '../../testing/fake-camp-scene';
import { menu, panel } from '../../testing/page';
import { textsOf } from '../../testing/texts-of';
import { FORGE_SCENE_FACTORY } from '../camp';
import type { Fire } from '../scene/forge-work';

/** The game of "Smelt copper" for Bram and a batch of two. */
const ADDRESS = 'forge/recipes/smelt-copper?hero=h1&count=2';

/**
 * Opens a recipe's mini game, with the page's frames in the test's hands:
 * `run` moves its clock on and waits for the page to draw. The forge's scene
 * draws nothing, on a phone's stage, and `forge` holds what it was shown.
 */
async function open(game: ReturnType<typeof fakeCraftingGame>, { address = ADDRESS, lessMotion = false } = {}) {
  const frames = fakeFrameLoop();
  const forge = fakeForgeScene();
  const view = await renderCrafting(game, address, [
    { provide: FRAME_LOOP, useValue: frames.loop },
    { provide: REDUCED_MOTION, useValue: () => lessMotion },
    { provide: FORGE_SCENE_FACTORY, useValue: forge.factory },
  ]);
  const run = async (ms: number) => {
    frames.advance(ms);
    await view.settle();
  };
  return { ...view, run, forge };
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
/** What holds the focus now. */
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
    const { user, run, forge } = await open(game);
    // Before the first press the fire is banked and Bram, a miner, stands at ease.
    expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } });

    await hold(user);
    // A quarter of a pump: the bellows are half shut.
    await run(8000 / 12 / 4);
    const pressing = forge.shown.at(-1);
    expect(pressing).toMatchObject({ fire: FIRE_AT[gauge().getAttribute('aria-valuetext') ?? ''], still: false, hero: { set: 'miner-01', pose: 'act' } });
    expect(pressing?.shut).toBeCloseTo(0.5);

    await letGo(user);
    await run(1000);
    expect(forge.shown.at(-1)).toEqual({ fire: FIRE_AT[gauge().getAttribute('aria-valuetext') ?? ''], still: false, shut: 0, hero: { set: 'miner-01', pose: 'stance' } });

    // Held on, the heat passes through the band and over it, and at each frame the page draws the scene burns the fire the gauge names.
    await hold(user);
    const burned = new Set<Fire | undefined>();
    for (let ms = 0; ms < 5000; ms += 100) {
      await run(100);
      expect(forge.shown.at(-1)?.fire).toBe(FIRE_AT[gauge().getAttribute('aria-valuetext') ?? '']);
      burned.add(forge.shown.at(-1)?.fire);
    }
    expect(burned).toEqual(new Set<Fire>(['cool', 'right', 'hot']));
    await run(PLAY_MS);
    await waitFor(() => { expect(result()).not.toEqual([]); });
    // The play is over: the fire is banked again, the bellows stand and so does the hero.
    expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } });
    expect(forge.standing).toBe(1);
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
    const { user, run, router, forge } = await open(game);
    await hold(user);
    await run(1000);
    expect(game.crafting()).toBe(true);
    await router.navigateByUrl('/camp/millbrook/forge');
    await run(PLAY_MS);
    expect(game.crafted).toEqual([]);
    expect(game.crafting()).toBe(false);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
    // The forge's panel shows the same scene, with nobody at the bellows.
    expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: null });
    expect(forge.standing).toBe(1);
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
    const { user, run, forge } = await open(game, { lessMotion: true });
    expect(panel().getByText('The forge moves while the smelt is played. Crafting without playing makes the same batch at the standard tier.')).toBeInTheDocument();
    expect(unplayed()).toHaveFocus();
    expect(unplayed()).toHaveClass('primary');
    expect(heat()).not.toHaveClass('primary');
    await hold(user);
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    // The scene steps between still pictures: the bellows are shut with the button, with no frame between, and open without it.
    expect(forge.shown.every((work) => work.still)).toBe(true);
    expect(forge.shown.at(-1)).toMatchObject({ shut: 1, hero: { pose: 'act' } });
    await letGo(user);
    await run(100);
    expect(forge.shown.at(-1)).toMatchObject({ shut: 0, hero: { pose: 'stance' } });
    expect(new Set(forge.shown.map((work) => work.shut))).toEqual(new Set([0, 1]));
  });

  it('moves the focus on to the way back when a player who asked for less motion crafts without playing from the keyboard (Issue-502)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user } = await open(game, { lessMotion: true });
    await user.keyboard('[Enter]');
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(back()).toHaveFocus();
  });
});

describe('A recipe whose mini game the page does not play yet (Issue-492)', () => {
  /** "Forge a copper sword" for Tess, the blacksmith, and a batch of two. */
  const SWORD = 'smithy/recipes/forge-copper-sword?hero=h4&count=2';
  /** Millbrook with a blacksmith's and 20 copper ingots, a miner and a blacksmith there. */
  const smithing = () => fakeCraftingGame(smithyCamp(20), [BRAM, TESS]);

  it('opens on the craft, with what a tier makes of each one and the craft that needs no play, which leads and holds the focus; no gauge and no Heat stand over the stage, and no working scene under it', async () => {
    const { forge } = await open(smithing(), { address: SWORD });
    expect(panel().getByRole('heading', { name: 'Forge a copper sword', level: 2 })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: "Back to Blacksmith's" })).toHaveAttribute('href', '/camp/millbrook/smithy');
    expect(panel().getByText('Tess crafts 2, with smithing 2.')).toBeInTheDocument();
    expect(panel().getByText('Each one crafted is made as 1 fine copper sword on 5 rolls in 100 at standard, 15 at good and 25 at perfect.')).toBeInTheDocument();
    expect(panel().getByText('This craft has no game to play yet, so it is made at the standard tier.')).toBeInTheDocument();
    expect(unplayed()).toHaveFocus();
    expect(unplayed()).toHaveClass('primary');
    expect(controls()).toEqual([unplayed()]);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(panel().queryByText('Good from 50%, perfect from 80%.')).not.toBeInTheDocument();
    // The blacksmith's working scene is made (Issue-505) and not drawn yet (Issue-506): the stage keeps the camp.
    expect(forge.standing).toBe(0);
    expect(forge.shown).toEqual([]);
  });

  it('says nothing of the forge to a player who asked for less motion, since nothing here moves', async () => {
    await open(smithing(), { address: SWORD, lessMotion: true });
    expect(panel().queryByText(/The forge moves/)).not.toBeInTheDocument();
    expect(unplayed()).toHaveFocus();
  });

  it('crafts without playing, an empty log, and says what was made of each where a roll made one the upgraded output', async () => {
    const game = smithing();
    game.rolls = { tier: 'standard', bonus: 1, lost: 0 };
    const { user } = await open(game, { address: SWORD });
    await user.click(unplayed());
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 1 copper sword and 1 fine copper sword.']); });
    expect(game.crafted).toMatchObject([{ recipe: 'forge-copper-sword', heroId: 'h4', count: 2, inputLog: [] }]);
    expect(panel().getByRole('link', { name: "Back to Blacksmith's" })).toHaveFocus();
  });

  it('says that the rolls made none of them the upgraded output, since the standard tier had a chance to', async () => {
    const { user } = await open(smithing(), { address: SWORD });
    await user.click(unplayed());
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper swords.', 'The rolls made none of them fine copper swords this time.']); });
  });

  it('says what the rolls won that the warehouse had no room for as the upgraded output, which was made as the recipe names it', async () => {
    const game = smithing();
    game.rolls = { tier: 'standard', bonus: 0, lost: 1 };
    const { user } = await open(game, { address: SWORD });
    await user.click(unplayed());
    const lost = 'The rolls won 1 more as fine copper swords that the warehouse had no room for, so they were made as copper swords.';
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper swords.', lost]); });
  });
});
