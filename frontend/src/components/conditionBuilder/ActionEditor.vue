<script setup>
import { computed, ref } from 'vue';

const props = defineProps({
  // { actionRecipientMode, actionRecipientContactId, actionRecipientRaw,
  //   actionRecipientDynamicRelation, messageTemplate, messageVariants,
  //   commentTemplate, allowedContactIds, batchWindowSeconds }
  modelValue: { type: Object, required: true },
  contacts: { type: Array, default: () => [] },
  // openproject_settings.metadata_cache -- its customFields list is often
  // empty (/api/v3/custom_fields 404s on some versions), so the custom field
  // key can always be typed by hand as well.
  metadata: { type: Object, default: null },
});
const emit = defineEmits(['update:modelValue']);

const VARIABLES = [
  'id', 'subject', 'type', 'status', 'status_from', 'project', 'assignee', 'author', 'priority', 'url',
  'recipient_name',
];

const CUSTOM_FIELD_KEY = /^customField\d+$/;

// The relation select shows 'customField' for any customFieldNN key; the key
// itself is edited in the box next to it.
const relationKind = computed(() => {
  const relation = props.modelValue.actionRecipientDynamicRelation ?? 'author';
  return CUSTOM_FIELD_KEY.test(relation) || relation === 'customField' ? 'customField' : relation;
});
const customFieldKey = computed(() => {
  const relation = props.modelValue.actionRecipientDynamicRelation ?? '';
  return CUSTOM_FIELD_KEY.test(relation) ? relation : '';
});
const customFieldOptions = computed(() =>
  (props.metadata?.customFields ?? []).map((cf) => ({ key: `customField${cf.id}`, name: cf.name }))
);

function onRelationChange(event) {
  const kind = event.target.value;
  // A bare 'customField' is not a valid relation, so saving is refused until
  // a key is filled in -- a rule pointed at no field would match nobody.
  update({ actionRecipientDynamicRelation: kind === 'customField' ? customFieldKey.value || 'customField' : kind });
}

function onCustomFieldKeyInput(value) {
  const key = String(value ?? '').trim();
  update({ actionRecipientDynamicRelation: key || 'customField' });
}

// "Only these contacts" -- a testing limit. Individuals only: a group is
// never what a person-resolving rule resolves to.
const allowedIds = computed(() => props.modelValue.allowedContactIds ?? []);
const allowFilter = ref('');
const people = computed(() => props.contacts.filter((c) => c.type !== 'group'));
const visiblePeople = computed(() => {
  const q = allowFilter.value.trim().toLowerCase();
  return people.value.filter(
    (c) => allowedIds.value.includes(c.id) || !q || `${c.name} ${c.signal_identifier}`.toLowerCase().includes(q)
  );
});

function toggleAllowed(id, checked) {
  const next = new Set(allowedIds.value);
  if (checked) next.add(id);
  else next.delete(id);
  update({ allowedContactIds: [...next] });
}

// Edited in minutes, stored in seconds; blank / 0 = the global grouping window.
const batchMinutes = computed(() => {
  const seconds = props.modelValue.batchWindowSeconds;
  return seconds ? Math.round((seconds / 60) * 10) / 10 : '';
});

function onBatchMinutes(value) {
  const minutes = Number(value);
  update({ batchWindowSeconds: value !== '' && minutes > 0 ? Math.round(minutes * 60) : null });
}

function insertCommentVariable(name) {
  update({ commentTemplate: `${props.modelValue.commentTemplate ?? ''}${varLabel(name)}` });
}

function update(patch) {
  emit('update:modelValue', { ...props.modelValue, ...patch });
}

function onModeChange(event) {
  const mode = event.target.value;
  update({
    actionRecipientMode: mode,
    actionRecipientDynamicRelation:
      mode === 'dynamic' ? props.modelValue.actionRecipientDynamicRelation || 'author' : null,
  });
}

function varLabel(name) {
  return `{${name}}`;
}

// The message is `messageTemplate` (index 0) plus any number of alternative
// wordings in `messageVariants`; each send picks one at random. The variable
// and formatting buttons append to whichever box was focused last.
const variants = computed(() => props.modelValue.messageVariants ?? []);
const activeTemplate = ref(0);

function templateAt(index) {
  return index === 0 ? props.modelValue.messageTemplate ?? '' : variants.value[index - 1] ?? '';
}

function setTemplateAt(index, text) {
  if (index === 0) return update({ messageTemplate: text });
  const next = [...variants.value];
  next[index - 1] = text;
  update({ messageVariants: next });
}

