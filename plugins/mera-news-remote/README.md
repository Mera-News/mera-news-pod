# Mera News for Claude

Headlines from thousands of publishers in many languages, in Claude. Every story links to the
publisher's own site. Mera News gives headlines and links, never article text or pictures.

This plugin holds no program. It connects Claude to the Mera News server at `mcp.mera.news`. For
news picked by a program on your own computer, use [the local plugin](https://github.com/Mera-News/mera-news-pod/tree/main/plugins/mera-news) instead.

## Set up

1. Ask for a Mera News key at https://mera.news/en/api-key. It arrives by email, is for your own use and allows 20,000 requests a day.
2. Install the plugin and choose Connect.
3. Paste the key into the Mera News page that opens. Never paste it into a chat.

To disconnect, remove Mera News in Claude's connector settings. To have the key itself turned off, write to
support@mera.news.

## Example prompts

- "Build the news page I open every morning: a front page for London, with sections for housing, transport and football. Link every headline."
- "Make a newspaper front page of today's top stories in the Netherlands, with a link to every article."
- "Show me the latest headlines as cards. I swipe right to like and left to skip, and get more like the ones I liked."
- "What is the latest news about transport in London? Then show how other publishers report the biggest story."

A page Claude builds this way gets fresh headlines each time you open or refresh it, and what you
like is saved in your Claude account. To change how it ranks stories, ask Claude. Pages that use a
connector need a paid Claude plan and open on the web and in the desktop app.

## Tools

All three only read.

| Tool | What it does |
|---|---|
| Top stories (`top_stories`) | The most covered stories of the last 24 hours, for the world or one country, or every publisher's report on one story |
| Latest news (`latest_news`) | The newest stories, for the world or one country's publishers |
| Search the news (`search_news`) | Stories of the last 48 hours on a topic, a place, a person or an event |

## Privacy Policy

The policy is at https://mera.news/privacy. For this plugin:

- **What reaches Mera Labs:** your news key, and what Claude asks for: the search words, the country or the story. Claude writes the search words from what you ask, so they can say something about you. Mera Labs sends the search words, without your key, to Jina AI to find matching stories.
- **What is kept:** the number of requests your key made each day, for its daily limit, for two days. Your searches are not logged or stored with your key. The server keeps a record only of failed or refused requests: the time, the page address, the network address, the app name and the referring page, never a search or a key, for 30 days.
- **The key:** it is encrypted inside the sign-in token that Claude holds. The server keeps no list of who is signed in. The sign-in ends after 90 days without use, and after 180 days at most. Disconnecting in Claude does not turn off the key.
- **What Anthropic holds:** your chats, the pages Claude builds, and the likes and settings saved in them are in your Claude account, under Anthropic's own privacy policy.

## Support

Write to support@mera.news or open an [issue](https://github.com/Mera-News/mera-news-pod/issues).

## Source and licence

Open source under the GNU Affero General Public License v3.0 (AGPL-3.0-only), see `LICENSE` and
`LICENSE-EXCEPTIONS.md`. The server's source is in
[plugins/hosted](https://github.com/Mera-News/mera-news-pod/tree/main/plugins/hosted) and its tools
in [plugins/mcp](https://github.com/Mera-News/mera-news-pod/tree/main/plugins/mcp). To build it, see
[plugins/README.md](https://github.com/Mera-News/mera-news-pod/blob/main/plugins/README.md).
