import { waitFor, within } from '@testing-library/angular/zoneless';
import type { UserEvent } from '@testing-library/user-event';

import { replaySmelting, SMELTING } from '@heat/engine';

import { FRAME_LOOP } from '../../frame-loop';
import { Refusal } from '../../hub';
import { REDUCED_MOTION } from '../../reduced-motion';
import { fakeCraftingGame, forgeCamp, renderCrafting } from '../../testing/crafting-camp';
import { fakeFrameLoop } from '../../testing/fake-battle';
import { panel } from '../../testing/page';
import { textsOf } from '../../testing/texts-of';

/** The game of "Smelt copper" for Bram and a batch of two. */
const ADDRESS = 'forge/recipes/smelt-copper?hero=h1&count=2';

/** Opens a recipe's mini game, with the page's frames in the test's hands: `run` moves its clock on and waits for the page to draw. */
async function open(game: ReturnType<typeof fakeCraftingGame>, { address = ADDRESS, lessMotion = false } = {}) {
  const frames = fakeFrameLoop();
  const view = await renderCrafting(game, address, [
    { provide: FRAME_LOOP, useValue: frames.loop },
    { provide: REDUCED_MOTION, useValue: () => lessMotion },
  ]);
  const run = async (ms: number) => {
    frames.advance(ms);
    await view.settle();
  };
  return { ...view, run };
}

const heat = () => panel().getByRole('button', { name: 'Heat' });
const unplayed = () => panel().getByRole('button', { name: 'Craft without playing' });
const gauge = () => panel().getByRole('meter', { name: 'Heat' });
const timeInBand = () => panel().getByRole('meter', { name: 'Time in the band' });
/** The game's own controls, in the page's order; the panel has a lesson's beside them. */
const controls = () => panel().queryAllByRole('button', { name: /^(Heat|Craft without playing|Try again)$/ });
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
  it('opens on the craft the address asks for: who crafts how many, what a tier wins, a cold gauge under the band and both controls', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    await open(game);
    expect(panel().getByRole('heading', { name: 'Smelt copper', level: 2 })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Forge' })).toHaveAttribute('href', '/camp/millbrook/forge');
    expect(panel().getByText('Bram crafts 2, with smelting 1.')).toBeInTheDocument();
    expect(panel().getByText('Each one crafted wins one more on 10 rolls in 100 at good and 20 at perfect.')).toBeInTheDocument();
    expect(gauge()).toHaveAttribute('aria-valuenow', '0');
    expect(gauge()).toHaveAttribute('aria-valuetext', 'Below the band');
    expect(timeInBand()).toHaveAttribute('aria-valuetext', 'In the band for 0% of the smelt: standard.');
    expect(panel().getByText('15 seconds left')).toBeInTheDocument();
    expect(heat()).toBeEnabled();
    expect(heat()).toHaveAttribute('aria-pressed', 'false');
    expect(unplayed()).toBeEnabled();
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
  });

  it("starts the play at the first press, and the page's frames move it: the heat rises while the button is held and falls when it is let go", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    // The clock does not run before the first press.
    await run(2000);
    expect(panel().getByText('15 seconds left')).toBeInTheDocument();

    await hold(user);
    await run(1000);
    expect(heat()).toHaveAttribute('aria-pressed', 'true');
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
    expect(panel().getByText('14 seconds left')).toBeInTheDocument();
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
    // The play is over: its last reading stays, and its controls are gone.
    expect(panel().getByText('0 seconds left')).toBeInTheDocument();
    expect(controls()).toEqual([]);
  });

  it('plays out a press let go before a frame came: the log is empty, the craft standard, and the gauge stays beside the result (seen on the stack, Issue-491)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    await hold(user);
    await letGo(user);
    await run(PLAY_MS);

    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(game.crafted).toMatchObject([{ inputLog: [] }]);
    expect(panel().getByText('0 seconds left')).toBeInTheDocument();
    expect(timeInBand()).toHaveAttribute('aria-valuenow', '0');
  });

  it('crafts without playing: an empty log, the standard tier, no gauge beside the result, and the craft kept on screen though the camp can no longer make it', async () => {
    // 10 copper ore pay for the two and no more.
    const game = fakeCraftingGame(forgeCamp(1, 10));
    const { user } = await open(game);
    await user.click(unplayed());
    // Nothing is said of the rolls: the standard tier wins nothing at smelting 1, as the page said before.
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(game.crafted).toMatchObject([{ recipe: 'smelt-copper', heroId: 'h1', count: 2, inputLog: [] }]);
    expect(panel().getByRole('heading', { name: 'Smelt copper', level: 2 })).toBeInTheDocument();
    expect(panel().queryByRole('meter')).not.toBeInTheDocument();
    expect(game.crafting()).toBe(true);
  });

  it('says what the rolls won that the warehouse had no room for', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.rolls = { tier: 'perfect', bonus: 1, lost: 1 };
    const { user, run } = await open(game);
    await hold(user);
    await run(PLAY_MS);
    await waitFor(() => { expect(result()).toEqual(['A perfect craft.', 'Made 3 copper ingots.', 'The rolls won 1 of them.', 'The rolls won 1 more that the warehouse had no room for.']); });
  });

  it('holds both controls while the hub answers, and says so', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    game.answer = 'never';
    const { user } = await open(game);
    await user.click(unplayed());
    expect(await panel().findByText('Crafting…')).toBeInTheDocument();
    expect(heat()).toBeDisabled();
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

    // The hub was not reached: no refusal of the game's, said as the failure put it.
    game.answer = new Error('the hub answered 502');
    await user.click(panel().getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(panel().getByRole('alert')).toHaveTextContent(/^the hub answered 502$/); });

    game.answer = null;
    await user.click(panel().getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(result()).toEqual(['A standard craft.', 'Made 2 copper ingots.']); });
    expect(panel().queryByRole('alert')).not.toBeInTheDocument();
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

    await user.click(panel().getByRole('link', { name: 'Back to Forge' }));
    await waitFor(() => { expect(router.url).toBe('/camp/millbrook/forge'); });
    expect(game.crafting()).toBe(false);
  });

  it('crafts nothing for a player who leaves before the time runs out: the play stops, and the page may reload again', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run, router } = await open(game);
    await hold(user);
    await run(1000);
    expect(game.crafting()).toBe(true);
    await router.navigateByUrl('/camp/millbrook/forge');
    await run(PLAY_MS);
    expect(game.crafted).toEqual([]);
    expect(game.crafting()).toBe(false);
  });

  it('is played from the keyboard, Space or Enter held on the button, and lets go when the window loses the keyboard', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game);
    heat().focus();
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

  it('leads with the craft that needs no motion for a player who asked for less, and still plays the gauge for one who presses (angular.md, rule 23)', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, run } = await open(game, { lessMotion: true });
    expect(panel().getByText('The gauge below moves while it is played. Crafting without playing makes the same batch at the standard tier.')).toBeInTheDocument();
    expect(textsOf(controls())).toEqual(['Craft without playing', 'Heat']);
    await hold(user);
    await run(1000);
    expect(gauge()).toHaveAttribute('aria-valuenow', String(SECOND_UP));
  });
});