function appendToActive(text) {
  const index = activeTemplate.value <= variants.value.length ? activeTemplate.value : 0;
  setTemplateAt(index, `${templateAt(index)}${text}`);
}

// A rule can carry dozens of wordings, so they are listed collapsed: one line
// each (the opener), with at most one opened into a textarea for editing.
// The whole list starts folded away behind a count.
const showVariants = ref(false);
const openVariant = ref(null); // template index (1-based) of the variant being edited
const variantFilter = ref('');

function firstLine(text) {
  return String(text ?? '').split('\n')[0].trim() || '(empty)';
}

const visibleVariants = computed(() => {
  const q = variantFilter.value.trim().toLowerCase();
  return variants.value
    .map((text, i) => ({ text, index: i + 1 }))
    .filter(({ text, index }) => index === openVariant.value || !q || text.toLowerCase().includes(q));
});

function toggleVariant(index) {
  if (openVariant.value === index) {
    openVariant.value = null;
    if (activeTemplate.value === index) activeTemplate.value = 0;
  } else {
    openVariant.value = index;
    activeTemplate.value = index;
  }
}

function addVariant() {
  // Starts as a copy of the main template: usually only the opening line
  // changes, and the variables underneath should stay the same.
  const index = variants.value.length + 1;
  update({ messageVariants: [...variants.value, props.modelValue.messageTemplate ?? ''] });
  showVariants.value = true;
  variantFilter.value = '';
  openVariant.value = index;
  activeTemplate.value = index;
}

function removeVariant(index) {
  update({ messageVariants: variants.value.filter((_, i) => i !== index - 1) });
  if (openVariant.value === index) openVariant.value = null;
  else if (openVariant.value > index) openVariant.value -= 1;
  activeTemplate.value = 0;
}

function insertVariable(name) {
  appendToActive(varLabel(name));
}

// Signal's inline markup, rendered only when Settings -> Signal ->
// "Message formatting" is set to Styled.
const FORMATS = [
  { label: 'Bold', markup: '**', sample: 'bold' },
  { label: 'Italic', markup: '*', sample: 'italic' },
  { label: 'Strikethrough', markup: '~', sample: 'struck' },
  { label: 'Spoiler', markup: '||', sample: 'spoiler' },
  { label: 'Monospace', markup: '`', sample: 'code' },
];

function insertFormat({ markup, sample }) {
  appendToActive(`${markup}${sample}${markup}`);
}
</script>

