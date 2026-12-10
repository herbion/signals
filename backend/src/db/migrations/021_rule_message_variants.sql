-- Migration 021: alternative wordings for an outbound rule's message.
--
-- A rule that fires many times a day for the same person ("🔍 Notify
-- assignee") reads like a robot after the third identical ping. A rule can now
-- carry extra full templates next to `message_template`; each send picks one
-- of them at random (ruleProcessor.pickMessageTemplate). `message_template`
-- stays the required first variant, so every rule that existed before -- and
-- anything reading that column directly -- behaves exactly as it did.
--
-- A JSON array of template strings; NULL / [] means "only message_template".
ALTER TABLE rules ADD COLUMN message_variants TEXT;

-- The rule this was asked for. Matched by name, and only while it has no
-- variants yet, so a renamed rule or one edited since is left alone (add the
-- variants from the rule editor instead). Each one keeps the original's
-- second and third lines, so the type/subject/link still arrive in the same
-- place whichever opening line was drawn.
UPDATE rules
SET message_variants = json_array(
  '🎊 Чудові новини: роботи стало ще більше!' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🫡 Ви ж казали, що нудьгуєте? Тримайте' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🎁 Сюрприз! Це вам. Ні, повернути не можна' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '☕ Відкладіть каву, вона все одно вже холодна' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🏆 Ви виграли! Приз — ще одне завдання' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🙃 Хтось дуже у вас вірить. Аж занадто' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '📦 Доставка! Розписуватися не треба, тепер це ваше' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🧘 Глибокий вдих... На вас щойно щось призначили' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🚀 Кар''єрне зростання — це коли задач більше, а зарплата та сама' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||',
  '🔔 Дзинь! Вільний час скасовано' || char(10) || '**{type}** → "{subject}"' || char(10) || '🔗 ||{url}||'
)
WHERE name = '🔍 Notify assignee'
  AND message_variants IS NULL;
