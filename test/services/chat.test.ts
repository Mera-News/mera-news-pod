import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { defaultResponder, type ChatRequestBody } from '../../src/testing';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

const toolCall = (name: string, args: object) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
const TRACK_OPTIONS = [
  { label: 'Zelborg bridge closure', search: 'Zelborg bridge closure' },
  { label: 'Zelborg traffic works', search: 'Zelborg traffic works' },
  { label: 'Zelborg city budget', search: 'Zelborg city budget' },
];

/**
 * The chat legs as a model would answer them, every other call as the default fake does. The persona
 * loop routes on its first leg (the skill index) and acts on the skill's leg; the article chat
 * proposes a follow once, then says one line.
 */
async function chatResponder(body: ChatRequestBody): Promise<string> {
  const system = body.messages.find((m) => m.role === 'system')?.content ?? '';
  const rest = body.messages.filter((m) => m.role !== 'system').map((m) => m.content).join('\n');
  if (rest.includes('## SUGGESTION STATUS') || system.includes('## SUGGESTION STATUS')) {
    return rest.includes('<tool_response>') ? 'Pick the story to follow below.' : toolCall('proposeTrack', { options: TRACK_OPTIONS });
  }
  // The person's own words: the first user turn the harness did not write.
  const said = body.messages.find((m) => m.role === 'user' && !HARNESS_LINES.test(m.content))?.content ?? '';
  const fact = /\bI follow ([^.,\n"]+)/i.exec(said)?.[1]?.trim();
  // "I follow X, replacing <fact id> as <key>, ...": the model offers one fact per named fact it replaces.
  const swaps = [...said.matchAll(/replacing (\S+) as (\w+)/g)];
  if (system.includes('## Skill index')) {
    if (fact) return toolCall('load_skill', { parts: ['tells_about_them'], id: 'facts/interest' });
    if (/where does my chat go/i.test(said)) return toolCall('load_skill', { parts: ['asks_about_mera'], id: 'conversation/about-mera' });
    if (/talk at length/i.test(said)) return `Sure, one moment.\n${toolCall('load_skill', { parts: ['asks_question'], id: 'conversation/question' })}`;
    return toolCall('load_skill', { parts: ['asks_question'], id: 'conversation/question' });
  }
  if (fact && !rest.includes('saveExtractedFacts:')) {
    const entries = swaps.length
      ? swaps.map((m, i) => ({ statement: `Follows ${fact}${i ? ` (${i + 1})` : ''}`, replaces: m[1], questionnaire_attribute: m[2] }))
      : [{ statement: `Follows ${fact}` }];
    return toolCall('saveExtractedFacts', { extracted_user_information: entries });
  }
  // A slow answer, so the test can stop the turn while its second leg is out.
  if (/talk at length/i.test(said)) return new Promise((r) => setTimeout(() => r('A very long answer.'), 4000));
  if (body.stream || system.includes('<tools>') || rest.includes('<state>')) return 'Noted, thank you.';
  return defaultResponder(body);
}

const HARNESS_LINES = /^(<state>|<known_facts>|<recent>|<tool_response>|<surface>|Today: |They were answering|Their previous message|Earlier in this chat|[a-zA-Z_]+: [{[])/;
const NO_KEYS = (views: any[]) => JSON.stringify(views).match(/"(chat|trackedStories)\.[a-zA-Z]+"/g) ?? [];

test('chat: a fact turn shows in several views, offers a fact card that does not block, saves on act, and resumes after a restart', async () => {
  const w = await world({ model: { responder: chatResponder, delayMs: 80 } });
  try {
    let pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    // The app's own switch is on: a pod must still never offer web search or a fact check.
    await pod.ask('setWebSearchInChat', true);

    assert.equal((await call(pod, 'chat.open', { nope: 1 })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'chat.act', { type: 'choice', card: 'nope::0', option: 'x' })).error?.code, 'unknown_card');

    const opened = await ok(pod, 'chat.open', { page: 'profile' });
    assert.deepEqual([typeof opened.conversationId, opened.openedOn, opened.busy, opened.messages], ['string', { kind: 'page', page: 'profile' }, false, []]);
    await pod.ask('watchChat');

    assert.equal((await call(pod, 'chat.send', ' ')).error?.code, 'bad_input');
    assert.equal((await call(pod, 'chat.send', 'x'.repeat(2001))).error?.code, 'bad_input');
    assert.deepEqual(await ok(pod, 'chat.send', 'I follow Zelborg rowing'), { accepted: true });
    const done = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.some((m: any) => m.cards.some((c: any) => c.kind === 'facts')), 'the fact card');
    const card = done.messages.flatMap((m: any) => m.cards).find((c: any) => c.kind === 'facts');
    assert.deepEqual([card.options, card.status, card.replaces, card.stale], [['Follows Zelborg rowing'], 'pending', null, false]);
    assert.ok(((await pod.ask('chatViews')) as unknown[]).length > 1, 'the watcher saw the turn more than once');

    // A pending fact card is a hint, never a gate: the next message goes through.
    assert.deepEqual(await ok(pod, 'chat.send', 'Thanks'), { accepted: true });
    await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.at(-1).role === 'assistant', 'the second reply');

    assert.equal((await call(pod, 'chat.act', { type: 'saveFacts', card: card.id, option: 5 })).error?.code, 'bad_input');
    const saved = await ok(pod, 'chat.act', { type: 'saveFacts', card: card.id, option: 0 });
    const after = saved.messages.flatMap((m: any) => m.cards).find((c: any) => c.id === card.id);
    assert.deepEqual([after.status, after.saved], ['saved', ['Follows Zelborg rowing']]);
    assert.deepEqual((await ok(pod, 'profile.get')).facts.map((f: any) => f.statement), ['Follows Zelborg rowing']);
    assert.equal((await call(pod, 'chat.act', { type: 'saveFacts', card: card.id, option: 0 })).error?.code, 'card_expired');

    // Owner rule: no web search and no fact check on a pod, whatever the switch says.
    const offered = new Set(w.model.bodies.flatMap((b) => [...JSON.stringify(b).matchAll(/<function>\\n<name>(\w+)<\/name>/g)].map((m) => m[1])));
    assert.ok(offered.has('saveExtractedFacts'), `the tools are read from the request: ${[...offered]}`);
    assert.deepEqual([...offered].filter((n) => /search|factcheck/i.test(n)), []);
    assert.deepEqual(NO_KEYS(await pod.ask('chatViews')), [], 'no view shows an untranslated key');

    const before = await ok(pod, 'chat.view');
    const texts = before.messages.map((m: any) => [m.role, m.text]);
    await pod.ask('stop');

    pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const resumed = await ok(pod, 'chat.view');
    assert.equal(resumed.conversationId, before.conversationId, 'the saved conversation comes back');
    assert.deepEqual(resumed.messages.map((m: any) => [m.role, m.text]), texts);
    assert.equal(resumed.messages.flatMap((m: any) => m.cards).find((c: any) => c.id === card.id)?.status, 'saved');

    // New chat starts a conversation; the old one pages in through older().
    const fresh = await ok(pod, 'chat.newChat');
    assert.notEqual(fresh.conversationId, before.conversationId);
    assert.deepEqual(fresh.messages, []);
    const first = await ok(pod, 'chat.older');
    assert.ok(first.messages.length > 0 && first.messages.every((m: any) => m.earlier === true));
    const all = [...first.messages];
    let page = first;
    while (page.more) {
      page = await ok(pod, 'chat.older', page.cursor);
      all.unshift(...page.messages);
    }
    assert.deepEqual(all.map((m: any) => m.text).sort(), texts.map(([, t]: string[]) => t).sort());
    assert.equal((await call(pod, 'chat.older', 'garbage')).error?.code, 'bad_input');
  } finally {
    await w.close();
  }
});

test('chat: stop mid-turn keeps the text so far and frees the composer, and leaves no chat timer behind', async () => {
  const w = await world({ model: { responder: chatResponder } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    // Following's box: the typed text comes back as the draft, and nothing is sent.
    const following = await ok(pod, 'chat.open', { followStory: true, draft: 'Zelborg floods' });
    assert.deepEqual([following.openedOn, following.messages, w.model.bodies.length], [{ kind: 'followStory', draft: 'Zelborg floods' }, [], 0]);
    await ok(pod, 'chat.open', { page: 'feed' });
    await pod.ask('watchChat');
    await ok(pod, 'chat.send', 'Please talk at length');
    // The persona loop asks for each leg whole (no stream), so stop lands while the slow second leg is out.
    await until(() => ok(pod, 'chat.view'), (v: any) => v.busy, 'the turn to start');
    await until(async () => w.model.bodies.length, (n) => n >= 2, 'the second leg');
    assert.deepEqual(await ok(pod, 'chat.send', 'more'), { accepted: false }, 'a busy chat takes no second message');
    await ok(pod, 'chat.stop');
    const stopped = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy, 'the turn to stop');
    const reply = stopped.messages.at(-1);
    assert.equal(reply.role, 'assistant');
    assert.deepEqual([reply.text, reply.stopped], ['', true], 'the stopped bubble stays, marked');
    assert.ok(!JSON.stringify(stopped).includes('A very long answer.'));
    const counts = (await pod.ask('stopAndCountDelayedWrites')) as { before: number; after: number };
    assert.equal(counts.after, 0, 'a stopped pod keeps no chat timer');
  } finally {
    await w.close();
  }
});

test('chat: Follow on an article the pod does not hold proposes the story, and two ticks follow two stories that survive a restart', async () => {
  const articles = [{ _id: 'z1', title: 'Zelborg closes its old bridge', publication_name: 'Zelborg Courier', description_en: 'The bridge shuts for a year.', pubDate: new Date(Date.now() - 3_600_000).toISOString() }];
  const w = await world({ articles, model: { responder: chatResponder } });
  try {
    let pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });

    const asked = w.model.bodies.length;
    assert.equal((await call(pod, 'chat.open', { article: 'unknown-id' })).error?.code, 'not_found');
    assert.equal(w.model.bodies.length, asked, 'an unknown article reaches no model');

    // The feedback sheet hands its answers over, and the model is told they are saved already.
    await ok(pod, 'chat.open', { article: 'z1', feedback: { answers: [{ cause: 'config', question: 'Wrong place for me', answer: 'Germany' }], screen: 'Anything else?' } });
    const told = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.length > 0, 'the answer');
    assert.equal(told.messages[0].text, `I don't want articles like this: "Zelborg closes its old bridge". Help me adjust my suggestions.`);
    assert.match(JSON.stringify(w.model.bodies.slice(asked)), /FEEDBACK GIVEN.*Wrong place for me: Germany \(applied\)/);

    const opened = await ok(pod, 'chat.open', { article: 'z1', follow: true });
    assert.deepEqual(opened.openedOn, { kind: 'article', article: 'z1', title: 'Zelborg closes its old bridge' });
    const shown = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.some((m: any) => m.cards.some((c: any) => c.kind === 'follow')), 'the follow card');
    assert.deepEqual(shown.messages[0], { id: shown.messages[0].id, role: 'user', text: 'I want to follow this story.', cards: [] });
    const prompt = JSON.stringify(w.model.bodies.filter((b) => JSON.stringify(b).includes('SUGGESTION STATUS')));
    assert.match(prompt, /Zelborg Courier/);
    assert.match(prompt, /NOT one of your personalized suggestions/);
    const card = shown.messages.flatMap((m: any) => m.cards).find((c: any) => c.kind === 'follow');
    assert.deepEqual([card.options.map((o: any) => o.label), card.status], [TRACK_OPTIONS.map((o) => o.label), 'pending']);

    assert.equal((await call(pod, 'chat.act', { type: 'follow', card: card.id, labels: ['Not an option'] })).error?.code, 'bad_input');
    const acted = await ok(pod, 'chat.act', { type: 'follow', card: card.id, labels: [TRACK_OPTIONS[0].label, TRACK_OPTIONS[1].label] });
    const after = acted.messages.flatMap((m: any) => m.cards).find((c: any) => c.id === card.id);
    assert.deepEqual(after.options.map((o: any) => o.outcome ?? null), ['following', 'following', null]);
    assert.equal(after.status, 'followed');
    assert.deepEqual((await ok(pod, 'followed.list')).stories.map((s: any) => s.title).sort(), [TRACK_OPTIONS[0].label, TRACK_OPTIONS[1].label].sort());
    assert.equal((await call(pod, 'chat.act', { type: 'dismissFollow', card: card.id })).error?.code, 'card_expired');
    await pod.ask('stop');

    pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const back = (await ok(pod, 'chat.view')).messages.flatMap((m: any) => m.cards).find((c: any) => c.id === card.id);
    assert.deepEqual([back.status, back.options.map((o: any) => o.outcome ?? null)], ['followed', ['following', 'following', null]]);
  } finally {
    await w.close();
  }
});