<template>
  <div>
    <div class="field">
      <label>Send to</label>
      <select :value="modelValue.actionRecipientMode ?? 'contact'" @change="onModeChange">
        <option value="dynamic">The person involved in the work package</option>
        <option value="contact">A specific contact</option>
        <option value="raw">A raw number / group id</option>
      </select>
    </div>

    <div v-if="(modelValue.actionRecipientMode ?? 'contact') === 'dynamic'" class="field">
      <select :value="relationKind" @change="onRelationChange">
        <option value="author">Author (who created the work package)</option>
        <option value="assignee">Assignee</option>
        <option value="customField">The person in a custom field (e.g. 👤Замовник)</option>
      </select>
      <template v-if="relationKind === 'customField'">
        <div class="cf-row">
          <select
            v-if="customFieldOptions.length"
            :value="customFieldKey"
            @change="onCustomFieldKeyInput($event.target.value)"
          >
            <option value="" disabled>Choose a custom field&hellip;</option>
            <option v-for="cf in customFieldOptions" :key="cf.key" :value="cf.key">{{ cf.name }} ({{ cf.key }})</option>
          </select>
          <input placeholder="customField19" :value="customFieldKey" @input="onCustomFieldKeyInput($event.target.value)" />
        </div>
        <p class="hint">
          How the field's value finds a contact depends on its type. A <strong>dropdown</strong> (e.g. 👤Замовник):
          the contact whose classification on the Contacts screen holds that option. A <strong>user</strong> field:
          the synced OpenProject user. A <strong>text</strong> field (a ПІБ): the contact whose name's words all appear
          in it, ranks ignored. No match, or more than one person, is logged as failed with the reason &mdash; never a
          guess.
        </p>
      </template>
      <p v-else class="hint">
        Resolved at send time by matching that OpenProject user to a contact. Run
        <strong>Contacts &rarr; Sync from OpenProject</strong> first so users have contacts with phone numbers;
        if a match is missing, the message is logged as failed with the reason.
      </p>
    </div>

    <div v-else-if="modelValue.actionRecipientMode === 'raw'" class="field">
      <input
        style="width: 100%"
        placeholder="+15551234567 or Signal group id"
        :value="modelValue.actionRecipientRaw"
        @input="update({ actionRecipientRaw: $event.target.value })"
      />
    </div>

    <div v-else class="field">
      <select
        :value="modelValue.actionRecipientContactId ?? ''"
        @change="update({ actionRecipientContactId: $event.target.value ? Number($event.target.value) : null })"
      >
        <option value="" disabled>Choose a contact&hellip;</option>
        <option v-for="c in contacts" :key="c.id" :value="c.id">{{ c.name }} ({{ c.type }})</option>
      </select>
    </div>

    <div class="field">
      <label>Only send to these contacts (optional, for testing)</label>
      <input v-model="allowFilter" placeholder="Filter contacts&hellip;" style="width: 100%" />
      <div class="allow-list">
        <label v-for="c in visiblePeople" :key="c.id" class="allow-item">
          <input
            type="checkbox"
            style="width: auto"
            :checked="allowedIds.includes(c.id)"
            @change="toggleAllowed(c.id, $event.target.checked)"
          />
          {{ c.name }} <span class="muted-id">{{ c.signal_identifier }}</span>
        </label>
        <p v-if="!visiblePeople.length" class="hint">No contacts match.</p>
      </div>
      <p class="hint">
        <template v-if="allowedIds.length">
          Limited to <strong>{{ allowedIds.length }}</strong> contact(s). Anyone else the rule resolves to is logged as
          suppressed (status <em>muted</em>, with the reason) and gets no message and no comment.
          <button type="button" class="link-btn" @click="update({ allowedContactIds: [] })">Clear limit</button>
        </template>
        <template v-else>Nothing ticked: the rule may message anyone it resolves to.</template>
      </p>
    </div>

    <div class="field">
      <label>Message template</label>
      <div class="var-buttons">
        <button v-for="v in VARIABLES" :key="v" type="button" class="var-btn" @click="insertVariable(v)">{{ varLabel(v) }}</button>
      </div>
      <div class="var-buttons">
        <button
          v-for="f in FORMATS"
          :key="f.label"
          type="button"
          class="var-btn fmt-btn"
          :title="`${f.label}: ${f.markup}text${f.markup}`"
          @click="insertFormat(f)"
        >
          {{ f.label }}
        </button>
      </div>
      <textarea
        rows="3"
        style="width: 100%"
        :class="{ 'active-template': variants.length && activeTemplate === 0 }"
        placeholder='e.g. **{type} #{id}** "{subject}" was closed&#10;{url}'
        :value="modelValue.messageTemplate"
        @focus="activeTemplate = 0"
        @input="update({ messageTemplate: $event.target.value })"
      ></textarea>
      <div v-if="variants.length" class="variants">
        <button type="button" class="variants-toggle" :aria-expanded="showVariants" @click="showVariants = !showVariants">
          <span class="chevron" :class="{ open: showVariants }">&#9656;</span>
          {{ variants.length }} other wording{{ variants.length === 1 ? '' : 's' }}
          <span class="muted-id">&mdash; one of {{ variants.length + 1 }} is picked at random for each message</span>
        </button>

        <div v-if="showVariants" class="variant-list">
          <input
            v-if="variants.length > 8"
            v-model="variantFilter"
            class="variant-filter"
            placeholder="Filter wordings&hellip;"
          />
          <div v-for="{ text, index } in visibleVariants" :key="index" class="variant" :class="{ open: openVariant === index }">
            <div class="variant-row">
              <button type="button" class="variant-line" :title="text" @click="toggleVariant(index)">
                <span class="variant-no">{{ index + 1 }}.</span> {{ firstLine(text) }}
              </button>
              <button type="button" class="link-btn" @click="toggleVariant(index)">
                {{ openVariant === index ? 'Done' : 'Edit' }}
              </button>
              <button type="button" class="link-btn danger" @click="removeVariant(index)">Remove</button>
            </div>
            <textarea
              v-if="openVariant === index"
              rows="3"
              style="width: 100%"
              :class="{ 'active-template': activeTemplate === index }"
              :value="text"
              @focus="activeTemplate = index"
              @input="setTemplateAt(index, $event.target.value)"
            ></textarea>
          </div>
          <p v-if="!visibleVariants.length" class="hint">No wording matches.</p>
        </div>
      </div>
      <button type="button" class="var-btn fmt-btn add-variant" @click="addVariant">+ Add another wording</button>
      <p v-if="variants.length" class="hint">Variable and formatting buttons insert into the highlighted box.</p>
      <p class="hint">
        <code>{url}</code> is a direct link to the work package in OpenProject. Formatting markup only renders if
        Settings &rarr; Signal &rarr; <strong>Message formatting</strong> is set to Styled.
        Custom fields are available as <code>{customField21}</code> and so on; <code>{recipient_name}</code> is the
        contact the message goes to.
      </p>
    </div>

    <div class="field">
      <label>Collect this rule's messages for (minutes, optional)</label>
      <input
        type="number"
        min="0"
        step="1"
        style="width: 8rem"
        placeholder="global"
        :value="batchMinutes"
        @input="onBatchMinutes($event.target.value)"
      />
      <p class="hint">
        Everything this rule sends one person within that time goes as <strong>one</strong> Signal message, counted from
        the first one. Blank uses the global grouping window (Settings &rarr; Signal). A window here batches even when
        global grouping is off. If something else is due to that person sooner, these go along with it.
      </p>
    </div>

    <div class="field">
      <label>Comment on the work package (optional)</label>
      <div class="var-buttons">
        <button v-for="v in VARIABLES" :key="v" type="button" class="var-btn" @click="insertCommentVariable(v)">{{ varLabel(v) }}</button>
      </div>
      <textarea
        rows="2"
        style="width: 100%"
        placeholder="e.g. Повідомлено в Signal: {recipient_name}"
        :value="modelValue.commentTemplate"
        @input="update({ commentTemplate: $event.target.value })"
      ></textarea>
      <p class="hint">
        Posted to the work package's activity once the Signal message has actually been sent &mdash; after the batch
        goes out, when batching applies &mdash; and never for a failed or suppressed one.
        Leave blank for no comment. The OpenProject API user needs the &ldquo;Add notes&rdquo; permission.
      </p>
    </div>
  </div>
