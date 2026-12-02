import { screen, waitFor, within } from '@testing-library/angular/zoneless';

import { REDUCED_MOTION } from '../reduced-motion';
import { BRAM, fakeCraftingGame, forgeCamp, renderCrafting, smithyCamp, TESS } from '../testing/crafting-camp';
import { fakeWorkScene } from '../testing/fake-camp-scene';
import { CAMP_SCENE_FACTORY, WORK_SCENE_FACTORY } from './camp';

/** A camp scene that draws nothing, and counts how many of it were made and how many stand. */
function countedCampScene() {
  const fake = {
    made: 0,
    standing: 0,
    factory: () => {
      fake.made++;
      fake.standing++;
      return Promise.resolve({
        setHeroes: () => undefined,
        setLevels: () => undefined,
        destroy: () => {
          fake.standing--;
        },
      });
    },
  };
  return fake;
}

/**
 * Opens an address under Millbrook's camp with both kinds of scene counted:
 * the camp's, and the working scenes, by the facility whose each is. The
 * forge is at the level given, and `smithy` builds the blacksmith's beside
 * it; `failing` is a working scene whose art does not load.
 */
async function open(path: string, { forge: level = 1, smithy = false, lessMotion = false, failing = null as Error | null } = {}) {
  const camp = countedCampScene();
  const work = fakeWorkScene();
  const game = smithy ? fakeCraftingGame(smithyCamp(20), [BRAM, TESS]) : fakeCraftingGame(forgeCamp(level, 40));
  const view = await renderCrafting(game, path, [
    { provide: CAMP_SCENE_FACTORY, useValue: camp.factory },
    { provide: WORK_SCENE_FACTORY, useValue: failing ? () => Promise.reject(failing) : work.factory },
    { provide: REDUCED_MOTION, useValue: () => lessMotion },
  ]);
  return { ...view, camp, work };
}

describe("The stage while the forge's panel is open (Issue-499)", () => {
  it("shows the forge's working scene in place of the camp's, at rest: the fire banked, the bellows open, nobody at them, and no control over it", async () => {
    const { camp, work } = await open('forge');
    await waitFor(() => { expect(work.standing).toEqual(['forge']); });
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: null });
    expect(camp.made).toBe(0);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
  });

  it("shows the camp again when the player leaves the forge, and the forge again when they come back, one scene standing at a time", async () => {
    const { camp, work, router, settle } = await open('forge');
    await waitFor(() => { expect(work.standing).toEqual(['forge']); });

    await router.navigateByUrl('/camp/millbrook/warehouse');
    await settle();
    await waitFor(() => { expect([camp.standing, work.standing]).toEqual([1, []]); });

    // Another of the camp's panels is the same camp: no scene is made for it.
    await router.navigateByUrl('/camp/millbrook/heroes-hall');
    await settle();
    expect([camp.made, camp.standing, work.standing]).toEqual([1, 1, []]);

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    await waitFor(() => { expect([camp.standing, work.standing]).toEqual([0, ['forge']]); });
  });

  it("keeps the one scene from the forge's panel into a recipe's game and back, with the craft's hero at the bellows while the game is open", async () => {
    const { work, router, settle } = await open('forge');
    await waitFor(() => { expect(work.standing).toEqual(['forge']); });

    await router.navigateByUrl('/camp/millbrook/forge/recipes/smelt-copper?hero=h3&count=1');
    await settle();
    await waitFor(() => { expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } }); });
    expect(screen.getByRole('group', { name: 'Smelting' })).toBeInTheDocument();

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    await waitFor(() => { expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: null }); });
    expect(work.made).toEqual(['forge']);
  });

  it("keeps the camp on the stage when the forge's art does not load, and reports the failure as the page's own error", async () => {
    const failure = new Error('no art');
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    try {
      const { camp, work, router, settle } = await open('warehouse', { failing: failure });
      await waitFor(() => { expect(camp.standing).toBe(1); });

      await router.navigateByUrl('/camp/millbrook/forge');
      await settle();
      await waitFor(() => { expect(reported).toHaveBeenCalledWith(failure); });
      expect([camp.standing, work.standing]).toEqual([1, []]);
      // The game can still be opened and crafted: there is no scale to place, and the readings say where the heat is.
      await router.navigateByUrl('/camp/millbrook/forge/recipes/smelt-copper?hero=h3&count=1');
      await settle();
      const smelting = within(screen.getByRole('group', { name: 'Smelting' }));
      expect(smelting.queryByRole('meter', { name: 'Heat' })).not.toBeInTheDocument();
      expect(smelting.getByRole('meter', { name: 'Time in the band' })).toBeInTheDocument();
      expect(smelting.getByRole('button', { name: 'Heat' })).toBeEnabled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows the camp for a forge not yet built, which has no fire to bank', async () => {
    const { camp, work } = await open('forge', { forge: 0 });
    await waitFor(() => { expect(camp.standing).toBe(1); });
    expect(work.made).toEqual([]);
  });

  it('shows the forge at rest as still pictures for a player who asked for less motion (angular.md, rule 23)', async () => {
    const { work } = await open('forge', { lessMotion: true });
    await waitFor(() => { expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire: 'banked', still: true, shut: 0, hero: null }); });
  });
});

