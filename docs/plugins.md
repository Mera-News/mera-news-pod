# Writing a plugin

A plugin is a Node module the pod loads into its own process. It gets your profile, your picks and the pod's reading state, and serves them however you like: a page in your browser, a tool for your own AI app, a bot, a feed reader. The pod's own MCP server is a plugin too.

Plugins you write are yours. You choose their licence, as long as they use the pod only through this interface and copy no other code from the Mera repositories. The starter is free to copy.

## Start from the starter

The quickest start is to copy the [`starter` package](../plugins/starter) in `plugins/starter`. It is one file. It serves a local page that lists your picks, and three JSON routes (`/picks`, `/profile`, `/status`) behind a token file, on `127.0.0.1` only. Read it top to bottom, then change it.

## Publishers' content

Each pick links to an article on its publisher's site, and `/picks` returns that link as `url`. Show the headline and the link, and send the reader to the publisher's site. Do not fetch, scrape, copy or summarise article text from a publisher's site: that may breach the publisher's copyright. A plugin that helps readers subscribe to publishers they value is welcome.

## What a plugin exports

```js
exports.podApi = 2;          // the plugin API version it speaks: 1 or 2
exports.name = 'my-plugin';  // lower case letters, digits and dashes, starting with a letter
exports.createPlugin = (ctx) => ({
  async start() {},          // open whatever you serve
  async stop() {},           // close it again
  describe() { return []; }, // optional: lines that mera-news-pod check prints, such as your address
});
```

`name` must be unique among your plugins: it names the plugin's own folder, `<home>/data/plugins/<name>`.

## What a plugin is given

`ctx` holds:

- `config`: the plugin's own section of `pod.json`, as written.
- `dataDir`: a folder only this plugin writes. Keep tokens and state here.
- `log`: `debug`, `info`, `warn` and `error`, each taking a message. They go to the pod's log, so never log a token or a key.
- `estimateTokens(text)`: the token estimate the pod uses for its own prompts, for keeping replies within a client's limit.
- `services`: what the pod offers, below.
- `meraNewsApp`: deprecated. Always `null` (version 2 only).

The types are in `mera-news-pod/plugin-api`. Import types only: a plugin never imports the pod's code.

## The services

