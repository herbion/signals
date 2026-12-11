import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { processChangeEvent } from '../src/rules/ruleProcessor.js';
import * as rulesRepo from '../src/rules/rules.repository.js';
import { createTestDb } from './testDb.js';

const CREATED = { type: 'group', operator: 'AND', children: [{ type: 'condition', operator: 'event_type_created' }] };
const OLHA = '+380500000001';
const PETRO = '+380500000002';

function setup() {
  const db = createTestDb();
  db.prepare(
    `INSERT INTO signal_settings (id, signal_api_base_url, bot_number, grouping_enabled)
     VALUES (1, 'http://signal-api:8080', '+15550000000', 0)`
  ).run();
  db.prepare('INSERT INTO openproject_settings (id, base_url) VALUES (1, ?)').run('http://op.local');
  return db;
}

function addContact(db, name, number, openprojectUserId) {
  const info = db
    .prepare(`INSERT INTO contacts (name, type, signal_identifier, openproject_user_id) VALUES (?, 'individual', ?, ?)`)
    .run(name, number, openprojectUserId);
  return Number(info.lastInsertRowid);
}

function notifyAssignee(db, excludedContactIds) {
  return rulesRepo.create(db, {
    name: '🔍 Notify assignee',
    enabled: true,
    conditionTree: CREATED,
    actionRecipientMode: 'dynamic',
    actionRecipientDynamicRelation: 'assignee',
    messageTemplate: 'more work #{id}',
    commentTemplate: 'Повідомлено: {recipient_name}',
    excludedContactIds,
  });
}

const assignedTo = (userId, id = 77) => ({
  snapshot: { id, customFields: {}, assignee: { id: userId, name: `user ${userId}` } },
  changeSet: [],
  eventType: 'created',
});

function captureFetch() {
  const calls = [];
  mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return { ok: true, status: 201, text: async () => '' };
  });
  return calls;
}

test('excluded contacts round-trip through the repository', () => {
  const db = setup();
  const olha = addContact(db, 'Ольга', OLHA, 10);
  const rule = notifyAssignee(db, [olha, String(olha), 'junk']);
  assert.deepEqual(rule.excluded_contact_ids, [olha]);

  const cleared = rulesRepo.update(db, rule.id, {
    name: rule.name,
    conditionTree: CREATED,
    actionRecipientMode: 'dynamic',
    actionRecipientDynamicRelation: 'assignee',
    messageTemplate: 'x',
    excludedContactIds: [],
  });
  assert.deepEqual(cleared.excluded_contact_ids, []);
  assert.equal(db.prepare('SELECT excluded_contact_ids FROM rules').get().excluded_contact_ids, null);
});

test('an excluded assignee gets nothing, logged as muted with the reason', async (t) => {
  const calls = captureFetch();
  t.after(() => mock.restoreAll());
  const db = setup();
  const olha = addContact(db, 'Ольга', OLHA, 10);
  notifyAssignee(db, [olha]);

  await processChangeEvent(db, assignedTo(10));

  assert.equal(calls.length, 0, 'no Signal send and no comment-back');
  const row = db.prepare('SELECT status, recipient, error_message FROM message_log').get();
  assert.equal(row.status, 'muted');
  assert.equal(row.recipient, OLHA);
  assert.match(row.error_message, /Ольга has this rule switched off/);
});

test('everyone else is still notified', async (t) => {
  const calls = captureFetch();
  t.after(() => mock.restoreAll());
  const db = setup();
  const olha = addContact(db, 'Ольга', OLHA, 10);
  addContact(db, 'Петро', PETRO, 11);
  notifyAssignee(db, [olha]);

  await processChangeEvent(db, assignedTo(11));

  const sends = calls.filter((c) => c.url.includes('/v2/send'));
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].body.recipients, [PETRO]);
  assert.equal(db.prepare('SELECT status FROM message_log WHERE recipient = ?').get(PETRO).status, 'sent');
});

test('the exclusion is per rule: other rules still reach that person', async (t) => {
  const calls = captureFetch();
  t.after(() => mock.restoreAll());
  const db = setup();
  const olha = addContact(db, 'Ольга', OLHA, 10);
  notifyAssignee(db, [olha]);
  rulesRepo.create(db, {
    name: 'другe правило',
    enabled: true,
    conditionTree: CREATED,
    actionRecipientMode: 'dynamic',
    actionRecipientDynamicRelation: 'assignee',
    messageTemplate: 'other #{id}',
  });

  await processChangeEvent(db, assignedTo(10));

  const sends = calls.filter((c) => c.url.includes('/v2/send'));
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body.message, 'other #77');
});

test('a contact sharing an excluded number is excluded too', async (t) => {
  const calls = captureFetch();
  t.after(() => mock.restoreAll());
  const db = setup();
  const olha = addContact(db, 'Ольга', OLHA, 10);
  addContact(db, 'Ольга (робочий)', OLHA, 12);
  notifyAssignee(db, [olha]);

  await processChangeEvent(db, assignedTo(12));

  assert.equal(calls.length, 0);
  assert.equal(db.prepare('SELECT status FROM message_log').get().status, 'muted');
});
