# Plugins

Plugins for [mera-news-pod](../README.md), one package each in this folder. A plugin is how you reach your pod: it gets the pod's profile, suggestion and reading services and opens whatever connection it serves.

Plugins run inside the pod process with the pod's access to your profile, so only run plugins you trust.

This project is in development.

## Mera News in your AI app

[`mera-news`](mera-news) is Mera News for AI apps: it starts a pod while the app is
open and adds the MCP tools and the website. The news comes from Mera News, with a key from Mera
Labs, or from a news server you run, with no key from Mera Labs: put its address in the "News server
address" setting. Install steps for each app are in its README.

| Status | Apps |
|---|---|
| Tested by Mera Labs | Claude Desktop (Chat tab), Claude Code |
| Not supported | ChatGPT: it needs a public HTTPS connector that signs in with OAuth, and the pod runs on your computer with a token |
| Built, not tested by Mera Labs | Grok Build, Codex, OpenClaw. Reports are welcome as issues. |

Other MCP clients can use the stdio bridge or Streamable HTTP with the token, see [`mcp`](mcp).
To run your own news server, see the data server's
[self-hosting guide](https://github.com/Mera-News/mera-news-data-server/blob/main/docs/self-host.md); to run
the pod by hand too, see the pod's
[self-hosting guide](../docs/self-hosting.md).

## Packages

- [`mcp`](mcp): an MCP server, so an AI app can set up your profile and ask for new picks. Setup is in the pod's [connecting a client](../docs/clients.md).
- [`web`](web): the Mera News website, served by your pod on `127.0.0.1`. It opens from a one-time link.
- [`hosted`](hosted): the Mera News server for Claude at `mcp.mera.news`: three read-only news tools, signed in with a news key, no searches or sign-ins stored. [`mera-news-remote`](mera-news-remote) is the plugin that connects to it.
- [`bundle`](bundle): builds the files in `mera-news/server/` and the `mera-news.mcpb` extension.
- [`starter`](starter): a local page and three JSON routes for your picks. Copy it to start your own plugin; the pod's [plugin guide](../docs/plugins.md) explains what a plugin gets.

To build and test them: `npm install` at the root of the repository, which builds the pod they run in, then in this folder `npm ci`, `npm run build`, `npm run typecheck` and `npm test`. After a change to the pod, run `npm run build` at the root again.

## Community plugins

Plugins other people keep in their own repositories. They are not reviewed by Mera Labs; only run plugins you trust. To add yours, see [submitting a plugin](../CONTRIBUTING.md#submitting-a-plugin).

None yet.

## Licence

The same as the pod's, AGPL-3.0-only, see [`LICENSE`](../LICENSE). [`starter`](starter) is under MIT-0, so plugins that start from it can use any licence.
