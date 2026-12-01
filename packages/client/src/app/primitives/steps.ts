import { clamp } from 'es-toolkit';

/** The steps an amount moves by, each way, in place of a number field (the owner, 2026-11-27, Issue-386). */
export const STEPS = [1, 10, 100] as const;

/** One stepper button: what it says, the amount it sets, and whether it would change nothing. */
export interface Step {
  readonly label: string;
  readonly to: number;
  readonly disabled: boolean;
}

/** A stepper's buttons: the ones below the amount, largest step first, and the ones above it. */
export interface Steps {
  readonly down: readonly Step[];
  readonly up: readonly Step[];
}

/**
 * An amount's stepper, `−100 −10 −1 [amount] +1 +10 +100`, as a caravan's
 * cargo and a craft's count draw it (`Stepper`). A step is clamped, never
 * refused: it goes no lower than the least and no higher than the most, so
 * an amount of 0 that steps up by 100 under a most of 40 is 40. A step that
 * would change nothing, already at its limit, is disabled.
 */
export function stepsOf(amount: number, least: number, most: number): Steps {
  const to = (delta: number) => clamp(amount + delta, least, most);
  const step = (delta: number, label: string): Step => ({ label, to: to(delta), disabled: to(delta) === amount });
  return {
    down: [...STEPS].reverse().map((n) => step(-n, `−${n}`)),
    up: STEPS.map((n) => step(n, `+${n}`)),
  };
}
