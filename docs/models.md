# Choosing a model

Use any model your AI service offers through an OpenAI-compatible API, hosted or on your own machine. There is no list of supported models.

The prompts are tuned on the models the Mera News app uses. A small local model may fail to follow the reply format, and then reads fail or the picks are poor. If that happens, try a larger model, or change the prompts, see [harness](harness.md).

`node build/cli.js check` tells you whether the model answers and knows the name you gave. On the website, Settings > AI service tests both models before it saves them, see [running your own pod](self-hosting.md#set-the-ai-service-from-the-website).

The pod uses two models: `ai.model` for chat, your profile and topics, and `ai.relevanceModel` for deciding which stories are for you. The second runs many times per read, so a smaller, faster model works well there.

## An AI service on this computer

Ollama and LM Studio run models on your own machine, so what the AI reads stays on it. Ollama also offers cloud models, with names ending in `cloud`, which run on its servers: the website leaves them out of its list. Pick either in Settings > AI service on the website, or set `ai.baseUrl` yourself:

| Service | Address |
|---|---|
| Ollama | `http://127.0.0.1:11434/v1` |
| LM Studio | `http://127.0.0.1:1234/v1` |

Install the app first ([Ollama](https://ollama.com/download), [LM Studio](https://lmstudio.ai/download)), download a model in it, then choose that model by name. The pod asks the service for its model list, so the service must be running. A model needs memory about the size of its download, so a larger model wants a computer with plenty of RAM. On a CPU a read can be slow, and the reason written for each pick slower still: the first test allows up to two minutes, and a read can take a long while. A smaller model reads faster and may follow the reply format less well, see above.

## What a read costs

Requests grow with the number of new articles, since they are rated in batches, and with how many are kept, since each kept one gets its reason written. In the end-to-end test, two facts and ten fresh articles took 10 to 14 model requests in all, counting the requests that make topics from the facts. Set `ai.concurrency` to what your service allows.
