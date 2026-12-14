import { setTimeout } from "node:timers/promises";

import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import * as z from "zod/mini";

import { type FormerMaterial, MATERIAL_ALIASES, warehouseCapacity } from "@heat/engine";

import { backoff } from "../conflict.js";
import { logger } from "../observability.js";
import type { Migration, MigrationContext } from "./migration.js";

/**
 * The rename of ore and timber (decision 0068, "The proving case";
 * Issue-471): the engine's `ore` became `copper-ore` and its `timber`
 * `pine-logs`, the lowest tier of each family, and every camp's holding
 * stored under an old id is moved to its new one.
 *
 * It scans the player table for `PLAYER#<id> | AT#<location>#HOLDING#ore` and
 * `#timber`, and folds each, in one transaction: the old item deleted on the
 * condition that its balance is the one read; its balance added to the item
 * under the new id, on the condition that that item's balance, or its
 * absence, is the one read; the camp's warehouse checked at the level the cap
 * was computed from; and where the sum is over that cap, which stops it, a
 * ledger entry under the migration's own cause, `fold#<pass>#<location>#<id>`,
 * saying what was lost. A pass scans each key once, so a holding the previous
 * deploy credits again under its old id after this pass folded it is folded
 * by the next pass, under the next pass's number. A transaction cancelled
 * because something moved is read again and folded again after a backoff,
 * as the hub runs a verb again (graphql.md, rule 18), up to `FOLD_ATTEMPTS`
 * times, and each fold run again is a warning in the log.
 *
 * Only a camp's holdings move. A ledger entry, a settled result, a caravan's
 * cargo, a feed item, a stored timeline and a sandbox stack's grant record
 * keep the id they were written with and are read through the engine's alias
 * (`MATERIAL_ALIASES`). The spike's `HOLDING#<material>` items, which nothing
 * has read since decision 0026, are not a camp's and are left (src/db/keys.ts).
 *
 * The items are spelled as stored, as ElectroDB wrote them (src/db/keys.ts and
 * src/db/entities.ts): a migration is never edited once merged, so it does
 * not follow a later change to the entities. The hub of the release that
 * carried it read both keys and folded the old one in every write that
 * touched it, whether or not this had run; Issue-472 removed that once
 * `prod`'s journal said this was complete, so a hub's write no longer folds
 * and a fold that moved has met a credit to the new item.
 */

const NAME = "0002-copper-ore-and-pine-logs";

/** How many times one holding's fold is read and tried again when something moved between its read and its write. */
export const FOLD_ATTEMPTS = 5;

/** Below this much time left, the pass stops at a checkpoint before its next page. */
export const PAGE_MARGIN_MS = 20_000;

/** Items scanned in one page. */
const PAGE = 100;

const OLD_HOLDING = /^AT#([^#]+)#HOLDING#([^#]+)$/;

/** Where a paused pass stopped: the scan's last key, as DynamoDB answered it. */
const Checkpoint = z.object({ PK: z.string(), SK: z.string() });

type Item = Record<string, unknown>;

const isFormer = (id: string): id is FormerMaterial => Object.hasOwn(MATERIAL_ALIASES, id);

/** An item's number attribute, absent where the item or the attribute is. */
function numberOf(item: Item | undefined, attribute: string): number | undefined {
  const value = item?.[attribute];
  return typeof value === "number" ? value : undefined;
}

/** Whether a cancelled transaction failed for something that moved, which a read and a retry answer. */
function moved(e: unknown): boolean {
  return e instanceof TransactionCanceledException && (e.CancellationReasons ?? []).some((r) => r.Code === "ConditionalCheckFailed" || r.Code === "TransactionConflict");
}

/**
 * Folds one old holding, reading it and the items it depends on again on
 * each attempt: whether it changed anything, false where the old item is gone,
 * which a hub's write of the release that read both keys folded first.
 */
