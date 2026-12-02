import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { CustomAttributeType, Entity, type EntityItem, Service } from "electrodb";

import { ADVENTURE_OUTCOMES, type AdventureSnapshot, CRAFT_TIERS, FACILITY_KINDS, MATERIALS, type Reward, type StageResult, STORED_MATERIALS, UNIT_TYPES, UNLOCK_IDS } from "@heat/engine";

import type { RecentAdventure, RecentHero } from "../recent.js";
import type { Sighting } from "../seen.js";
import type { Tables } from "./client.js";
import { GSI1, ITEM_VERSION, KEY, TEMPLATES } from "./keys.js";
import type { AdventureRecord, Caravan, CraftRecord, EarnedUnlock, Hero, OpenAdventure, Player, SettledResult } from "./repository.js";
import { ADVENTURE_STATUSES, HERO_STATUSES } from "./statuses.js";

/**
 * The items the repository reads and writes, as ElectroDB entities (decision
 * 0041). Each key template is its line in keys.ts, `casing: "none"` because
 * ElectroDB lowercases a key by default.
 *
 * ElectroDB writes the composite attributes of a key on the item as well as
 * in it, and its identifiers `__edb_e__` and `__edb_v__`, so a player-table
 * item gains `playerId`. A sighting's composites are its location and hero,
 * so it still holds no owner (decision 0029), and a feed item's are its
 * location, the time it settled and the adventure, so neither does it
 * (decision 0050).
 *
 * `required` is enforced on a write and not on a read. An item written before
 * some of these attributes existed may lack them, which the repository says
 * where it reads them (decision 0042).
 */

const service = "heat";
const version = ITEM_VERSION;

const playerId = { type: "string", required: true } as const;
const playerPk = { field: KEY.pk, composite: ["playerId"], template: TEMPLATES.player, casing: "none" } as const;
const text = { type: "string", required: true } as const;
const count = { type: "number", required: true } as const;

