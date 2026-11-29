import { sumBy } from "es-toolkit";

/**
 * The walk of a zod schema's checks, which a test counts its refusing cases
 * against (docs/standards/graphql.md, rule 30; typescript.md, rule 28):
 * `graphql.test.ts` for the hub's input fields and arguments, and
 * `playtest.test.ts` for the playtest function's body.
 */

/** A zod schema as the walk reads it: its own check, the checks added to it, and what an array, an object or an optional holds. */
export interface Checked {
  def: { check?: string; checks?: { _zod: { def: { check: string } } }[]; element?: Checked; shape?: Record<string, Checked>; innerType?: Checked };
}

/**
 * How many of a zod schema's checks can refuse a value: its own, as a UUID's
 * format is, each one added to it that is not a rewrite (`overwrite`, which
 * `toLowerCase` is), and those of an array's elements, an object's fields and
 * what an optional wraps. A type alone is not counted: in the hub the field's
 * GraphQL type refuses that before zod runs, and a plain route's test has its
 * own cases for what a type refuses.
 */
export function refusing(checked: Checked): number {
  const own = checked.def.check === undefined ? 0 : 1;
  const added = (checked.def.checks ?? []).filter((c) => c._zod.def.check !== "overwrite").length;
  const held = [...(checked.def.element ? [checked.def.element] : []), ...Object.values(checked.def.shape ?? {}), ...(checked.def.innerType ? [checked.def.innerType] : [])];
  return own + added + sumBy(held, refusing);
}
