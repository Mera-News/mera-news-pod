# mera-news-pod

Mera News on your own machine. The pod keeps your news profile (the facts you give it and the topics made from them), reads the news for you on a schedule, and picks the stories that matter to your life, each with a short reason. A pick is a headline and a link to the publisher. The pod never summarises an article.

## Install

One pasted command. On macOS and Linux:

```
curl -fsSL https://mera.news/install.sh | sh
```

On Windows, in PowerShell:

```
irm https://mera.news/install.ps1 | iex
```

The page then opens and you set up your news there. Your profile and picks live in `~/.mera-news-pod` (`%USERPROFILE%\.mera-news-pod` on Windows). The app files and the store for your own sources live in `~/.mera-news` (`%LOCALAPPDATA%\Mera News` on Windows). Day 2 is the Mera News icon, or `mera-news open`. The `mera-news` command is in the app folder (`~/.mera-news/mera-news`, or `%LOCALAPPDATA%\Mera News\mera-news.cmd` on Windows) and is not added to your `PATH`, so type its full path. `mera-news status` shows whether it runs, `mera-news stop` stops it, and `mera-news uninstall` removes the app and keeps your data, printing where it is.

To connect an AI agent such as Claude Code, Codex, Gemini CLI or Cursor, add `mera-news mcp` as its MCP server. The website's Settings page, under Connect an AI agent, gives the exact line for each app. Claude Desktop takes the `mera-news.mcpb` from the [latest release](https://github.com/Mera-News/mera-news-pod/releases/latest). See [connecting a client](docs/clients.md). To run the pod from a git clone with plain Node, see [running the pod by hand](docs/self-hosting.md#running-the-pod-by-hand).

## How it works

You reach the pod through plugins: the MCP server for your AI app, the Mera News website, or one you write yourself. The installer sets up the first two.

The pod gets its news from a Mera News data server, which reads publishers' published RSS feeds. For picks made while you are away it uses an AI service you choose on the website, or any service with an OpenAI-compatible API, including one on your own machine. Without one, your assistant writes the topics and picks the news for you through the tools. Your profile stays on the machine that runs the pod. An AI service you choose sees your profile and the articles it scores.

This project is in development.

## Docs

- [Running your own pod](docs/self-hosting.md): the installer, where the news comes from, keep it running, update, back up, and running the pod by hand.
- [Connecting a client](docs/clients.md): which AI apps work, the website, the MCP plugin and its token, and setups for Claude Code, Claude Desktop and claude.ai.
- [Writing a plugin](docs/plugins.md): build your own page, tool or app on top of the pod, starting from the starter plugin.
- [The plugins in this repository](plugins/README.md): the MCP server, the website, the starter, and how to build them.
- [Privacy](docs/privacy.md): where information goes.
- [Choosing a model](docs/models.md) and [changing the prompts](docs/harness.md).
- [Limits](docs/limits.md): why a read can find nothing, and what a data server may lack.

## Licence

Copyright Mera Labs B.V.

This code is open source under the GNU Affero General Public License v3.0 (AGPL-3.0-only). See `LICENSE`.

In short: you may run it, change it, share it and sell it. If you pass it on, changed or not, you
must offer the people who get it the source code under the same licence. If you change it and let
people use your version over a network, you must offer them its source code too. Running an unchanged
copy as a service does not require that. This summary is not the licence. The `LICENSE` file is.

`LICENSE-EXCEPTIONS.md` adds permissions for closed platform components and Mera News Pod plugins.

`plugins/starter` is under MIT-0, so plugins that start from it can use any licence.

The licence does not cover the Mera News and Mera Protocol names and logos. See `TRADEMARK.md`.
To use the code without sharing your own, see `COMMERCIAL.md`.
To contribute, see `CONTRIBUTING.md`.
