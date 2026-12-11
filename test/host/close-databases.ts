/**
 * Closes every SQLite connection WatermelonDB opened in this process since this module loaded.
 * WatermelonDB's Node adapter has no close, and on a new or older file it opens the file twice
 * (initialize finds no schema, then setUpWithSchema or setUpWithMigrations opens it again) and
 * keeps only the second. Windows refuses to delete an open file, so a test that removes its
 * directory closes them all first. Every connection runs a pragma when it opens, which records it.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Driver = require('better-sqlite3') as { prototype: { pragma(...a: unknown[]): unknown } };
type Connection = { open: boolean; close(): void };
const opened = new Set<Connection>();
const pragma = Driver.prototype.pragma;
Driver.prototype.pragma = function (this: Connection, ...args: unknown[]) {
  opened.add(this);
  return pragma.apply(this, args);
};

export function closeDatabases() {
  opened.forEach((c) => c.open && c.close());
  opened.clear();
}
