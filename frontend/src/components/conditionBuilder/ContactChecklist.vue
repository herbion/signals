<script setup>
import { computed, ref } from 'vue';

// A filterable list of individual contacts to tick, holding contact ids.
// Used for a rule's "only these contacts" and "never these contacts".
// Groups are left out: a person-resolving rule never resolves to one.
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  contacts: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue']);

const filter = ref('');
const people = computed(() => props.contacts.filter((c) => c.type !== 'group'));

// Ticked contacts first, and always shown whatever the filter says, so what
// is selected never disappears from view.
const visible = computed(() => {
  const q = filter.value.trim().toLowerCase();
  const ticked = new Set(props.modelValue);
  return people.value
    .filter((c) => ticked.has(c.id) || !q || `${c.name} ${c.signal_identifier}`.toLowerCase().includes(q))
    .sort((a, b) => Number(ticked.has(b.id)) - Number(ticked.has(a.id)));
});

function toggle(id, checked) {
  const next = new Set(props.modelValue);
  if (checked) next.add(id);
  else next.delete(id);
  emit('update:modelValue', [...next]);
}
</script>

<template>
  <div>
    <input v-model="filter" placeholder="Filter contacts&hellip;" style="width: 100%" />
    <div class="list">
      <label v-for="c in visible" :key="c.id" class="item">
        <input type="checkbox" style="width: auto" :checked="modelValue.includes(c.id)" @change="toggle(c.id, $event.target.checked)" />
        {{ c.name }} <span class="muted-id">{{ c.signal_identifier }}</span>
      </label>
      <p v-if="!visible.length" class="empty">No contacts match.</p>
    </div>
  </div>
</template>

<style scoped>
.list {
  max-height: 11rem; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px;
  padding: 0.3rem 0.5rem; margin-top: 0.4rem; background: var(--surface);
}
.item { display: flex; align-items: center; gap: 0.4rem; font-weight: normal; margin: 0.15rem 0; }
.muted-id { color: var(--text-muted); font-size: 0.75rem; font-family: monospace; }
.empty { color: var(--text-muted); font-size: 0.8rem; margin: 0.2rem 0; }
</style>
