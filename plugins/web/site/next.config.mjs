import { readFileSync } from 'node:fs';

// A static export: the web plugin serves these files itself, and no Next.js server runs.
/** @type {import('next').NextConfig} */
export default {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // The same for every build of one source (the plugin folder commits the files and a test compares a fresh
  // build), and another for every version: a tab of an older one then loads the new site whole, never mixing the two.
  generateBuildId: async () => `web-${JSON.parse(readFileSync(new URL('../../bundle/manifest.json', import.meta.url), 'utf8')).version}`,
  // No instruction files for coding tools in this repository.
  agentRules: false,
  poweredByHeader: false,
  reactStrictMode: true,
};