</template>

<style scoped>
.var-buttons { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.4rem; }
.var-btn {
  background: var(--surface-2); border: 1px solid var(--border); border-radius: 4px; font-size: 0.75rem;
  padding: 0.15rem 0.4rem; cursor: pointer; font-family: monospace;
}
.var-btn:hover { background: var(--border); }
.fmt-btn { font-family: inherit; }
code { background: var(--surface-2); padding: 0.1rem 0.3rem; border-radius: 3px; font-size: 0.75rem; }
.allow-list {
  max-height: 11rem; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px;
  padding: 0.3rem 0.5rem; margin-top: 0.4rem; background: var(--surface);
}
.allow-item { display: flex; align-items: center; gap: 0.4rem; font-weight: normal; margin: 0.15rem 0; }
.muted-id { color: var(--text-muted); font-size: 0.75rem; font-family: monospace; }
.link-btn {
  background: none; border: none; padding: 0; color: var(--primary); text-decoration: underline;
  cursor: pointer; font-size: inherit;
}
.cf-row { display: flex; gap: 0.4rem; margin-top: 0.4rem; }
.cf-row > * { flex: 1; }
.variants { margin-top: 0.5rem; }
.variants-toggle {
  display: flex; align-items: baseline; gap: 0.4rem; width: 100%; text-align: left; background: var(--surface-2);
  border: 1px solid var(--border); border-radius: 4px; padding: 0.35rem 0.6rem; cursor: pointer;
  color: inherit; font: inherit; font-size: 0.85rem;
}
.variants-toggle:hover { background: var(--border); }
.chevron { display: inline-block; transition: transform 0.15s; }
.chevron.open { transform: rotate(90deg); }
.variant-list {
  border: 1px solid var(--border); border-top: none; border-radius: 0 0 4px 4px; padding: 0.4rem 0.5rem;
  max-height: 22rem; overflow-y: auto;
}
.variant-filter { width: 100%; margin-bottom: 0.4rem; }
.variant { border-radius: 4px; }
.variant.open { background: var(--surface-2); padding: 0.2rem 0.3rem 0.4rem; margin: 0.2rem 0; }
.variant-row { display: flex; align-items: center; gap: 0.6rem; min-height: 1.8rem; }
.variant-line {
  flex: 1; min-width: 0; text-align: left; background: none; border: none; padding: 0; cursor: pointer;
  color: inherit; font: inherit; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.variant-line:hover { color: var(--primary); }
.variant-no { color: var(--text-muted); font-size: 0.75rem; }
.link-btn.danger { color: var(--danger); }
.add-variant { margin-top: 0.5rem; }
.active-template { outline: 2px solid var(--primary); outline-offset: -1px; }
.hint { color: var(--text-muted); font-size: 0.8rem; margin: 0.4rem 0 0; }
</style>
