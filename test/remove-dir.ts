import fs from 'node:fs';

/**
 * Removes a temp directory. Windows refuses to delete a file another handle still holds, so a test
 * ends what holds it first (the pod process, a database connection); the retries cover the moment
 * the OS takes to let go after a process exits.
 */
export const removeDir = (dir: string) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