| Service | What it does |
|---|---|
| `profile` | `get({ offset })` pages through the saved facts and their topics. `addFacts`, `removeFacts` and `editTopics` change them. `addTopics(factId, texts)` saves up to 12 topics you wrote for one fact and marks its topics done. |
| `suggestions` | `get({ since, limit, peek })` returns picks, oldest first, with a `cursor` for the next page. See [reading picks](#reading-picks-without-taking-them). |
| `reading` | `status()` is the pod's state: when it reads, what it found, and any problem with a fix. `set({ paused })` pauses or resumes reading; `readNow()` starts a read. |
| `model` | `chatCompletions(body, signal)` sends an OpenAI-style chat request to the pod's AI service. |
| `news` | `graphql(body)` asks the data server, for the news operations the pod allows. |
| `aiService` | `set({ baseUrl, model, relevanceModel, apiKey, reasons })` tests, saves and switches to the person's OpenAI-compatible AI service with no restart. `baseUrl` is https, or http on this computer; `model` serves chat and topics, `relevanceModel` (default `model`) rates articles. Leave out `apiKey` to use the saved key; it is used only for the same origin. `reasons` turns the reason written for each pick on or off; left out, it stays as it is. Before anything is saved, one short request per model goes to the address; if one fails, the call fails with `ai_test_failed` and a sentence saying why (the key was refused, the model is unknown, the address cannot be reached, or what the service answered), and nothing changes. Once saved, the address and models go to `pod.json` and the key to `secrets.json`, the pod uses them at once, topics that failed are made again and a read starts. The answer is `{ set: true }` and never the key. `models({ baseUrl, apiKey })` returns `{ models }`, the chat models the service lists, sorted (`ai_models_failed` when it cannot). `providers()` lists the services the pod knows, with their addresses and suggested models; `Other` has no address. Ollama and LM Studio are listed for an AI service on this computer, see [choosing a model](models.md#an-ai-service-on-this-computer). `setReasons(on)` turns reasons on or off alone. `reading.status().ai` is `{ host, model, relevanceModel, reasons }`, or null with no AI service. |
| `stories` | `forProfile({ after, limit, peek })` pages through every story that matches the person's topics, reports of one event merged, each with its verdict when it has one, plus summary numbers: articles, stories, duplicates merged, matches per topic, stories per fact, picked, left out, publishers and languages. A story counts for the fact whose topic it ranked best for. Without `peek` the unjudged stories it returns wait 72 hours before a later run returns them again; a page that only shows stories passes `peek: true`. `judge([{ id, verdict, level, reason }])` saves one verdict per story, picked (with a level) or left out, each with a one-sentence reason. A story keeps its first verdict. A pick becomes one of the pod's own picks, so `suggestions.get` and the notifiers get it; a story left out never shows as a pick, even once the pod's own AI service scores it. A story the pod's AI service scored and did not pick counts as left out by the pod. `forProfile({ fact })` does the same for one fact: only the stories its topics matched, the summary counted for that fact alone, with its own run and cursor, so a page can load and page each fact on its own. What one run fetched is not fetched again by another, and verdicts are shared. An unknown fact fails with `bad_input`. There `summary.facts` lists only that fact; for a header of every fact use `profile.get` (ids and statements), which asks the news server nothing. |
| `followed` | The stories the person follows, as the Mera News app shows them. `list()` returns `{ stories }`, those with new articles first, then the most recently updated; each has `id`, `title` (`titleIsAi` when Mera News wrote it), `newCount`, `articles`, `latest`, `updatedAt`, `followedAt`, `status`, `keepFor` (`2d`, `1w`, `1m` or `always`: a new follow keeps 2 days, a story followed before the setting existed keeps everything) and `gaps` (`{ from, to }` stretches the pod could not check the story, so articles published then may be missing). `get(id, { after, limit, markSeen })` returns the story and a page of its timeline, newest first, with copies of one event folded into one entry (`{ head, copies }`), plus `cursor` and `more`. An article has `id`, `title` in its own language (`lang`), `titleEn` when that differs, `publisher`, `country`, `url` (null once the pod no longer holds the link), `image` and `publishedAt`, never any article text. `markSeen: true` clears the new count, so a page that only shows the story leaves it out; the answer still carries the count from before. `follow({ text, label, fromArticleId })` follows what `text` searches for (1 to 80 characters, kept as written), titled `label` when Mera News wrote one (leave it out for the person's own words or the article's headline, and `text` is the title) and seeded with that article when given; the same search again answers `already` with the same id. Its `hint` says that a followed story grows only while the pod reads the news, which needs an AI service. `unfollow(id)` stops following and stops its search. `removeArticle(id, articleId)` takes that article and the copies folded with it off the timeline for good. `setKeepFor(id, keepFor)` sets how long the story keeps its articles, counted from each article's publication; a shorter setting deletes the older ones at once, except bookmarked ones and those with no known date. An unknown story fails with `unknown_story`, an unknown article with `unknown_article`. |
| `chat` | Chat with Mera, as the Mera News app runs it: one conversation, kept across restarts. `open({ page, subject })`, `open({ article, follow })` or `open({ followStory: true })` points the chat at what the person is looking at and returns the `ChatView`; `article` is an article id the pod listed, and the pod reads the article itself. `follow: true` sends the app's "I want to follow this story." for the person. `send(text)` (1 to 2000 characters) answers `{ accepted: false }` while a reply is still coming. `stop()`, `retry()`, `newChat()`, `older(cursor)` (the conversations before this one, a page at a time), `act(action)` (a tap on a card: `choice`, `follow` with labels, `dismissFollow`, `saveFacts`, `skipFacts`, `delete`, `proposal`), `view()` and `watch(listener)` (a new view at most every 50 ms while it changes; returns a function that stops it). Chat text goes only to the pod's AI service and is never logged. It never searches the web or checks a claim. Errors: `no_ai_service`, `not_found` (an unknown article), `bad_input`, `unknown_card`, `card_expired`, `card_blocked` (a fact card whose fact to replace is gone or could not be read). |
| `display`, `commands` | The tables the Mera News app shows, and the named changes it makes. |
| `newsSource` | `get()` says where the news comes from: `{ kind, url, keySaved, keyFromApp, other }`, with `kind` `mera`, `own` (a data server on this computer) or `other`. `set({ kind: 'mera', apiKey })` tests the key, then saves it and the address; without `apiKey` it uses the saved key. `set({ kind: 'own', url })` takes a loopback `http` address. `set({ kind: 'other', url, apiKey })` tests another news server and saves both together. `check()` asks the server in use one test question. `forget(which)` drops the saved key of `mera`, or the address and key of `other`. None restarts the pod; a change applies at the next start. No key is ever returned. |
| `onboarding` | The first-run steps: country, the stories to follow, the first facts and their topics, and publications to suggest. `state()` says where the person is, and the other methods take one step each. A failure is a pod error with a `code`. |
| `feed`, `article`, `feedback`, `facts`, `changes`, `explore`, `publications`, `library`, `activity`, `inbox`, `nav`, `setup`, `settings` | What the pages of the website show and change, one service per area, with the same rules as the Mera News app. `src/plugin-api.ts` describes each call and its reply. |
| `undo` | `run(token)` takes back a change. A call that can be taken back answers `{ undo }`, a token that works once, for 10 minutes at most (a hidden publication: 55 seconds). After that it fails with `expired`. |
| `events` | `on('changed', listener)` after a change to what the app's tables hold (the profile and the picks among them) or to the pick history, at most every two seconds. Returns a function that stops listening. `on('notify', listener)` is deprecated: it never fires. |

`chat`, `aiService`, `stories`, `followed`, `newsSource`, `onboarding`, `feed`, `article`, `feedback`, `facts`, `changes`, `explore`, `publications`, `library`, `activity`, `inbox`, `nav`, `setup`, `settings`, `undo`, `display`, `commands`, `events`, `reading.readNow` and `profile.addTopics` are in version 2 only. A pod error carries a `code`, a `message` and a `next` step you can show as they are.

### Reviewing topics

A fact saved through `addFacts` needs review: the person sees its topics and keeps or removes each. Facts saved any other way, such as in the Mera News app, count as reviewed.

- Each fact in `profile.get` has `needsReview` and, once reviewed, `reviewedAt`. Each topic has `reviewed`, which is false only for a topic of a fact that needs review, made after its last review. Topics the person added or follows always count as reviewed.
- `editTopics({ remove, reviewed })` removes the topics the person turned down, then marks the facts in `reviewed` (fact ids) as reviewed. It refuses the whole call, before anything changes, for an unknown fact (`unknown_fact`) or one whose topics are still being made (`topics_pending`).
- `profile.get` returns `setup`, counted over every fact, not only the page: `complete`, and the statements of facts still `findingTopics`, waiting in `toReview`, or left with `noTopics` (add topics with `addTopics`, or remove the fact). In a pod with no AI service nothing makes topics, so a fact still waiting for them is in `noTopics`. Topics made by combining facts are left out.
- `reading.status()` carries the same `setup` while it is not complete. It is something to offer the person, never a reason to stop reading or answering.

## Reading picks without taking them

The pod hands each pick out once. `suggestions.get` without `since` returns the picks after the last one delivered, and every call moves that point, whoever makes it. So a plugin that only shows picks must pass `peek: true`:

```js
const reply = await ctx.services.suggestions.get({ since: 'all', limit: 20, peek: true });
```

Without `peek`, the picks your page shows are marked as delivered, and your AI app's `get_suggestions` no longer gets them.

## Outbound requests

Inside the pod, `fetch` reaches only the origins `pod.json` names: the data server, the AI service and the notifiers. A request anywhere else is refused, and the pod logs `blocked request to <origin>` once. This guards against mistakes. It is not a sandbox: a plugin runs with the pod's full access, so only run plugins you trust.

## Installing a plugin

By the path of its folder, after building it:

```json
"plugins": [
  { "package": "/home/you/my-plugin", "config": { "port": 8790 } }
]
```

Or by package name, after installing it into the pod's home folder (`~/.mera-news-pod`, or `MERA_POD_HOME`) from git or a local path, for example `npm install --prefix ~/.mera-news-pod git+https://github.com/you/my-plugin.git`, then `{ "package": "my-plugin" }`.

Restart the pod after a change, and run `node build/cli.js check` to see each plugin's `describe()` lines.

## Testing a plugin

Add the pod as a development dependency (`"mera-news-pod": "git+https://github.com/Mera-News/mera-news-pod.git#main"`). `mera-news-pod/testing` holds the fakes the pod tests itself with, each a local server:

- `startFakeDataServer({ articles, topics })`: a data server that answers the public news schema with the articles you give it. `failNext(operationName)` makes it fail the next request for that operation once, as a server still building its index does.
- `startFakeModel({ responder })`: an AI service that answers the same input with the same reply. `defaultResponder` makes topics from a fact's words and rates articles from their text.
- `recordedOrigins(...fakes)`: every origin the fakes were asked, to check a plugin reached nothing else.

Start a real pod against them, as the plugins in `plugins/` do in their tests, or give your plugin hand-made `services` in a unit test.

## What a plugin may see early on

- **While the data server's search indexes are being built**, in the first minutes after it starts, a read fails. `reading.status()` lists the problem `read_failing` and `suggestions.get` says `problem`. The next read, at most `reading.everyMinutes` later, succeeds once the indexes are ready.
- **Publication names are shown as the feeds give them.** The data server you run does not hold the tidied names Mera's own server keeps, so a pick's `publication` is the feed's own name for itself.

## Sharing a plugin

Keep it in your own repository and point people at it, or add it to the [community list or this repository](../CONTRIBUTING.md#submitting-a-plugin).