test('chat: with no AI service it refuses to open and sends nothing', async () => {
  const w = await world({ config: { ai: null } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const reply = await call(pod, 'chat.open', { page: 'feed' });
    assert.equal(reply.error?.code, 'no_ai_service');
    assert.equal((await call(pod, 'chat.send', 'hello')).error?.code, 'no_ai_service');
    assert.equal(w.model.bodies.length, 0);
  } finally {
    await w.close();
  }
});

test('chat: after a restart, Follow this story starts a new conversation and leaves the saved one as it was', async () => {
  const articles = [{ _id: 'z1', title: 'Zelborg closes its old bridge', publication_name: 'Zelborg Courier', description_en: 'The bridge shuts for a year.', pubDate: new Date(Date.now() - 3_600_000).toISOString() }];
  const w = await world({ articles, model: { responder: chatResponder } });
  try {
    let pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'chat.open', { page: 'feed' });
    await ok(pod, 'chat.send', 'Hello there');
    const old = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.at(-1)?.role === 'assistant', 'the first reply');
    await pod.ask('stop');

    pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const opened = await ok(pod, 'chat.open', { article: 'z1', follow: true });
    assert.notEqual(opened.conversationId, old.conversationId, 'Follow this story opens its own conversation');
    const shown = await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && v.messages.some((m: any) => m.cards.some((c: any) => c.kind === 'follow')), 'the follow card');
    assert.equal(shown.messages[0].text, 'I want to follow this story.');
    const earlier = (await ok(pod, 'chat.older')).messages;
    assert.deepEqual(earlier.map((m: any) => m.text), old.messages.map((m: any) => m.text), 'the saved thread is untouched');
  } finally {
    await w.close();
  }
});

