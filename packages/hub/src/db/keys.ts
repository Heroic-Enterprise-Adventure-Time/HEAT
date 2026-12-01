/**
 * The key layout of the two tables (decision 0023). Terraform owns the real
 * tables; the tests create identical ones in test/setup/table.ts. Both use
 * generic key names, PK and SK, so that an item type is a sort-key prefix
 * and a new type is a new prefix, never a table change. TEMPLATES below are
 * this layout as ElectroDB reads it, and every entity in entities.ts takes its
 * keys from them (decision 0041).
 *
 * The player table, partitioned by player. Everything the owner asks for is
 * one item collection, read in one Query. Private: read only through the
 * hub, each field under the `self` scope but for the player's id; the
 * migrate function alone reads and writes it besides, and on a sandbox stack
 * the playtest grant (decisions 0067 and 0068).
 *
 *   PLAYER#<id>    | PROFILE                           the player
 *   PLAYER#<id>    | AT#<location>#CAMP                hall and warehouse levels, the counts of active and living heroes
 *   PLAYER#<id>    | AT#<location>#FACILITY#<kind>     a facility the camp builds, and its level; the hall's and the
 *                                                       warehouse's levels are on the camp's item (decision 0032)
 *   PLAYER#<id>    | AT#<location>#HOLDING#<material>  a resource balance at that location
 *   PLAYER#<id>    | HERO#<heroId>                    a hero, its location an attribute, since a caravan moves it,
 *                                                       recruitedIn, where it was recruited, which nothing changes,
 *                                                       and adventureId while it is on the open adventure
 *   PLAYER#<id>    | OPEN                              the one open adventure: its id, seed and start time
 *   PLAYER#<id>    | UNLOCK#<unlock>                   an unlock the player holds: when it was earned and the adventure
 *                                                       that earned it; written once, never deleted, no TTL (decision 0059)
 *   PLAYER#<id>    | LEDGER#<causeId>#<entry>          append-only; the cause is an adventure id, a hero id, a
 *                                                       build-<location>-<kind>-<level>, a craft-<requestId>
 *                                                       (decision 0070) or, on a sandbox stack alone,
 *                                                       grant-<requestId> (decision 0067), and the entry can exist
 *                                                       once, which is what makes settle pay and a build charge once;
 *                                                       an adventure's entries are credit#<material> at its location,
 *                                                       and a caravan's load#, deliver# and return#<material>
 *                                                       (decision 0059); a craft's are debit#<material> for what it
 *                                                       took and credit#<material> for what it made; a grant's are
 *                                                       grant#<material>;
 *                                                       a write that meets a holding under its old id (timber, ore)
 *                                                       folds it into the new one under the write's own cause, with
 *                                                       the entry fold-<entry>#<material>, and the migration that
 *                                                       renames them folds under the cause 0002-copper-ore-and-pine-logs
 *                                                       with the entry fold#<pass>#<location>#<material> (decision 0068)
 *   PLAYER#<id>    | GRANT#<requestId>                 on a sandbox stack alone, a grant applied: its location and the
 *                                                       resources it asked for, none for a fill; written once, so a
 *                                                       request id is one grant, whatever it credited (decision 0067)
 *   PLAYER#<id>    | CRAFT#<requestId>                 a craft: its location, recipe, hero and count, what it made and
 *                                                       when; written once, in the craft's own transaction, so a request
 *                                                       id is one craft and a repeat is answered from it (decision 0070)
 *
 *   MIGRATIONS     | MIGRATION#<name>                  no player's: the journal of data migrations, one item per migration in
 *                                                       packages/hub/src/migrations/list.ts, which the migrate function alone
 *                                                       reads and writes; the versions that first and last ran it, its passes
 *                                                       with what each scanned and changed, a checkpoint, and when it was
 *                                                       completed (decision 0068). A migration that scans this table skips it
 *
 * The keys and their reasons are decision 0026; an unlock's are decision 0059. The spike's HOLDING#<material>
 * items in dev and prod are no longer read and are left in place.
 *
 * The location table, partitioned by location, and by adventure for the one
 * record settle looks up by id. Public: what every player may see, but for an
 * owner id stored for the hub's own checks, which no field serves without a
 * scope (decision 0043).
 *
 *   ADVENTURE#<id> | RECORD                         status, the player's id, seed, location, job, the frozen snapshot,
 *                                                   the version that issued it, start time, a caravan's destination,
 *                                                   cargo and heroes who stay; at settlement the result
 *   LOCATION#<id>  | SEEN#<heroId>                  a hero seen there: public fields only, no owner, and
 *                                                   expiresAt, the table's TTL attribute (decision 0029)
 *   LOCATION#<id>  | DONE#<settledAt>#<adventureId> an adventure completed there: public fields only, no owner, and
 *                                                   expiresAt; settledAt is ISO 8601 in UTC, so the keys sort in
 *                                                   time order (decision 0050)
 *   LOCATION#<id>  | FACILITY#..., CONTRIB#...      kept for step 5's shared facilities, which are not designed
 *
 * The location table's one index, GSI1, with generic key names as the table's
 * own are. It is sparse: only an item that carries both attributes is in it.
 *
 *   JOB#<jobId>    | <settledAt>                    the adventure record, from settlement on, so a job's replays
 *                                                   are read newest first; an open or discarded record carries
 *                                                   neither attribute (decision 0050)
 */
export const KEY = { pk: "PK", sk: "SK" } as const;

/** The location table's index and its key attributes, as Terraform and the tests' table name them. */
export const GSI1 = { name: "GSI1", pk: "GSI1PK", sk: "GSI1SK" } as const;

/** The version every entity is at, which ElectroDB writes on an item as `__edb_v__`. */
export const ITEM_VERSION = "1";

export const TEMPLATES = {
  player: "PLAYER#${playerId}",
  profilePk: "PLAYER#${id}",
  profile: "PROFILE",
  camp: "AT#${location}#CAMP",
  facility: "AT#${location}#FACILITY#${kind}",
  holding: "AT#${location}#HOLDING#${material}",
  hero: "HERO#${id}",
  open: "OPEN",
  unlock: "UNLOCK#${unlock}",
  ledger: "LEDGER#${cause}#${entry}",
  grant: "GRANT#${requestId}",
  craft: "CRAFT#${requestId}",
  migrationsPk: "MIGRATIONS",
  migration: "MIGRATION#${name}",
  adventurePk: "ADVENTURE#${adventureId}",
  adventure: "RECORD",
  locationPk: "LOCATION#${location}",
  sighting: "SEEN#${heroId}",
  recent: "DONE#${settledAt}#${adventureId}",
  replaysPk: "JOB#${replayOf}",
  replays: "${settledAt}",
} as const;
