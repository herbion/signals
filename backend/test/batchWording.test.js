import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { splitForBatch } from '../src/rules/batchWording.js';
import { processChangeEvent } from '../src/rules/ruleProcessor.js';
import { dispatchDueBatches } from '../src/signal/outboundDispatcher.js';
import * as rulesRepo from '../src/rules/rules.repository.js';
import { createTestDb } from './testDb.js';

const READY = '✅ Ваша довідка **{customField1}** для **{customField21}** → Готова';
const TASK = '\n**{type}** → "{subject}"\n🔗 ||{url}||';

const split = (main, variant) => splitForBatch({ message_template: main, message_variants: [variant] }, variant);

test('an opener on the same line is separated from the shared text', () => {
  const tail = 'довідка **{customField1}** для **{customField21}** → Готова';
  assert.deepEqual(split(READY, `🏗️ Будівництво завершено: ваша ${tail}`), {
    opener: '🏗️ Будівництво завершено:',
    mainOpener: null,
    content: READY,
  });
  assert.equal(split(READY, `🏆 Перемога! Ваша ${tail}`).opener, '🏆 Перемога!');
  assert.equal(split(READY, `🪄 Сталося диво: ${tail}`).opener, '🪄 Сталося диво:');
  assert.equal(split(READY, `🏁 Фініш! Ваша ${tail}, можна забирати`).opener, '🏁 Фініш!');
  assert.equal(split(READY, `🆕 Є нова ${tail}`).opener, '🆕 Є нова', 'a word is never cut in half');
});

test('a main template with its own opening line loses it in the item', () => {
  const main = `🎉 Вітаю${TASK}`;
  const variant = `🦆 Кря. Перекладаю: тримайте задачу${TASK}`;
  const rule = { message_template: main, message_variants: [variant] };
  const content = TASK.trimStart();
  assert.equal(splitForBatch(rule, variant).opener, '🦆 Кря. Перекладаю: тримайте задачу');
  assert.equal(splitForBatch(rule, variant).content, content);
  assert.deepEqual(splitForBatch(rule, main), { opener: '🎉 Вітаю', content });
});

test('opening lines that end in the same word are still cut at the line break', () => {
  const main = `🎉 Для Вас знайшлося ще більше роботи${TASK}`;
  assert.deepEqual(split(main, `🎷 Трохи джазу, багато роботи${TASK}`), {
    opener: '🎷 Трохи джазу, багато роботи',
    mainOpener: '🎉 Для Вас знайшлося ще більше роботи',
    content: TASK.trimStart(),
  });
  // A line end holding a variable belongs to the item, so it stays.
  assert.equal(split('✅ Готово: {subject}\n{url}', '🎷 Ура! Готово: {subject}\n{url}').content, '✅ Готово: {subject}\n{url}');
});

test('nothing is split when a variable would be lost, or without variants', () => {
  assert.equal(split('✅ {subject} готово', '🎉 {assignee}, тримайте: {subject} готово'), null);
  assert.equal(split('✅ {subject} готово', '🎉 {subject} готово, див. {url}'), null);
  assert.equal(split('✅ {subject} готово {url}', '🎉 {subject} готово'), null);
  assert.equal(splitForBatch({ message_template: READY, message_variants: [] }, READY), null);
});

const CREATED = { type: 'group', operator: 'AND', children: [{ type: 'condition', operator: 'event_type_created' }] };

async function sendBatch(t, { variants, names }) {
  const sent = [];
  mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push(JSON.parse(options.body).message);
    return { ok: true, status: 201, text: async () => '' };
  });
  // Each send draws the next variant, so every row has a different opener.
  let draw = 0;
  mock.method(Math, 'random', () => (++draw + 0.5) / (variants.length + 1));
  t.after(() => mock.restoreAll());

  const db = createTestDb();
  db.prepare(
    `INSERT INTO signal_settings (id, signal_api_base_url, bot_number, text_mode, grouping_enabled, grouping_window_seconds)
     VALUES (1, 'http://signal-api:8080', '+15550000000', 'normal', 1, 0)`
  ).run();
  rulesRepo.create(db, {
    name: 'r',
    enabled: true,
    conditionTree: CREATED,
    actionRecipientMode: 'raw',
    actionRecipientRaw: '+380000000001',
    messageTemplate: '✅ Ваша довідка {subject} → Готова',
    messageVariants: variants,
  });
  for (const [i, subject] of names.entries()) {
    await processChangeEvent(db, {
      snapshot: { id: i + 1, subject, customFields: {} },
      changeSet: [],
      eventType: 'created',
    });
  }
  await dispatchDueBatches(db);
  return sent;
}

const VARIANTS = ['⏳ Вчасно: ваша довідка {subject} → Готова', '🏗️ Завершено: ваша довідка {subject} → Готова'];

test('a grouped message has one opener, then the plain items', async (t) => {
  const sent = await sendBatch(t, { variants: VARIANTS, names: ['Форма 5', 'Форма 6'] });
  assert.deepEqual(sent, [
    '📬 2 updates\n\n⏳ Вчасно:\n\n✅ Ваша довідка Форма 5 → Готова\n\n✅ Ваша довідка Форма 6 → Готова',
  ]);
});

test('a message that is alone keeps its full wording', async (t) => {
  const sent = await sendBatch(t, { variants: VARIANTS, names: ['Форма 5'] });
  assert.deepEqual(sent, ['⏳ Вчасно: ваша довідка Форма 5 → Готова']);
});
