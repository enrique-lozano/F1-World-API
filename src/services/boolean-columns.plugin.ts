import type { Database } from 'better-sqlite3';
import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow
} from 'kysely';

/** Calculated fields (not a column of the schema) that are also booleans */
const COMPUTED_BOOLEAN_KEYS = ['sharedCar'];

/**
 * Names of the columns declared as `BOOLEAN` in the schema (SQLite has no boolean type: they are stored as `0` / `1`),
 * plus the calculated boolean fields
 */
export function getBooleanKeys(database: Database): Set<string> {
  const columns = database
    .prepare(
      `SELECT DISTINCT p.name FROM sqlite_master m, pragma_table_info(m.name) p
       WHERE m.type = 'table' AND upper(p.type) = 'BOOLEAN'`
    )
    .all() as { name: string }[];

  return new Set([...columns.map((c) => c.name), ...COMPUTED_BOOLEAN_KEYS]);
}

function convert(value: unknown, keys: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((v) => convert(v, keys));
  if (value === null || typeof value !== 'object') return value;

  const row = value as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    const v = row[key];
    row[key] =
      keys.has(key) && (v === 0 || v === 1) ? v === 1 : convert(v, keys);
  }
  return row;
}

/**
 * Turns the `0` / `1` of the boolean columns into `true` / `false` in the results (including the nested JSON objects).
 * It must go after `ParseJSONResultsPlugin`, so the nested objects are already parsed.
 */
export class BooleanColumnsPlugin implements KyselyPlugin {
  constructor(private readonly keys: Set<string>) {}

  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    return args.node;
  }

  async transformResult(
    args: PluginTransformResultArgs
  ): Promise<QueryResult<UnknownRow>> {
    return {
      ...args.result,
      rows: args.result.rows.map((r) => convert(r, this.keys)) as UnknownRow[]
    };
  }
}
