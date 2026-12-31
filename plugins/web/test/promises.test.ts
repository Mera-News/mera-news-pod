import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { aiLine, welcomeKey } from '../site/lib/ai-words';
import { t } from '../site/lib/i18n';

// No page may promise more than the code does. docs/privacy.md holds the full list of what leaves.
const says = (key: string, ...words: RegExp[]) => {
  for (const word of words) assert.match(t(key, { mb: '1' }), word, key);
};
const never = (key: string, word: RegExp) => assert.doesNotMatch(t(key, { count: 2 }), word, key);

test('the lists of what a news server gets are whole', () => {
  for (const key of ['web.newsServer.screen.getsValue', 'web.start.rules.leaves', 'web.guides.privacy.mera-labs.body']) {
    says(key, /topics/i, /followed stories/i, /searches/i, /places/i, /language/i, /publications/i, /articles you open|opened articles/i);
  }
  for (const key of ['web.newsServer.connect.owner', 'web.newsServer.screen.ownerSees']) says(key, /topics/, /searches/, /places/, /articles you open/);
});

test("publishers' pictures are named where the internet is", () => {
  for (const key of ['web.newsServer.choice.meraInternet', 'web.newsServer.choice.ownInternet', 'web.start.rules.leaves', 'web.start.rules.leavesOwn', 'web.guides.privacy.what-goes-out.steps.3', 'web.guides.privacy.all-at-home.body']) {
    says(key, /pictures/i);
  }
});

test('nothing promises more: what stays, what is kept, who reads', () => {
  never('web.start.rules.rule', /no news server/i);
  never('web.start.rules.stays', /places|you tell/i);
  never('web.guides.welcome.stays-here.reveal.about-you.text', /copy of them/i);
  never('web.guides.privacy.who-reads.beforeAfter.before', /\bwe\b/i);
  for (const key of ['tutorials.chapters.facts.slides.profile-or-story.reveal.follow.text', 'tutorials.chapters.following.slides.what-it-is.body', 'hygiene.effectFollowInstead']) never(key, /no AI reads/i);
  for (const key of ['library.stats.counted', 'shareStats.card.privacyMine']) never(key, /nothing left/i);
  never('web.article.readingHistory', /never see/i);
  never('onboarding.v2.facts.securedBody', /stays/i);
  says('web.settings.data.profileBody', /Your chats with Mera stay\./);
  // Mera's own answer about data describes the phone app, so the site does not invite the question.
  never('meraIntro.settings', /data/i);
});

test('the memory the own news server needs is the highest measured, and says when', () => {
  for (const key of ['web.newsServer.cost.memory', 'web.newsServer.choice.ownNeed', 'web.newsServer.choice.ownNeedUnknown']) says(key, /1\.4 GB (of memory )?during first setup/);
  assert.match(readFileSync(path.join(__dirname, '..', '..', '..', 'README.md'), 'utf8'), /1\.4 GB of memory during the first setup/);
});

test('"stays on this computer" is said only when it is so', () => {
  const ai = (host: string, model = 'llama3.2', relevanceModel = model) => ({ host, model, relevanceModel });
  const here = ai('127.0.0.1:11434');
  assert.equal(aiLine(here, true), 'What you write to Mera stays on this computer.');
  assert.match(aiLine(here, false), /Places and searches from it go to your news server\.$/);
  assert.equal(welcomeKey(here, true), 'web.chat.welcomeShareLocal');
  assert.equal(welcomeKey(here, false), 'web.chat.welcomeShareNews');
  assert.equal(aiLine(ai('ai.example'), true), 'What you write to Mera goes to ai.example.');
  assert.equal(welcomeKey(ai('ai.example'), true), 'web.chat.welcomeShare');
  // A program on this computer can run a model on its maker's servers.
  for (const cloud of [ai('127.0.0.1:11434', 'gpt-oss:120b-cloud'), ai('localhost:11434', 'llama3.2', 'glm-5:cloud')]) {
    assert.match(aiLine(cloud, true), /leaves this computer/);
    assert.equal(welcomeKey(cloud, true), 'web.chat.welcomeShare');
  }
  for (const key of ['web.chat.welcomeShare', 'web.chat.welcomeShareLocal', 'web.chat.welcomeShareNews']) never(key, /undefined/);
  says('web.chat.welcomeShare', /AI service reads it/);
  says('web.chat.welcomeShareNews', /go to your news server/);
});

test('nothing says followed stories grow without saying what they need', () => {
  for (const key of ['tutorials.chapters.following.slides.what-it-is.body', 'tutorials.chapters.facts.slides.profile-or-story.reveal.follow.text', 'hygiene.effectFollowInstead']) says(key, /AI service is set/);
  never('onboarding.v2.trial.withNewsLine', /followed/i);
  says('web.profile.noTopics', /AI service/);
});