test('chat: two opens at once share one new conversation', async () => {
  const w = await world({ model: { responder: chatResponder } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const [a, b] = await Promise.all([ok(pod, 'chat.open', { page: 'feed' }), ok(pod, 'chat.open', { page: 'feed' })]);
    assert.equal(a.conversationId, b.conversationId);
    assert.equal(await pod.ask('rowCount', 'conversations'), 1, 'no second conversation was made');
  } finally {
    await w.close();
  }
});

test('chat: a fact card offers Replace only where the client would replace, and a target it cannot read is card_blocked', async () => {
  const w = await world({ model: { responder: chatResponder } });
  try {
    let pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const a = (await pod.ask('plantFact', { statement: 'Works as a chess coach', attribute: 'profession' })) as { id: string };
    const b = (await pod.ask('plantFact', { statement: 'Works as a bus driver', attribute: 'profession' })) as { id: string };
    await ok(pod, 'chat.open', { page: 'profile' });
    await ok(pod, 'chat.send', `I follow Zelborg rowing, replacing ${a.id} as profession, replacing ${b.id} as profession`);
    const cardsOf = (v: any) => v.messages.flatMap((m: any) => m.cards).filter((c: any) => c.kind === 'facts');
    const staged = cardsOf(await until(() => ok(pod, 'chat.view'), (v: any) => !v.busy && cardsOf(v).length === 2, 'the two fact cards'));
    assert.deepEqual(staged.map((c: any) => c.replaces), [{ id: a.id, statement: 'Works as a chess coach' }, { id: b.id, statement: 'Works as a bus driver' }]);
    await pod.ask('stop');

    // Before the cards are drawn again, one target becomes a home fact and the other is removed.
    pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('patchRow', { table: 'facts', id: a.id, raw: { questionnaire_attribute: 'home' } });
    await ok(pod, 'profile.removeFacts', [b.id]);
    const [refused, gone] = cardsOf(await ok(pod, 'chat.view'));

    // A home fact is only replaced by a home fact: the client makes this card an ordinary add, so no Replace is shown.
    assert.equal(refused.replaces, null);
    await ok(pod, 'chat.act', { type: 'saveFacts', card: refused.id, option: 0 });
    assert.deepEqual((await ok(pod, 'profile.get')).facts.map((f: any) => f.statement).sort(), ['Follows Zelborg rowing', 'Works as a chess coach']);

    // A target that cannot be read blocks the tap with its own code, never card_expired.
    assert.equal(gone.replaces, null);
    assert.equal((await call(pod, 'chat.act', { type: 'saveFacts', card: gone.id, option: 0 })).error?.code, 'card_blocked');
  } finally {
    await w.close();
  }
});
