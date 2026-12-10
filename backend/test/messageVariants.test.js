import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { processChangeEvent, pickMessageTemplate } from '../src/rules/ruleProcessor.js';
import * as rulesRepo from '../src/rules/rules.repository.js';
import { createTestDb } from './testDb.js';

const CREATED = { type: 'group', operator: 'AND', children: [{ type: 'condition', operator: 'event_type_created' }] };

function setup() {
  const db = createTestDb();
  db.prepare(
    `INSERT INTO signal_settings (id, signal_api_base_url, bot_number, grouping_enabled)
     VALUES (1, 'http://signal-api:8080', '+15550000000', 0)`
  ).run();
  db.prepare('INSERT INTO openproject_settings (id, base_url) VALUES (1, ?)').run('http://op.local');
  return db;
}

function createRule(db, overrides = {}) {
  return rulesRepo.create(db, {
    name: 'r',
    enabled: true,
    conditionTree: CREATED,
    actionRecipientMode: 'raw',
    actionRecipientRaw: '+380000000001',
    messageTemplate: 'main #{id}',
    ...overrides,
  });
}

test('pickMessageTemplate draws from the main template and every variant', () => {
  const rule = { message_template: 'a', message_variants: ['b', 'c'] };
  assert.equal(pickMessageTemplate(rule, () => 0), 'a');
  assert.equal(pickMessageTemplate(rule, () => 0.5), 'b');
  assert.equal(pickMessageTemplate(rule, () => 0.99), 'c');
  assert.equal(pickMessageTemplate(rule, () => 1), 'c', 'an out-of-range random still lands on a template');
});

test('a rule without variants always sends its main template', () => {
  assert.equal(pickMessageTemplate({ message_template: 'a', message_variants: [] }, () => 0.9), 'a');
  assert.equal(pickMessageTemplate({ message_template: 'a' }, () => 0.9), 'a');
});

test('variants round-trip through the repository, blanks dropped', () => {
  const db = setup();
  const rule = createRule(db, { messageVariants: ['one {id}', '  ', '', 'two'] });
  assert.deepEqual(rule.message_variants, ['one {id}', 'two']);

  const cleared = rulesRepo.update(db, rule.id, {
    name: 'r',
    conditionTree: CREATED,
    actionRecipientMode: 'raw',
    actionRecipientRaw: '+380000000001',
    messageTemplate: 'main',
    messageVariants: [],
  });
  assert.deepEqual(cleared.message_variants, []);
  assert.equal(db.prepare('SELECT message_variants FROM rules WHERE id = ?').get(rule.id).message_variants, null);
});

test('a malformed variants blob reads as no variants, not a broken rule', () => {
  const db = setup();
  const rule = createRule(db);
  db.prepare("UPDATE rules SET message_variants = '{not json' WHERE id = ?").run(rule.id);
  assert.deepEqual(rulesRepo.getById(db, rule.id).message_variants, []);
});

test('each send renders one of the variants', async (t) => {
  const sent = [];
  mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push(JSON.parse(options.body).message);
    return { ok: true, status: 201, text: async () => '' };
  });
  mock.method(Math, 'random', () => 0.99);
  t.after(() => mock.restoreAll());

  const db = setup();
  createRule(db, { messageVariants: ['variant #{id}'] });
  await processChangeEvent(db, { snapshot: { id: 42, customFields: {} }, changeSet: [], eventType: 'created' });

  assert.deepEqual(sent, ['variant #42']);
  assert.equal(db.prepare('SELECT content FROM message_log').get().content, 'variant #42');
});

test('migration 021 seeds the Notify assignee rule once, and only that rule', () => {
  const db = setup();
  const target = createRule(db, { name: '🔍 Notify assignee' });
  const other = createRule(db, { name: 'something else' });
  const edited = createRule(db, { name: '🔍 Notify assignee', messageVariants: ['mine'] });

  const sql = fs.readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'db', 'migrations', '021_rule_message_variants.sql'),
    'utf8'
  );
  db.exec(sql.slice(sql.indexOf('UPDATE rules')));

  const variants = rulesRepo.getById(db, target.id).message_variants;
  assert.ok(variants.length >= 5);
  for (const v of variants) assert.match(v, /\n\*\*\{type\}\*\* → "\{subject\}"\n🔗 \|\|\{url\}\|\|$/);
  assert.deepEqual(rulesRepo.getById(db, other.id).message_variants, []);
  assert.deepEqual(rulesRepo.getById(db, edited.id).message_variants, ['mine'], 'existing variants are kept');
});
