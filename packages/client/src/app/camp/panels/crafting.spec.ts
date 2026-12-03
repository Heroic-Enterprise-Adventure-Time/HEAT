import { waitFor, within } from '@testing-library/angular/zoneless';

import { must } from '@heat/engine';

import { BRAM, fakeCraftingGame, forgeCamp, renderCrafting, smithyCamp, TESS, WREN } from '../../testing/crafting-camp';
import { panel } from '../../testing/page';
import { wordsOf } from '../../testing/texts-of';

/** The recipe's part of the panel, to query within. */
const recipe = (name = 'Smelt copper') => within(panel().getByRole('region', { name }));
/** What the recipe takes and what it makes, as a reader hears each. */
const takesAndMakes = () => wordsOf(recipe().getAllByRole('definition'));
const crafters = () => within(recipe().getByRole('list', { name: 'Who crafts Smelt copper' }));
const tile = (name: string) => crafters().getByRole('button', { name });
const count = () => within(recipe().getByRole('group', { name: 'Smelt copper count' }));
const step = (label: string) => count().getByRole('button', { name: `${label} Smelt copper count` });
const craft = () => recipe().getByRole('button', { name: 'Craft' });

describe("A facility's recipes (Issue-490)", () => {
  it("lists the built forge's recipe: what one takes beside the camp's balance, what it makes beside the warehouse's room, the heroes who can craft it and a count of 1", async () => {
    await renderCrafting(fakeCraftingGame(forgeCamp(1, 40)));
    expect(panel().getByRole('heading', { name: 'Recipes', level: 3 })).toBeInTheDocument();
    expect(recipe().getByRole('heading', { name: 'Smelt copper', level: 4 })).toBeInTheDocument();
    expect(takesAndMakes()).toEqual(['copper ore 5 the camp has 40', 'copper ingots 1 room for 200 more']);
    // The two miners smelt and the villager does not; the first is picked until the player picks.
    expect(wordsOf(crafters().getAllByRole('listitem'))).toEqual(['Bram miner, level 2 smelting 1', 'Cora miner, level 2 smelting 1']);
    expect(tile('Bram')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('Cora')).toHaveAttribute('aria-pressed', 'false');
    expect(count().getByRole('status')).toHaveTextContent(/^1$/);
    expect(recipe().getByText('The camp can craft 5 at once now.')).toBeInTheDocument();
    expect(craft()).toBeEnabled();
  });

  it('lists the heroes in the order the offer gives them, the best first, and picks the first', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const offer = must(game.recipes('forge')[0], "the forge's recipe");
    game.offered.set([{ ...offer, crafters: [{ ...must(offer.crafters[1], 'Cora'), level: 2 }, must(offer.crafters[0], 'Bram')] }]);
    await renderCrafting(game);
    expect(wordsOf(crafters().getAllByRole('listitem'))).toEqual(['Cora miner, level 2 smelting 2', 'Bram miner, level 2 smelting 1']);
    expect(tile('Cora')).toHaveAttribute('aria-pressed', 'true');
  });

  it("steps the count up to what the forge crafts at once, and the batch's cost and yield follow it", async () => {
    const { user } = await renderCrafting(fakeCraftingGame(forgeCamp(1, 40)));
    expect(step('−1')).toBeDisabled();
    await user.click(step('+1'));
    await waitFor(() => { expect(takesAndMakes()).toEqual(['copper ore 10 the camp has 40', 'copper ingots 2 room for 200 more']); });
    // A step is clamped, never refused: the forge's first level crafts 5 at once.
    await user.click(step('+100'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^5$/); });
    expect(takesAndMakes()).toEqual(['copper ore 25 the camp has 40', 'copper ingots 5 room for 200 more']);
    expect(step('+1')).toBeDisabled();
    await user.click(step('−10'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^1$/); });
  });

  it('stops the count at what the stock pays for, and at the room the warehouse has left', async () => {
    const game = fakeCraftingGame(forgeCamp(1, 12));
    const { user, settle } = await renderCrafting(game);
    expect(recipe().getByText('The camp can craft 2 at once now.')).toBeInTheDocument();
    await user.click(step('+10'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^2$/); });

    // 199 ingots in a warehouse of 200: room for one more, whatever the stock would pay for.
    game.camp.set(forgeCamp(1, 40, 199));
    await settle();
    expect(recipe().getByText('The camp can craft 1 at once now.')).toBeInTheDocument();
    expect(count().getByRole('status')).toHaveTextContent(/^1$/);
    expect(takesAndMakes()).toEqual(['copper ore 5 the camp has 40', 'copper ingots 1 room for 1 more']);
  });

  it("opens the recipe's mini game for the hero picked and the count set, and crafts nothing itself (Issue-491)", async () => {
    const game = fakeCraftingGame(forgeCamp(1, 40));
    const { user, router } = await renderCrafting(game);
    await user.click(tile('Cora'));
    await waitFor(() => { expect(tile('Cora')).toHaveAttribute('aria-pressed', 'true'); });
    expect(tile('Bram')).toHaveAttribute('aria-pressed', 'false');
    await user.click(step('+1'));
    await user.click(craft());
    await waitFor(() => { expect(router.url).toBe('/camp/millbrook/forge/recipes/smelt-copper?hero=h3&count=2'); });
    expect(await panel().findByRole('heading', { name: 'Smelt copper', level: 2 })).toBeInTheDocument();
    expect(game.crafted).toEqual([]);
  });

  it('disables the control with the reason when the camp cannot pay for one, and marks the cost it is short of', async () => {
    await renderCrafting(fakeCraftingGame(forgeCamp(1, 3)));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('Smelt copper takes 5 copper ore, and the camp has 3.')).toBeInTheDocument();
    expect(takesAndMakes()).toEqual(['copper ore 5, more than the camp has the camp has 3', 'copper ingots 1 room for 200 more']);
    expect(recipe().queryByText(/at once now/)).not.toBeInTheDocument();
  });

  it('disables the control with the reason when the warehouse has no room for what one makes', async () => {
    await renderCrafting(fakeCraftingGame(forgeCamp(1, 40, 200)));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('The warehouse is short of room for copper ingots: this makes 1, and it has room for 0.')).toBeInTheDocument();
  });

  it('disables the control with the reason when no hero here can craft the recipe, and offers nobody', async () => {
    await renderCrafting(fakeCraftingGame(forgeCamp(1, 40), [WREN]));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('No hero here knows smelting at level 1.')).toBeInTheDocument();
    expect(recipe().queryByRole('list', { name: 'Who crafts Smelt copper' })).not.toBeInTheDocument();
  });

  it("lists the blacksmith's recipe with what a roll won makes of one, beside the warehouse's room for it, and the blacksmith who forges it; the forge's recipe has no such line (Issue-492)", async () => {
    const SWORD = 'Forge a copper sword';
    // 198 fine copper swords in a warehouse of 200: room for two more.
    const { user, router, settle } = await renderCrafting(fakeCraftingGame(smithyCamp(20, 0, 198), [BRAM, TESS]), 'smithy');
    expect(panel().getByRole('heading', { name: "Blacksmith's", level: 2 })).toBeInTheDocument();
    expect(wordsOf(recipe(SWORD).getAllByRole('term'))).toEqual(['Takes', 'Makes', 'On a roll won']);
    expect(wordsOf(recipe(SWORD).getAllByRole('definition'))).toEqual([
      'copper ingots 5 the camp has 20 pine logs 10 the camp has 90',
      'copper swords 1 room for 200 more',
      'fine copper swords 1 in place of 1 copper sword, with room for 2 more',
    ]);
    // The blacksmith smiths; the miner smelts and does not.
    expect(wordsOf(within(recipe(SWORD).getByRole('list', { name: `Who crafts ${SWORD}` })).getAllByRole('listitem'))).toEqual(['Tess blacksmith, level 2 smithing 2']);
    await user.click(recipe(SWORD).getByRole('button', { name: 'Craft' }));
    await waitFor(() => { expect(router.url).toBe('/camp/millbrook/smithy/recipes/forge-copper-sword?hero=h4&count=1'); });

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    expect(wordsOf(recipe().getAllByRole('term'))).toEqual(['Takes', 'Makes']);
    // The blacksmith smelts too, and better than the miner, so stands first.
    expect(wordsOf(crafters().getAllByRole('listitem'))).toEqual(['Tess blacksmith, level 2 smelting 2', 'Bram miner, level 2 smelting 1']);
  });

  it('lists no recipe before the forge is built, and none at a facility that offers none', async () => {
    const { router, settle } = await renderCrafting(fakeCraftingGame(forgeCamp(0, 40)));
    expect(panel().getByRole('heading', { name: 'Forge', level: 2 })).toBeInTheDocument();
    expect(panel().queryByRole('heading', { name: 'Recipes' })).not.toBeInTheDocument();

    await router.navigateByUrl('/camp/millbrook/mine');
    await settle();
    expect(panel().getByRole('heading', { name: 'Mine', level: 2 })).toBeInTheDocument();
    expect(panel().queryByRole('heading', { name: 'Recipes' })).not.toBeInTheDocument();
  });
});
