// WatermelonDB's Node driver requires 'better-sqlite3'. This package answers that name with the
// node:sqlite driver the client ships, so the pod needs no native module.
// The pod hands the database over as a file: URL (see host/index.ts), so a Windows path survives
// WatermelonDB's path prefixing; it is turned back into a path here, on every OS.
const Base = require('mera-news-client/node/sqlite-driver');
const { fileURLToPath } = require('node:url');

module.exports = class extends Base {
  constructor(path) {
    super(typeof path === 'string' && path.startsWith('file:') ? fileURLToPath(path) : path);
  }
};
