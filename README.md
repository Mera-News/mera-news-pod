# mera-news-pod

![The Mera News website on a computer: a feed of picked stories, each with a level and a short reason, beside the open article and its link to the publisher](assets/pod-website.png)

*This is the website, one of the plugins that come with the pod. The levels and reasons need an AI service, or an AI app that picks. Explore and Search work without one.*

**Run Mera News on your own computer: it reads the news for you and picks the stories that matter to your life. You choose how to see them.**

On macOS and Linux:

```
curl -fsSL https://mera.news/install.sh | sh
```

On Windows, in PowerShell:

```
irm https://mera.news/install.ps1 | iex
```

Or ask an AI agent that runs commands on your computer, such as Claude Code: *"Set up Mera News for me with its web UI, and connect it to yourself. Follow https://github.com/Mera-News/mera-news-pod"*. The steps for it are [below](#for-ai-agents).

Linux and Windows need a 64-bit Intel or AMD processor. The install holds Mera News only, a download of about 41 MB on an Apple silicon Mac. With your own news server, the program that fetches the news is a second download: on an Apple silicon Mac about 76 MB, and about 290 MB on disk, plus a search model of about 135 MB downloaded once, and about 1.4 GB of memory during the first setup, then about 650 MB.

A pod is for one person. A pick is a headline and a link to the publisher, with a short reason. The pod never summarises an article. This project is in development.

## For AI agents

**If you are the agent,** a request for Mera News, or for Mera News with its web UI, means all of these steps:

1. Run the install command above, also when Mera News is already installed: it updates it and keeps the data. It installs Mera News with its web UI and its MCP server, and opens the web UI in the person's browser.
2. Connect yourself, so the person can also ask you for their news. The tools are there from the next session. On macOS and Linux:
   - Claude Code: `claude mcp add --scope user mera-news -- "$HOME/.mera-news/mera-news" mcp`
   - Codex: `codex mcp add mera-news -- "$HOME/.mera-news/mera-news" mcp`
   - Gemini CLI: `gemini mcp add --scope user mera-news "$HOME/.mera-news/mera-news" mcp`
   - Cursor: in `~/.cursor/mcp.json`, add a server named `mera-news` with that program, its path written out in full, as `command` and `["mcp"]` as `args`.
   - [Windows and other apps](docs/clients.md#connect-an-ai-agent)

   Mera Labs tests Mera News in Claude Code and Claude Desktop only.
3. Run `~/.mera-news/mera-news status` to check that it runs. `~/.mera-news/mera-news open` opens the web UI again.
4. Tell the person what is left. In the web UI, they choose where the news comes from. Do not choose for them, and never ask for a key: keys are pasted into the page. Then, in a new session with you, they ask for their news: you ask what they care about, save it and pick the stories, and your picks also show in the web UI. No other AI is needed, unless they want Mera News to pick while you are not in use. They can add one in Settings.

## Choose how you see your news

The pod does the reading and the picking. Plugins are how you reach it. They are all in this repository, in [`plugins/`](plugins/README.md). The command above installs the first two, and you can use both at once.

| Plugin | What you get |
|---|---|
| [Website](plugins/web) | Mera News in your browser, as in the picture: your picked stories with the article beside them, your facts and their topics, the stories you follow, headlines by place and publication, search, and what you saved and read |
| [MCP server](plugins/mcp) | Mera News inside your AI app: ask for your news, add facts, search headlines, see the most reported stories (with your own news server, the newest articles), or get a digest at the times you choose |
| [Starter](plugins/starter) | A small page and three JSON routes with your picks, in one file, for you to copy and change |
| Your own | Any interface you want: another page, a bot, a widget, a screen on the wall |

**To use the MCP server,** open the website's Settings page. **AI apps** gives the exact line for Claude Code, Codex, Gemini CLI or Cursor. For Claude Desktop, open `mera-news.mcpb` from the [latest release](https://github.com/Mera-News/mera-news-pod/releases/latest). [Connecting a client](docs/clients.md) says which apps Mera Labs has tested.

**To build your own,** copy the starter and read [writing a plugin](docs/plugins.md). A plugin can use your profile, your picks, the news search, the stories you follow and the chat with Mera. You choose its licence. To share it, add it to `plugins/` or keep it in your own repository and [ask for a line in the list](CONTRIBUTING.md#submitting-a-plugin). Plugins run inside the pod with full access to your profile, so only run ones you trust.

The pod can also send important picks to [ntfy or a webhook](docs/self-hosting.md) without any plugin.

## What happens next

1. The command downloads the latest release from GitHub, checks it and installs it for your user. Then the Mera News page opens in your browser.
2. You choose who fetches your news.
3. You add an AI service, or skip it. Without one, your AI app picks the news when you ask.
4. With an AI service, you say what matters to you, and picks start to arrive.

Open it again later with the Mera News icon. [Running your own pod](docs/self-hosting.md) covers the commands to stop, update and remove it.

## Choose where the news comes from

The first screen on the Mera News page asks who should fetch your news.

- **The Mera News server:** news from thousands of publishers in many languages, run by Mera Labs. [Ask for a key](https://mera.news/en/api-key) and it arrives by email. It is a test key for your own use, with 20,000 requests a day, and it may be turned off without notice.
- **Your own news server:** you choose the publications, and need no key from Mera Labs. It runs on your computer and is a separate download, fetched only when you choose it (not on an Intel Mac). Settings > News server shows its publications and how often it fetches, and removes it.
- **A news server you already run:** give its address. You can run [only the news server](docs/self-hosting.md#only-the-news-server) from a release, or set up [mera-news-data-server](https://github.com/Mera-News/mera-news-data-server).

All three read the RSS feeds that publishers publish. The sources come from [mera-news-rss-feeds](https://github.com/Mera-News/mera-news-rss-feeds), a public list sorted by country. If you run your own server you pick from that list or add any feed address you know. If a source is missing, you can add it to the list for everyone.

The one-command setup doesn't group stories yet. Help is welcome. Several reports of one event can show up as separate headlines. If you run the full news server, you can add [mera-news-clustering](https://github.com/Mera-News/mera-news-clustering), which groups them.

## Your data and where it lives

| What | macOS and Linux | Windows |
|---|---|---|
| Your profile and picks | `~/.mera-news-pod` | `%USERPROFILE%\.mera-news-pod` |
| The app | `~/.mera-news` | `%LOCALAPPDATA%\Mera News` |
| The news server, once downloaded | `~/.mera-news/news-server` | `%LOCALAPPDATA%\Mera News\news-server` |
| Your own news server's sources and news | `~/.mera-news/store` | `%LOCALAPPDATA%\Mera News\store` |

On macOS and Linux, a first install makes one `Mera News` folder in your home folder, with the app files and your data in `my-data`. On a Mac, an icon also goes on your Desktop. `~/.mera-news` and `~/.mera-news-pod` are then links into that folder, so every command in the docs stays the same. Do not move or rename the folder afterwards. An install that is already there stays where it is. On Windows, the installer uses the folders in the table.

Your profile is on the computer that runs the pod. Some information does leave it: your topics, searches, places and the articles you open go to the news server you chose, an AI service you choose sees your profile and the articles it rates, an AI app sees what it reads from the pod, and publishers' pictures load from their sites. [Privacy](docs/privacy.md) lists every case.

## Where this fits

- **Run it yourself, or write a plugin:** you are in the right repository. The pod and its plugins are both here.
- **The phone app:** [mera-app](https://github.com/Mera-News/mera-app). The app cannot connect to a pod today.
- **Change how news is picked:** [mera-news-client](https://github.com/Mera-News/mera-news-client), the logic the pod shares with the app.

## Docs

- [Running your own pod](docs/self-hosting.md): install, keep it running, update, back up, run it from source
- [Connecting a client](docs/clients.md): AI apps, the website, the token
- [Writing a plugin](docs/plugins.md), and [the plugins in this repository](plugins/README.md)
- [Privacy](docs/privacy.md)
- [Choosing a model](docs/models.md) and [changing the prompts](docs/harness.md)
- [Limits](docs/limits.md): why a read can find nothing

## Change the code

You need Node.js 22.13 or newer. The tests read the news server's schema, so clone that repository too. Build the pod first, then the plugins:

```
git clone https://github.com/Mera-News/mera-news-data-server.git
git clone https://github.com/Mera-News/mera-news-pod.git
export MERA_DATA_SERVER_SCHEMA="$PWD/mera-news-data-server/apps/mera-server-news-api/src/schema.gql"
cd mera-news-pod
npm install
npm test
cd plugins
npm ci
npm run build
npm run typecheck
npm test
```

After a change to the pod, run `npm run build` at the root again: the plugins use the built pod.

**A first change:** the starter's page lists each pick as a headline and a publication. Each pick also has a `reason`. Show it under the headline, in [`plugins/starter/src/index.ts`](plugins/starter/src/index.ts).

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Questions go to [GitHub Discussions](https://github.com/Mera-News/.github/discussions). Report a security problem by email to contact@mera.news, not in a public issue.

Follow Mera News on [LinkedIn](https://www.linkedin.com/company/mera-labs-b-v/), [Instagram](https://www.instagram.com/mera_news_nl), [X](https://x.com/meranewsnl), [YouTube](https://www.youtube.com/@MeraLabsBV) and [Reddit](https://www.reddit.com/r/MeraNews/). It is made by [Abhijeet Chakraborty](https://www.linkedin.com/in/abhijeet1403/) in Amsterdam.

## Licence and name

Copyright Mera Labs B.V.

This code is open source under the GNU Affero General Public License v3.0 (AGPL-3.0-only). See [LICENSE](LICENSE). You may run it, change it, share it and sell it. If you pass it on, or let people use a changed version over a network, you must offer them the source code under the same licence. This summary is not the licence.

[LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md) adds permissions for closed platform components and Mera News Pod plugins. The starter plugin is under MIT-0, so a plugin that starts from it can use any licence. To use the code without sharing your own, see [COMMERCIAL.md](COMMERCIAL.md). The licence does not cover names or logos; "Mera News" is filed as an EU trademark and is not registered. See [TRADEMARK.md](TRADEMARK.md).