/** One service over the two tables: each entity names its own, and only a collection insists on one table. */
export function createService(client: DynamoDBDocumentClient, tables: Tables) {
  const onPlayer = { client, table: tables.player };
  const onLocation = { client, table: tables.location };
  const profile = new Entity(
    {
      model: { entity: "profile", service, version },
      attributes: { id: text, name: text },
      indexes: {
        primary: {
          pk: { field: KEY.pk, composite: ["id"], template: TEMPLATES.profilePk, casing: "none" },
          sk: { field: KEY.sk, composite: [], template: TEMPLATES.profile, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  const camp = new Entity(
    {
      model: { entity: "camp", service, version },
      attributes: { playerId, location: text, hallLevel: count, warehouseLevel: count, activeHeroes: count, livingHeroes: count },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["location"], template: TEMPLATES.camp, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  const facility = new Entity(
    {
      model: { entity: "facility", service, version },
      attributes: { playerId, location: text, kind: { type: FACILITY_KINDS, required: true }, level: count },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["location", "kind"], template: TEMPLATES.facility, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  const hero = new Entity(
    {
      model: { entity: "hero", service, version },
      attributes: {
        playerId,
        id: text,
        location: text,
        // Absent on a hero recruited before Issue-354, which the repository reads as its location.
        recruitedIn: { type: "string" },
        unitType: { type: UNIT_TYPES, required: true },
        spriteSet: text,
        name: text,
        recruitedAt: text,
        level: count,
        xp: count,
        picks: { type: "list", items: { type: "string" }, required: true },
        status: { type: HERO_STATUSES, required: true },
        retiredAt: { type: "string" },
        adventureId: { type: "string" },
      },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["id"], template: TEMPLATES.hero, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  /**
   * A resource's balance at a camp. Its material is any id a resource is
   * stored under, the old ones included, so that a write can fold an old
   * item into the new one by its key (decision 0068); the repository reads
   * an old id with its new one. Issue-472 narrows it to today's ids.
   */
  const holding = new Entity(
    {
      model: { entity: "holding", service, version },
      attributes: { playerId, location: text, material: { type: STORED_MATERIALS, required: true }, balance: count },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["location", "material"], template: TEMPLATES.holding, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  const open = new Entity(
    {
      model: { entity: "open", service, version },
      attributes: { playerId, adventureId: text, seed: text, startedAt: text },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: [], template: TEMPLATES.open, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  /**
   * An unlock the player holds (decision 0059). Settlement writes it with every
   * attribute set only if absent, so the first grant's time and adventure stay.
   */
  const unlock = new Entity(
    {
      model: { entity: "unlock", service, version },
      attributes: { playerId, unlock: { type: UNLOCK_IDS, required: true }, earnedAt: text, adventureId: text },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["unlock"], template: TEMPLATES.unlock, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  const ledger = new Entity(
    {
      model: { entity: "ledger", service, version },
      attributes: {
        playerId,
        cause: text,
        entry: text,
        location: text,
        material: { type: MATERIALS, required: true },
        delta: count,
        lost: { type: "number" },
      },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["cause", "entry"], template: TEMPLATES.ledger, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  /**
   * A sandbox stack's grant applied (decision 0067): where, and what it asked
   * for, stored whole as the feed's credits are; none for a fill. It is the
   * grant's own record, written first in its transaction, so that a request id
   * is one grant even when the cap left nothing to credit, and a reuse with
   * other input is told from a repeat.
   */
  const grant = new Entity(
    {
      model: { entity: "grant", service, version },
      attributes: {
        playerId,
        requestId: text,
        location: text,
        resources: { type: CustomAttributeType<Reward[]>("any") },
        grantedAt: text,
      },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["requestId"], template: TEMPLATES.grant, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  /**
   * A craft (decision 0070): where, which recipe, by which hero, how many, and
   * what it made, stored whole as a grant's resources are. It is the craft's
   * own record, written first in its transaction, so that a request id is one
   * craft, a repeat is answered from it, and a reuse with other input is told
   * from a repeat. The recipe is the id as written: a later deploy may not
   * know it. Since Issue-491 it holds the tier of the play and what the rolls
   * added and lost; a craft made before that holds none of the three. Since
   * Issue-492 it holds what was made as the recipe's upgraded output, where
   * any was.
   */
  const craft = new Entity(
    {
      model: { entity: "craft", service, version },
      attributes: {
        playerId,
        requestId: text,
        location: text,
        recipe: text,
        heroId: text,
        count,
        made: { type: CustomAttributeType<Reward>("any"), required: true },
        upgraded: { type: CustomAttributeType<Reward>("any") },
        madeAt: text,
        tier: { type: CRAFT_TIERS, required: true },
        bonus: count,
        lost: count,
      },
      indexes: {
        primary: {
          pk: playerPk,
          sk: { field: KEY.sk, composite: ["requestId"], template: TEMPLATES.craft, casing: "none" },
        },
      },
    },
    onPlayer,
  );
  /**
   * The snapshot and the result are stored whole, typed from the engine's and
   * the settlement's own types: a `map` would state them a second time, and
   * drops a nested field it does not declare, on a write and on a read.
   *
   * `replays` is the record in GSI1 (decision 0050), keyed from two
   * attributes that only settlement sets, so that an open or discarded record
   * carries neither key. ElectroDB writes each key of an index as soon as a
   * write holds that key's composites: keyed on `jobId`, a record being
   * started would carry GSI1PK from its first write. And the library's own
   * device for a sparse index, a `condition` callback, refuses that first
   * write, because a write that names one of such an index's composites must
   * name them all, and a record being started has no end. Hence `replayOf`,
   * the job once more, set with `settledAt` and hidden, so no read answers
   * it. ElectroDB 3.9.3, both tried on 2026-11-11 (decision 0053);
   * test/replays.test.ts holds the keys on the items as stored.
   */
  const adventure = new Entity(
    {
      model: { entity: "adventure", service, version },
      attributes: {
        adventureId: text,
        playerId,
        seed: text,
        location: text,
        jobId: text,
        snapshot: { type: CustomAttributeType<AdventureSnapshot>("any"), required: true },
        version: text,
        startedAt: text,
        status: { type: ADVENTURE_STATUSES, required: true },
        caravan: { type: CustomAttributeType<Caravan>("any") },
        result: { type: CustomAttributeType<SettledResult>("any") },
        settledAt: { type: "string" },
        discardedAt: { type: "string" },
        replayOf: { type: "string", hidden: true },
      },
      indexes: {
        primary: {
          pk: { field: KEY.pk, composite: ["adventureId"], template: TEMPLATES.adventurePk, casing: "none" },
          sk: { field: KEY.sk, composite: [], template: TEMPLATES.adventure, casing: "none" },
        },
        replays: {
          index: GSI1.name,
          pk: { field: GSI1.pk, composite: ["replayOf"], template: TEMPLATES.replaysPk, casing: "none" },
          sk: { field: GSI1.sk, composite: ["settledAt"], template: TEMPLATES.replays, casing: "none" },
        },
      },
    },
    onLocation,
  );
  const sighting = new Entity(
    {
      model: { entity: "sighting", service, version },
      attributes: {
        location: text,
        heroId: text,
        name: text,
        unitType: { type: UNIT_TYPES, required: true },
        spriteSet: text,
        level: count,
        seenAt: text,
        expiresAt: count,
      },
      indexes: {
        primary: {
          pk: { field: KEY.pk, composite: ["location"], template: TEMPLATES.locationPk, casing: "none" },
          sk: { field: KEY.sk, composite: ["heroId"], template: TEMPLATES.sighting, casing: "none" },
        },
      },
    },
    onLocation,
  );
  /**
   * A settled adventure in its location's feed (decision 0050). The stages, the
   * credits and the party are stored whole, as the record's result is: each is
   * a list typed from its own type.
   */
  const recent = new Entity(
    {
      model: { entity: "recent", service, version },
      attributes: {
        location: text,
        settledAt: text,
        adventureId: text,
        jobId: text,
        outcome: { type: ADVENTURE_OUTCOMES, required: true },
        stages: { type: CustomAttributeType<StageResult[]>("any"), required: true },
        credited: { type: CustomAttributeType<Reward[]>("any"), required: true },
        party: { type: CustomAttributeType<RecentHero[]>("any"), required: true },
        expiresAt: count,
      },
      indexes: {
        primary: {
          pk: { field: KEY.pk, composite: ["location"], template: TEMPLATES.locationPk, casing: "none" },
          sk: { field: KEY.sk, composite: ["settledAt", "adventureId"], template: TEMPLATES.recent, casing: "none" },
        },
      },
    },
    onLocation,
  );
  return new Service({ adventure, camp, craft, facility, grant, hero, holding, ledger, open, profile, recent, sighting, unlock }, { client });
}

export type HeatService = ReturnType<typeof createService>;

/**
 * ElectroDB drops an attribute its entity does not declare, without an error,
 * so a field added to a type written whole is an error here instead of a field
 * never stored. `never` is the only thing each line accepts.
 */
type NothingUndeclared<Undeclared extends never> = Undeclared;
export type EntitiesCoverTheirItems = [
  NothingUndeclared<Exclude<keyof AdventureRecord, keyof EntityItem<HeatService["entities"]["adventure"]>>>,
  NothingUndeclared<Exclude<keyof CraftRecord, keyof EntityItem<HeatService["entities"]["craft"]>>>,
  NothingUndeclared<Exclude<keyof Hero, keyof EntityItem<HeatService["entities"]["hero"]>>>,
  NothingUndeclared<Exclude<keyof OpenAdventure, keyof EntityItem<HeatService["entities"]["open"]>>>,
  NothingUndeclared<Exclude<keyof Player, keyof EntityItem<HeatService["entities"]["profile"]>>>,
  NothingUndeclared<Exclude<keyof RecentAdventure, keyof EntityItem<HeatService["entities"]["recent"]>>>,
  NothingUndeclared<Exclude<keyof Sighting, keyof EntityItem<HeatService["entities"]["sighting"]>>>,
  NothingUndeclared<Exclude<keyof EarnedUnlock, keyof EntityItem<HeatService["entities"]["unlock"]>>>,
];
