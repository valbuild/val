/**
 * The example's database: tables in memory, so `pnpm dev` needs no other one.
 *
 * Kept on `globalThis`, because saving content in development makes the dev
 * server load its code again, and a database would still have its rows. They
 * are gone when the server restarts.
 */
const kept: Map<string, Map<string, unknown>> = ((
  globalThis as { valExampleTables?: Map<string, Map<string, unknown>> }
).valExampleTables ??= new Map());

export type Table<Row> = Map<string, Row>;

export function table<Row>(name: string, rows: () => [string, Row][]) {
  const found = kept.get(name) as Table<Row> | undefined;
  if (found !== undefined) return found;
  const made: Table<Row> = new Map(rows());
  kept.set(name, made);
  return made;
}

/** A page of a table's keys, in order. A real one pages in its query. */
export function pageOf(
  keys: Iterable<string>,
  { cursor, limit }: { cursor: string | null; limit: number },
) {
  const left = [...keys]
    .sort()
    .filter((key) => cursor === null || key > cursor);
  const page = left.slice(0, limit);
  return {
    keys: page,
    cursor: page.length < left.length ? page[page.length - 1] : null,
  };
}

/** The rows that are there, by key. */
export function rowsOf<Row>(from: Table<Row>, keys: string[]) {
  const found: Record<string, Row> = {};
  for (const key of keys) {
    const row = from.get(key);
    if (row !== undefined) found[key] = row;
  }
  return found;
}
