/**
 * Closes the SQLite file a WatermelonDB adapter opened in this process. WatermelonDB's Node adapter
 * has no close, and Windows refuses to delete an open file, so a test that removes its directory
 * closes the connection through the bridge that holds it.
 */
export function closeAdapter(adapter: unknown) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bridge = require('@nozbe/watermelondb/adapters/sqlite/sqlite-node/DatabaseBridge').default as { connections: Record<number, { driver?: { database?: { instance?: { close(): void } } } }> };
  const tag = (adapter as { _tag: number })._tag;
  bridge.connections[tag]?.driver?.database?.instance?.close();
  delete bridge.connections[tag];
}
