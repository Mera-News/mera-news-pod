import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
// @ts-expect-error: the site's build settings are plain JavaScript.
import config from '../site/next.config.mjs';

// Next loads a page whole when the build id it gets is not its own, so two versions never share one.
test('the build id names the version, and is the same for every build of one source', async () => {
  const { version } = JSON.parse(readFileSync(path.resolve(__dirname, '../../bundle/manifest.json'), 'utf8'));
  assert.equal(await config.generateBuildId!(), `web-${version}`);
  assert.equal(await config.generateBuildId!(), await config.generateBuildId!());
});