async function fold(context: MigrationContext, pk: string, location: string, former: FormerMaterial): Promise<boolean> {
  const { client, tables, pass } = context;
  const table = tables.player;
  const material = MATERIAL_ALIASES[former];
  const keys = {
    old: { PK: pk, SK: `AT#${location}#HOLDING#${former}` },
    current: { PK: pk, SK: `AT#${location}#HOLDING#${material}` },
    camp: { PK: pk, SK: `AT#${location}#CAMP` },
  };
  const get = async (key: Item) => (await client.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;
  for (let attempt = 1; ; attempt++) {
    const [oldItem, currentItem, campItem] = await Promise.all([get(keys.old), get(keys.current), get(keys.camp)]);
    const old = numberOf(oldItem, "balance");
    if (oldItem === undefined || old === undefined) return false;
    const current = numberOf(currentItem, "balance");
    const warehouseLevel = numberOf(campItem, "warehouseLevel");
    const sum = (current ?? 0) + old;
    // A camp with no camp item is read at warehouse level 1, as emptyCamp in src/db/repository.ts reads it; copied, because a migration is frozen.
    const balance = Math.min(sum, warehouseCapacity(warehouseLevel ?? 1));
    const lost = sum - balance;
    const ledgerEntry = `fold#${pass}#${location}#${material}`;
    try {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Delete: { TableName: table, Key: keys.old, ConditionExpression: "#balance = :old", ExpressionAttributeNames: { "#balance": "balance" }, ExpressionAttributeValues: { ":old": old } } },
            current === undefined
              ? {
                  Put: {
                    TableName: table,
                    // The old item's attributes, as ElectroDB wrote them, under the new id.
                    Item: { ...oldItem, ...keys.current, material, balance },
                    ConditionExpression: "attribute_not_exists(PK)",
                  },
                }
              : {
                  Update: {
                    TableName: table,
                    Key: keys.current,
                    UpdateExpression: "SET #balance = :balance",
                    ConditionExpression: "#balance = :current",
                    ExpressionAttributeNames: { "#balance": "balance" },
                    ExpressionAttributeValues: { ":balance": balance, ":current": current },
                  },
                },
            {
              ConditionCheck: {
                TableName: table,
                Key: keys.camp,
                ...(warehouseLevel === undefined
                  ? { ConditionExpression: "attribute_not_exists(#level)", ExpressionAttributeNames: { "#level": "warehouseLevel" } }
                  : { ConditionExpression: "#level = :level", ExpressionAttributeNames: { "#level": "warehouseLevel" }, ExpressionAttributeValues: { ":level": warehouseLevel } }),
              },
            },
            ...(lost > 0
              ? [
                  {
                    Put: {
                      TableName: table,
                      Item: {
                        PK: pk,
                        SK: `LEDGER#${NAME}#${ledgerEntry}`,
                        playerId: pk.slice("PLAYER#".length),
                        cause: NAME,
                        entry: ledgerEntry,
                        location,
                        material,
                        delta: 0,
                        lost,
                        __edb_e__: "ledger",
                        __edb_v__: "1",
                      },
                      ConditionExpression: "attribute_not_exists(PK)",
                    },
                  },
                ]
              : []),
          ],
        }),
      );
      return true;
    } catch (e) {
      if (!moved(e) || attempt >= FOLD_ATTEMPTS) throw e;
      logger.warn("fold moved; folding again", { migration: NAME, location, material, attempt });
      await setTimeout(backoff(attempt));
    }
  }
}

export const copperOreAndPineLogs: Migration = {
  name: NAME,
  async up(context) {
    const checkpoint = context.checkpoint === undefined ? undefined : Checkpoint.parse(context.checkpoint);
    let start: Item | undefined = checkpoint;
    do {
      if (context.timeLeftMs() < PAGE_MARGIN_MS && start !== undefined) await context.pause(start);
      const page = await context.client.send(
        new ScanCommand({
          TableName: context.tables.player,
          ConsistentRead: true,
          Limit: PAGE,
          FilterExpression: "begins_with(PK, :player) AND contains(SK, :holding)",
          ExpressionAttributeValues: { ":player": "PLAYER#", ":holding": "#HOLDING#" },
          ...(start === undefined ? {} : { ExclusiveStartKey: start }),
        }),
      );
      let changed = 0;
      for (const item of page.Items ?? []) {
        const pk: unknown = item["PK"];
        const match = OLD_HOLDING.exec(String(item["SK"]));
        const [, location, former] = match ?? [];
        if (typeof pk !== "string" || location === undefined || former === undefined || !isFormer(former)) continue;
        if (await fold(context, pk, location, former)) changed++;
      }
      context.count(page.ScannedCount ?? 0, changed);
      start = page.LastEvaluatedKey;
    } while (start !== undefined);
  },
};