describe("The stage while the blacksmith's panel is open (Issue-506)", () => {
  /** The smithy with nobody at it. */
  const AT_REST = { scene: 'smithy', still: false, piece: null, hero: null, sparks: null };
  /** "Forge a copper sword" for Tess, the blacksmith, and one sword. */
  const SWORD = '/camp/millbrook/smithy/recipes/forge-copper-sword?hero=h4&count=1';

  it("shows the smithy's working scene in place of the camp's, at rest: the anvil bare, nobody at it, and no control over it", async () => {
    const { camp, work } = await open('smithy', { smithy: true });
    await waitFor(() => { expect(work.standing).toEqual(['smithy']); });
    expect(work.shown.at(-1)).toEqual(AT_REST);
    expect(camp.made).toBe(0);
    expect(screen.queryByRole('group', { name: 'Smithing' })).not.toBeInTheDocument();
  });

  it("changes the forge's scene for the smithy's, and back, when the player goes from one panel to the other: one scene standing at a time, and the one that stands shown its own at rest", async () => {
    const { camp, work, router, settle } = await open('forge', { smithy: true });
    await waitFor(() => { expect(work.standing).toEqual(['forge']); });

    await router.navigateByUrl('/camp/millbrook/smithy');
    await settle();
    await waitFor(() => { expect(work.standing).toEqual(['smithy']); });
    expect(work.shown.at(-1)).toEqual(AT_REST);

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    await waitFor(() => { expect(work.standing).toEqual(['forge']); });
    expect(work.shown.at(-1)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: null });
    expect(work.made).toEqual(['forge', 'smithy', 'forge']);
    expect(camp.made).toBe(0);
  });

  it("keeps the one scene from the blacksmith's panel into a recipe's game and back, with the craft's hero at the anvil and the piece on it while the game is open", async () => {
    const { work, router, settle } = await open('smithy', { smithy: true });
    await waitFor(() => { expect(work.standing).toEqual(['smithy']); });

    await router.navigateByUrl(SWORD);
    await settle();
    // Tess stands at ease, with no hammer in her hand until the first press, and the piece lies as it was laid.
    await waitFor(() => { expect(work.shown.at(-1)).toEqual({ scene: 'smithy', still: false, piece: 0, hero: { set: 'blacksmith-01', hammer: null }, sparks: null }); });
    expect(screen.getByRole('group', { name: 'Smithing' })).toBeInTheDocument();

    await router.navigateByUrl('/camp/millbrook/smithy');
    await settle();
    await waitFor(() => { expect(work.shown.at(-1)).toEqual(AT_REST); });
    expect(work.made).toEqual(['smithy']);
  });

  it("keeps the camp on the stage when the smithy's art does not load: the game can still be opened and played, with no bar to place and the readings saying how each blow landed", async () => {
    const failure = new Error('no art');
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    try {
      const { camp, work, router, settle } = await open('warehouse', { smithy: true, failing: failure });
      await waitFor(() => { expect(camp.standing).toBe(1); });

      await router.navigateByUrl(SWORD);
      await settle();
      await waitFor(() => { expect(reported).toHaveBeenCalledWith(failure); });
      expect([camp.standing, work.standing]).toEqual([1, []]);
      const smithing = within(screen.getByRole('group', { name: 'Smithing' }));
      expect(smithing.queryByRole('meter', { name: 'Hammer' })).not.toBeInTheDocument();
      expect(smithing.getByRole('meter', { name: 'Score' })).toBeInTheDocument();
      expect(smithing.getByRole('button', { name: 'Strike' })).toBeEnabled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows the camp for a blacksmith's not yet built, which has no anvil to stand at", async () => {
    const { camp, work } = await open('smithy');
    await waitFor(() => { expect(camp.standing).toBe(1); });
    expect(work.made).toEqual([]);
  });

  it('shows the smithy at rest as still pictures for a player who asked for less motion (angular.md, rule 23)', async () => {
    const { work } = await open('smithy', { smithy: true, lessMotion: true });
    await waitFor(() => { expect(work.shown.at(-1)).toEqual({ ...AT_REST, still: true }); });
  });
});
