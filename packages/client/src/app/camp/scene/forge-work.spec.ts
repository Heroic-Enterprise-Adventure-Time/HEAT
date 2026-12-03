import { atRest, atWork, fireOf, OPEN, poseOf, pressFrame, type Pump, PUMP_MS, stepPump } from './forge-work';

/** Steps the bellows through this many milliseconds in frames of 10, with the button held or not. */
function pumped(from: Pump, held: boolean, ms: number): Pump {
  let pump = from;
  for (let at = 0; at < ms; at += 10) pump = stepPump(pump, held, 10);
  return pump;
}

describe("What the forge's working scene shows of a play (Issue-499)", () => {
  it('burns the banked fire until the first press and after the end, and in a play the fire of where the heat is against the band', () => {
    expect([fireOf(false, 'below'), fireOf(false, 'in'), fireOf(false, 'above')]).toEqual(['banked', 'banked', 'banked']);
    expect([fireOf(true, 'below'), fireOf(true, 'in'), fireOf(true, 'above')]).toEqual(['cool', 'right', 'hot']);
  });

  it('stands the hero at ease outside a play, pressing while the button is held and ready while it is let go', () => {
    expect([poseOf(false, false), poseOf(false, true), poseOf(true, true), poseOf(true, false)]).toEqual(['still', 'still', 'act', 'stance']);
  });

  it('pumps the bellows while the button is held: shut in half a pump, open again in a whole one, and round again', () => {
    expect(PUMP_MS).toBeCloseTo(666.67, 2);
    const half = stepPump(OPEN, true, PUMP_MS / 2);
    expect(half).toEqual({ shut: 1, closing: true, held: true });
    const quarter = stepPump(OPEN, true, PUMP_MS / 4);
    expect(quarter.shut).toBeCloseTo(0.5);
    // On from shut, they open: three quarters of a pump is half open, going back.
    const back = stepPump(quarter, true, PUMP_MS / 2);
    expect(back.shut).toBeCloseTo(0.5);
    expect(back.closing).toBe(false);
    // A whole pump from open is open again, and the next closes.
    expect(pumped(OPEN, true, 2 * PUMP_MS).shut).toBeCloseTo(0, 1);
    expect(stepPump(stepPump(OPEN, true, PUMP_MS), true, PUMP_MS / 4).closing).toBe(true);
  });

  it('opens the bellows from where they are when the button is let go, and stands them open', () => {
    const quarter = stepPump(OPEN, true, PUMP_MS / 4);
    const letGo = stepPump(quarter, false, PUMP_MS / 8);
    expect(letGo.shut).toBeCloseTo(0.25);
    expect(letGo).toMatchObject({ closing: false, held: false });
    expect(stepPump(letGo, false, PUMP_MS)).toEqual({ shut: 0, closing: false, held: false });
    expect(stepPump(OPEN, false, 1000)).toEqual(OPEN);
  });

  it('begins a new press by closing from wherever the bellows are, though they were opening', () => {
    // Shut, then a quarter of a pump on: half open and opening. Let go a moment, and pressed again.
    const opening = stepPump(stepPump(OPEN, true, PUMP_MS / 2), true, PUMP_MS / 4);
    const letGo = stepPump(opening, false, PUMP_MS / 16);
    const again = stepPump(letGo, true, PUMP_MS / 16);
    expect(again.closing).toBe(true);
    expect(again.shut).toBeCloseTo(opening.shut);
  });

  it('shows the press by its frames, the first open and the last shut', () => {
    expect([0, 0.12, 0.13, 0.5, 0.87, 0.88, 1].map((shut) => pressFrame(shut, 5))).toEqual([0, 0, 1, 2, 3, 4, 4]);
  });

  it('shows the forge at rest with the fire banked, the bellows open and nobody at them', () => {
    expect(atRest(false)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: null });
    expect(atRest(true)).toEqual({ scene: 'forge', fire: 'banked', still: true, shut: 0, hero: null });
  });

  it("shows a craft's hero at the bellows from the page's opening, and the fire, the bellows and the pose following the play", () => {
    const half: Pump = { shut: 0.5, closing: true, held: true };
    // Before the first press, and after the end, whatever the play last said.
    expect(atWork({ playing: false, place: 'in', held: true, pump: half }, 'miner-01', false)).toEqual({ scene: 'forge', fire: 'banked', still: false, shut: 0, hero: { set: 'miner-01', pose: 'still' } });
    expect(atWork({ playing: true, place: 'above', held: true, pump: half }, 'miner-01', false)).toEqual({ scene: 'forge', fire: 'hot', still: false, shut: 0.5, hero: { set: 'miner-01', pose: 'act' } });
    expect(atWork({ playing: true, place: 'below', held: false, pump: { ...half, held: false } }, 'miner-01', false)).toEqual({ scene: 'forge', fire: 'cool', still: false, shut: 0.5, hero: { set: 'miner-01', pose: 'stance' } });
  });

  it('steps between still pictures for a player who asked for less motion: the bellows shut with the button and open without it, and nothing between (angular.md, rule 23)', () => {
    const half: Pump = { shut: 0.5, closing: true, held: true };
    expect(atWork({ playing: true, place: 'in', held: true, pump: half }, 'miner-01', true)).toEqual({ scene: 'forge', fire: 'right', still: true, shut: 1, hero: { set: 'miner-01', pose: 'act' } });
    expect(atWork({ playing: true, place: 'in', held: false, pump: half }, 'miner-01', true)).toEqual({ scene: 'forge', fire: 'right', still: true, shut: 0, hero: { set: 'miner-01', pose: 'stance' } });
  });
});
