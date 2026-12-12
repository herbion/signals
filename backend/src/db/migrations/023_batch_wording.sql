-- Migration 023: one opening line per grouped message, not one per item.
--
-- Message variants (migration 021) made every item of a grouped "📬 3 updates"
-- message arrive with its own joke. A queued row now also carries its template
-- split in two, both already rendered (see rules/batchWording.js), so the
-- dispatcher can show one opener and then the plain items under it.
--
-- batch_content: the item as the rule's main template words it.
-- batch_opener:  the opening line of the variant this row drew, if it has one.
-- Both NULL means "cannot be split": the row's `content` is used as it is,
-- which is also what rows queued before this migration get.
ALTER TABLE message_log ADD COLUMN batch_content TEXT;
ALTER TABLE message_log ADD COLUMN batch_opener TEXT;
