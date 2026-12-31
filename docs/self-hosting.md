# Running your own pod

The pod keeps your news profile on your computer, reads the news on a schedule and keeps the stories that matter to you, each with a one-line reason. You reach it through the Mera News website, or an AI agent.

## Install

Paste one command in a terminal.

macOS and Linux:

```
curl -fsSL https://mera.news/install.sh | sh
```

Windows, in PowerShell:

```
irm https://mera.news/install.ps1 | iex
```

An AI agent that runs this for you follows [these steps](../README.md#for-ai-agents), which also connect it to Mera News.

The page then opens, and you set up your news there. Day 2 is the Mera News icon, or `mera-news open`.

Where things live:

- Your profile and picks: `~/.mera-news-pod` (`%USERPROFILE%\.mera-news-pod` on Windows).
- The app files: `~/.mera-news` (`%LOCALAPPDATA%\Mera News` on Windows).
- With your own news server, in the app folder: its program in `news-server`, and your sources and news in `store`.

The install holds no news server, the program that fetches from the publications you choose. It is a second download from the same GitHub release, checked against that release's `SHA256SUMS`, and Mera News downloads it only when you ask on its website. On an Apple silicon Mac the install is a download of about 41 MB. The news server is about 76 MB more and about 290 MB on disk, and on its first start it fetches its search model once, about 135 MB. When an update needs a newer news server, `mera-news update` downloads it too, and so does running the install command again when your news comes from your own news server. An install whose news already comes from its own news server gets the program by itself, and keeps its sources and news. You can remove the news server on the website, with or without your sources and news. It does not run on an Intel Mac.

The website lists the publications the news server can fetch before you download it. Under Settings > News server you then choose which publications it fetches, how often (every 30 minutes to once a day, or only when you ask) and whether to delete news older than 7, 30 or 90 days. News is kept until you delete it.

On macOS and Linux, a first install makes one `Mera News` folder in your home folder, with the app files and your data in `my-data`. On a Mac, an icon also goes on your Desktop. `~/.mera-news` and `~/.mera-news-pod` are then links into that folder, so every command in the docs stays the same. Do not move or rename the folder afterwards. An install that is already there stays where it is. On Windows, the installer uses the folders above.

The `mera-news` command is in the app folder: `~/.mera-news/mera-news`, or `%LOCALAPPDATA%\Mera News\mera-news.cmd` on Windows. The installer does not add it to your `PATH`, so run it by its full path, for example `~/.mera-news/mera-news status`, or in PowerShell `& "$env:LOCALAPPDATA\Mera News\mera-news.cmd" status`. The table writes it as `mera-news`. `--help` lists the commands and `--version` says which version you have.

| Command | What it does |
|---|---|
| `mera-news open` | Opens the website, starting Mera News first when it is not running. |
| `mera-news status` | Says whether it runs, which version, where the news comes from, and whether the news server is downloaded. |
| `mera-news stop` | Stops it and waits until it has stopped. |
| `mera-news update` | Installs the newest version. |
| `mera-news uninstall` | Removes the app and the news server. It keeps your profile and picks, and your news server's sources and news, and prints where they are. Add `--delete-data` to remove them too. With a `Mera News` folder, this removes the data from it, and both links. |
| `mera-news mcp` | Connects an AI app. The app runs this for you, see [clients](clients.md#connect-an-ai-agent). |

Without the installer, the Mera News extension for Claude Desktop, or the plugin for Claude Code, also runs a pod: it runs the pod, the MCP plugin and the website with nothing to install by hand, against Mera News's data server with a key you ask for at https://mera.news/en/api-key, or against a data server you run, with its address in the "News server address" setting and no key from Mera Labs. See [the Mera News plugin](clients.md#the-mera-news-plugin). The rest of this guide is for setting up the pod yourself, and for running everything yourself, the data server included.

Run by hand, the pod needs Node 22.13 or newer (Node 24 also runs the one-computer news store), a Mera News data server, and, for picks made while you are away, an AI service with an OpenAI-compatible API. The AI service can run on your own machine. Without one, your assistant picks the news for you when you ask.

## Choose where the news comes from

- **From Mera News, with a key**: the news Mera News reads, from thousands of publishers in many languages, with reports of one event grouped into one story. Set `dataServer.url` to `https://api.mera.news` in `pod.json` below and put the key as `dataApiKey` in `secrets.json`. Ask for a key with the form at https://mera.news/en/api-key; it arrives by email, usually within a few minutes. The key is a test key: 20,000 requests a day, for your own use, and it may be turned off without notice. Send it only in the `x-api-key` header. Showing the news to a business's customers needs a written agreement with Mera Labs. Your profile and picks stay on your machine; the pod sends Mera News the topic texts and searches it reads the news for, never your facts. In Claude, the Mera News plugin sets this up for you (see [clients](clients.md)), with the key in its "News key" setting.
- **On this computer**: the data server's [one-computer setup](https://github.com/Mera-News/mera-news-data-server/blob/main/docs/self-host.md#the-one-computer-setup), one SQLite file with no account, no Docker and no key. It is meant for 10 to 20 feeds. Run `mera-news-local serve`, set `dataServer.url` to `http://127.0.0.1:3002` in `pod.json` below, and leave `dataApiKey` unset. A release also has this program ready to run, see [only the news server](#only-the-news-server). In Claude, put that address in the Mera News plugin's "News server address" setting and leave "News key" empty instead.
- **The server setup**, for more feeds than that: follow [the data server guide](https://github.com/Mera-News/mera-news-data-server/blob/main/docs/self-host.md) through its step 21. The pod needs its search, which the server setup offers only with a key: `NEWS_API_OPEN=false` and `MERA_NEWS_API_KEY` in the data server's `.env`, then the same key as `dataApiKey` in the pod's `secrets.json` and the data server's address as `dataServer.url` in its `pod.json`. Its open mode, without a key, is for trying the data server alone. In Claude, put the address in the Mera News plugin's "News server address" setting and the key in "News key" instead.

Picks the pod makes on its own, while you are away, need an AI service, and they cover articles published in the last 48 hours. Without an AI service, leave `ai` out of `pod.json`: the pod then makes no picks of its own, and when you ask, your assistant writes the topics and picks for you from your profile with the MCP tools `news_for_profile` and `rate_stories`, or `search_news` and `latest_news`. `get_status` says `no_ai_service` and tells the assistant to do that. No AI key is needed for it.

## Only the news server

Each release has the news server as its own file, so you can run it without Mera News. It is the data server's one-computer setup, built for an Apple silicon Mac (`darwin-arm64`), Linux (`linux-x64`) and Windows (`win-x64`). It needs Node.js 24 or newer.

1. From the [latest release](https://github.com/Mera-News/mera-news-pod/releases/latest), download the `news-server-` file for your computer (`.tar.gz`, or `.zip` on Windows) and `SHA256SUMS`.
2. Check that the file's SHA-256 is the one on its line in `SHA256SUMS`: `shasum -a 256` on macOS, `sha256sum` on Linux, `Get-FileHash` in PowerShell.
3. Unpack it into a new folder: `mkdir news-server`, then `tar -xf` with the file's name and `-C news-server`.
4. In that folder, run:

```
node local/dist/cli.mjs config set embedder.model e5-small
node local/dist/cli.mjs feeds load --only country:NLD
node local/dist/cli.mjs serve --every 30
```

Its news is then at `http://127.0.0.1:3002`, and its data is in `~/.mera-news-local` (`%USERPROFILE%\.mera-news-local` on Windows). `country:NLD` loads publications from the Netherlands, so put your own country's three-letter code there. Keep the first command: without it the news server downloads a larger search model that is licensed for non-commercial use only. Keep `--every 30`, which fetches every 30 minutes: without `--every` it fetches no news.

## How reading works

A read fetches recent articles for your topics, rates each one and keeps the ones that matter, with a reason. When a new fact's topics are ready, a read starts right away. How soon the first picks arrive depends mostly on your AI service, since every new article is rated and every kept one gets its reason written. Otherwise the pod reads every `reading.everyMinutes`.

Your assistant can pause reading or change the interval. Both are kept in `data/control.json`. Once the assistant has changed the interval, that choice wins over `reading.everyMinutes` in `pod.json`; until then `pod.json` decides.

Reports that the data server groups into one story, or whose headlines and named people, places and organisations overlap strongly, come back as one pick, the way the Mera News app groups them in its Feed.

While the machine sleeps, the pod does nothing. After it wakes, the pod checks every few seconds whether a read is due and starts one once the interval has passed.

## Keep it running

Installed with the command above, Mera News can start when your computer starts: turn on Start when my computer starts in the website's Settings. The service files below are for a pod run by hand. Restart on failure, and set `MERA_POD_HOME` if you do not use the default. Mera News has not run these two service files itself yet. The launchd file passes `plutil -lint`.

systemd, in `~/.config/systemd/user/mera-news-pod.service`:

```
[Unit]
Description=Mera News pod

[Service]
ExecStart=/usr/bin/node /home/you/mera-news-pod/build/cli.js start
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
```

Then `systemctl --user enable --now mera-news-pod`. A user service stops when you log out unless lingering is on: `loginctl enable-linger`.

launchd, in `~/Library/LaunchAgents/news.mera.pod.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>news.mera.pod</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/Users/you/mera-news-pod/build/cli.js</string>
    <string>start</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
```

Then `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/news.mera.pod.plist`. Use the paths of your own `node` and checkout.

### From the Mera News plugin, on macOS

The Mera News extension for Claude Desktop and the plugin for Claude Code run the pod only while the app is open. To keep it running after you quit the app, open the Mera News website on your Mac and turn on Keep Mera News running under Settings > This computer.

- It needs Node.js 22.13 or newer on your Mac, because the app's own Node cannot run without the app. It looks in `/opt/homebrew/bin`, `/usr/local/bin` and your `PATH`. If it finds none, it says so and shows how to get one (`brew install node`, or the installer from nodejs.org). It never installs anything.
- It writes `~/Library/LaunchAgents/news.mera.pod.plist`, which runs that Node with the plugin's own `server.cjs serve` on the same home folder, at login and again after a crash. Serve mode runs the pod and its plugins, the website included, with nothing on standard output. Its log is `logs/pod.log` in the home folder, started again once it passes 5 MB.
- The news key the app hands over is saved as `dataApiKey` in `secrets.json` (readable by you only), if that file has none, since the app is not there to hand it over.
- While the app runs the pod, the new one waits and takes over within about 10 seconds of the app quitting. From then on, the app only connects to it.
- Turning it off removes the file and stops the pod a second later. The app starts its own pod again the next time it opens.
- If an app update removes the `server.cjs` the file names, the next app start points the file at the new one.
- Updates still arrive through your AI app's extension or plugin install. After one, a pod that keeps running carries on with the old code until it restarts.
- A `news.mera.pod.plist` you wrote yourself, such as the one above, or one for another home folder, is left as it is, and the setting is not offered.

## Notifiers

Both are off by default and are set in `notify` in `pod.json`. Each sends new picks at the levels `emergency` and `high`, and nothing else.

- `ntfy`: `{ "enabled": true, "url": "https://ntfy.sh/<topic>" }`. It gets the headline, the level and the link. Anyone who knows an ntfy topic name can read it, so `init` makes a long random name and the message carries no reason.
- `webhook`: `{ "enabled": true, "url": "https://..." }`. It gets one request with every new pick, `{ "picks": [{ "title", "url", "level", "reason" }] }`: the headline, link, level and the one-line reason.

A saved fact is never sent. Turning a notifier on later sends only picks that arrive after that. A send to ntfy or the webhook that fails is tried again.

## Where things live, and stopping and starting

- Installed with the command above, the code, the news server and your sources and news are in the app folder, see [install](#install). Run by hand, the pod's code is the folder you cloned, `~/mera-news-pod` in the examples. The plugins' code is in its `plugins` folder.
- Everything the pod keeps is in its home folder, `~/.mera-news-pod` (or `MERA_POD_HOME`): `pod.json`, `secrets.json`, and `data/` with the profile (`data/mera.db`), the pick list and one folder per plugin (`data/plugins/<name>`, where the mcp plugin keeps its token).
- The one-computer news store run by hand keeps its files in its own folder, `~/.mera-news-local`.

Installed with the command above, `mera-news stop` stops Mera News and `mera-news open` starts it again. Run by hand, start the pod with `node build/cli.js start` in its folder, and stop it with Ctrl-C in that terminal or a stop signal. Run as a service, it is `systemctl --user stop mera-news-pod` and `systemctl --user start mera-news-pod`, or on macOS `launchctl bootout gui/$(id -u)/news.mera.pod` and `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/news.mera.pod.plist`. The news store's `mera-news-local serve` stops with Ctrl-C too. Start the news store before the pod.

## Update

Run `mera-news update`. For a pod run by hand, stop it, then:

```
git pull
npm install
```

and start it again. If you built the plugins too, run `npm ci` and `npm run build -w mcp -w web` in `plugins/` before you start it. The plugins used to have their own repository: if `pod.json` still names a folder ending in `packages/mcp` or `packages/web`, change it to `plugins/mcp` or `plugins/web` in this one. A pod refuses to start on a database written by a newer version, so do not go back to an older version after updating.

## Back up

Stop the pod first, then copy the whole home folder (`~/.mera-news-pod`). It holds your config, your keys, the profile (`data/mera.db`) and the pick list. With a `Mera News` folder, `~/.mera-news-pod` is only a link: copy `my-data` in that folder instead. Copying while the pod runs can give a broken copy.

## Wipe

Stop the pod and delete `~/.mera-news-pod/data`. That removes the profile, the pick list and the plugin token. Delete the whole folder to remove the config and keys too. If `~/.mera-news-pod` is a link, delete what is inside `my-data` instead, and keep `my-data` itself.

## Running the pod by hand

The installer above is the way for most people. This appendix is for running the pod from a git clone with plain Node.

### Install from source

```
git clone https://github.com/Mera-News/mera-news-pod
cd mera-news-pod
npm install
```

`npm install` builds the pod into `build/`. It runs under plain `node`, with no loader.

### Set up

```
node build/cli.js init
```

This writes `pod.json` and `secrets.json` in `~/.mera-news-pod`. Set `MERA_POD_HOME` to use another folder. The folder and both files are readable by you only. `init` never overwrites an existing `pod.json`.

Edit `pod.json`:

```json
{
  "dataServer": { "url": "http://127.0.0.1:3002" },
  "ai": { "baseUrl": "http://127.0.0.1:11434/v1", "model": "your-model-name", "relevanceModel": "your-smaller-model" },
  "reading": { "everyMinutes": 15 },
  "language": "en",
  "region": "NL",
  "notify": { "ntfy": { "enabled": false, "url": "https://ntfy.sh/your-topic" } },
  "plugins": []
}
```

| Key | Meaning |
|---|---|
| `dataServer.url` | The data server. `/graphql` is added when missing. |
| `ai.baseUrl`, `ai.model` | The AI service and the model for chat, your profile and topics. Both are needed for picks made while you are away; leave the whole `ai` block out and your assistant picks when you ask. You can also set the AI service from the website, see [below](#set-the-ai-service-from-the-website). |
| `ai.relevanceModel` | The model that decides which stories are for you, many times per read, so a smaller, faster one fits. Default: `ai.model`. |
| `ai.concurrency` | Requests in flight at once, 1 to 16, for each model. Default 2. |
| `ai.callTimeoutSeconds` | How long one request may take, 10 to 3600. Default 300. |
| `reading.everyMinutes` | How often the pod reads, 5 to 1440. Default 15. |
| `reading.runTimeoutMinutes` | How long one read may take, 1 to 240. Default 30. |
| `language`, `region` | Taken from your machine by `init`. Change them if they are wrong. |
| `notify` | See [notifiers](#notifiers). |
| `plugins` | The plugins to run, see [clients](clients.md) and [writing a plugin](plugins.md). |

Keys go in `secrets.json`, which must not be readable by other users (`chmod 600`):

```json
{ "aiApiKey": "...", "dataApiKey": "..." }
```

`dataApiKey` is the data server's `MERA_NEWS_API_KEY`; leave it out for the one-computer setup. `MERA_POD_AI_API_KEY` and `MERA_POD_DATA_API_KEY` override them. Leave `aiApiKey` out when your AI service needs none. While `MERA_POD_AI_API_KEY` is set, the AI service cannot be set from a plugin or the website.

The settings are read when the pod starts. After an edit, restart it. An AI service set from the website applies at once.

#### Set the AI service from the website

With the `web` plugin running (the Mera News plugin runs it for you), open the website and go to Settings > AI service:

1. Pick a provider from the list, or Other for any service with an OpenAI-compatible API.
2. Paste the key. It is kept in `secrets.json` on this computer.
3. Choose a chat model (chat, your profile and topics) and a relevance model (which stories are for you; a smaller, faster model works well), from the provider's own list or by name. Picking a provider fills in suggested models.
4. Choose whether to write a reason for each story.

Save tests both models first. If one fails, it says why and nothing changes. Once saved, it applies at once, with no restart, and writes `ai.baseUrl` and `ai.model` to `pod.json`, `ai.relevanceModel` when it differs, and the key to `secrets.json`. Only this computer can change the AI service. It cannot be set this way while `MERA_POD_AI_API_KEY` is set.

### Check and start

```
node build/cli.js check
node build/cli.js start
```

`check` sends one request to the data server and, when `ai` is set, one to the model, loads the plugins and says in one sentence what to fix. `start` runs the same check, then runs the pod and prints how often it reads. Stop it with Ctrl-C or a stop signal. Only one pod can run on a home folder at a time.

The pod also says what is wrong while it runs. Ask your assistant for the status, or see [limits](limits.md). Problems you fix yourself:

| Problem | What to do |
|---|---|
| `ai_key_refused` | The AI service refuses the key. Enter a working key in the AI service settings, or set `aiApiKey` and restart, or remove the `ai` block and let your assistant pick. |
| `data_key_refused` | The data server refuses the key. Set `dataApiKey`, restart. |
| `read_failing` | The last read failed. Check that both servers run, then run `check`. |
| `picks_history_reset` | The pick list could not be read. It was moved to `data/picks.json.unreadable` and some picks may arrive a second time. |

`no_topics` and `topics_failed` are for the assistant: adding the fact again retries it.
