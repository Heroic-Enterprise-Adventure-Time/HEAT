import { screen, waitFor } from '@testing-library/angular/zoneless';

import { REDUCED_MOTION } from '../reduced-motion';
import { fakeCraftingGame, forgeCamp, renderCrafting } from '../testing/crafting-camp';
import { fakeForgeScene } from '../testing/fake-camp-scene';
import { CAMP_SCENE_FACTORY, FORGE_SCENE_FACTORY } from './camp';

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

/** Opens an address under Millbrook's camp, its forge at the level given, with both scenes counted. */
async function open(path: string, { forge: level = 1, lessMotion = false } = {}) {
  const camp = countedCampScene();
  const forge = fakeForgeScene();
  const view = await renderCrafting(fakeCraftingGame(forgeCamp(level, 40)), path, [
    { provide: CAMP_SCENE_FACTORY, useValue: camp.factory },
    { provide: FORGE_SCENE_FACTORY, useValue: forge.factory },
    { provide: REDUCED_MOTION, useValue: () => lessMotion },
  ]);
  return { ...view, camp, forge };
}

describe("The stage while the forge's panel is open (Issue-499)", () => {
  it("shows the forge's working scene in place of the camp's, at rest: the fire banked, the bellows open, nobody at them, and no control over it", async () => {
    const { camp, forge } = await open('forge');
    await waitFor(() => { expect(forge.standing).toBe(1); });
    expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: null });
    expect(camp.made).toBe(0);
    expect(screen.queryByRole('group', { name: 'Smelting' })).not.toBeInTheDocument();
  });

  it("shows the camp again when the player leaves the forge, and the forge again when they come back, one scene standing at a time", async () => {
    const { camp, forge, router, settle } = await open('forge');
    await waitFor(() => { expect(forge.standing).toBe(1); });

    await router.navigateByUrl('/camp/millbrook/warehouse');
    await settle();
    await waitFor(() => { expect([camp.standing, forge.standing]).toEqual([1, 0]); });

    // Another of the camp's panels is the same camp: no scene is made for it.
    await router.navigateByUrl('/camp/millbrook/heroes-hall');
    await settle();
    expect([camp.made, camp.standing, forge.standing]).toEqual([1, 1, 0]);

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    await waitFor(() => { expect([camp.standing, forge.standing]).toEqual([0, 1]); });
  });

  it("keeps the one scene from the forge's panel into a recipe's game and back, with the craft's hero at the bellows while the game is open", async () => {
    const { forge, router, settle } = await open('forge');
    await waitFor(() => { expect(forge.standing).toBe(1); });

    await router.navigateByUrl('/camp/millbrook/forge/recipes/smelt-copper?hero=h3&count=1');
    await settle();
    await waitFor(() => { expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } }); });
    expect(screen.getByRole('group', { name: 'Smelting' })).toBeInTheDocument();

    await router.navigateByUrl('/camp/millbrook/forge');
    await settle();
    await waitFor(() => { expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: false, shut: 0, hero: null }); });
    expect(forge.standing).toBe(1);
  });

  it('shows the camp for a forge not yet built, which has no fire to bank', async () => {
    const { camp, forge } = await open('forge', { forge: 0 });
    await waitFor(() => { expect(camp.standing).toBe(1); });
    expect(forge.standing).toBe(0);
  });

  it('shows the forge at rest as still pictures for a player who asked for less motion (angular.md, rule 23)', async () => {
    const { forge } = await open('forge', { lessMotion: true });
    await waitFor(() => { expect(forge.shown.at(-1)).toEqual({ fire: 'banked', still: true, shut: 0, hero: null }); });
  });
});
