# mera-news-pod-web

The Mera News website for your pod: your picks, the news and your profile, in your browser. It is
the only view of your pod outside the app; the MCP plugin only carries data. The pod serves it on
`127.0.0.1` only, for this computer.

It has five tabs:

- **For you:** the Feed of picked stories, each with its level and a short reason, with the article
  beside it on a wide screen. Its Profile side holds your facts, their topics, the publications you
  prefer and the changes to your profile. A fact's page shows its stories and the ones left out.
- **Stories:** the stories you follow, each one's timeline, and what is trending.
- **Explore:** headlines by place and by publication, and search.
- **Library:** saved articles, what you have read and your inbox.
- **Settings:** text size and appearance, notifications, News server, AI service, AI apps and your
  digest, Reading, Your data, This computer (start with the computer, update, remove), help and Sign
  out every tab.

The round Mera button on every page opens a chat with Mera. It needs an AI service.

A first run starts at `/start/`: who fetches your news (the Mera News server with a free key, your
own news server on this computer, or a news server you already run), an AI service if you want one,
starting with your computer, then a few questions about you over the real pages. While Mera News
restarts, the page says so and returns when it is back.

A headline opens the article with related coverage and Follow this story. "Read on" with the
publisher's name goes to the publisher's site. Headlines show in English where a translation
exists, and the article page can show the original.

To add a fact, choose "What should Mera know?" on Profile, or tell your assistant.

## Your AI service

An AI service is optional. Without one, your assistant writes the topics and picks the stories
through the MCP tools. To add one, open Settings > AI service:

- Pick a provider: Anthropic, OpenAI, OpenRouter, Google Gemini, Mistral, Groq, DeepSeek, or Other
  for any service with a chat completions API.
- Paste its key. The key is written to the pod's `secrets.json` on this computer and never shown
  again.
- Choose a chat model (chat, your profile and topics) and a relevance model (which stories are for
  you; a smaller, faster model works well), from the provider's own list or by name.
- Choose whether to write a reason for each story.

Save tests both models first, then applies the service at once, with no restart. Picking a provider fills in
suggested models. For Anthropic,
`claude-sonnet-5-5` for chat and `claude-haiku-5-5` for relevance work well. Only this computer can
change the AI service.

## Opening it

The site opens from a link that works once, for 10 minutes, in one browser:

- With the Mera News plugin or extension in an AI app, ask your assistant to open Mera News. It
  calls the `open_news_site` tool for the link.
- With a pod you run yourself, run `mera-news-pod-web link --home <your pod folder>`.

The browser stays signed in, across restarts of the pod, until it goes 30 days unused. To sign out every tab, use Sign out every tab in Settings, or stop the pod and delete
`sessions.json` from the web plugin's data folder.

## Keep running (macOS)

Settings > This computer can add a login item, so the pod runs without the AI app. It needs Node.js
22.13 or newer, which Mera News does not install for you. That pod reads its news key from
`secrets.json`. The app's key is saved there when there is none. A key you change in the app's
settings replaces the saved one at the app's next start, but only when the news server refuses the
saved key and accepts the new one. Updates still arrive through the AI app's extension
install for now. After an update, the app's next start restarts that pod once, so it runs the
new version.

## In pod.json

```json
{ "package": "mera-news-pod-web", "config": { "port": 8790 } }
```

Put it after the `mcp` plugin. `port` defaults to 8790. When the port is taken, the site takes a free
one and writes it to `address.json` in its data folder, where the link command reads it.

## What it allows

- Only requests addressed to `127.0.0.1:<port>` or `localhost:<port>`, and from that origin. A request
  carrying a `Forwarded` or `X-Forwarded-*` header is refused.
- `GET` and `HEAD` for the pages, `POST` with a JSON body of up to 64 KiB for the API. No other
  method, and no other site can call it.
- The pages run only their own scripts. Publishers' images load over https; nothing else is
  fetched from another host.

The site shows headlines and links to the publishers' sites. Each article belongs to the publisher
that reported it and is protected by copyright: read it on the publisher's own site, and subscribe to
the ones you value.

## Building

`npm run build` compiles the plugin (`src/`) and exports the site (`site/`, a Next.js app) to
`site/out`, which the plugin serves. `notices.json` lists every package whose code reaches the
browser, for the licence notices that ship with the AI app plugin.
