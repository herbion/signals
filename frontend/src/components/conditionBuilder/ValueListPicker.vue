<script setup>
import { computed } from 'vue';

// A condition value that may be one value or several ("is one of"). Stored as
// a scalar while there is one -- so rules saved before lists existed, and the
// common single-value case, keep exactly their old shape -- and as an array
// from the second value on. An empty selection is '' (the "pick a value"
// state), never [] -- the backend refuses an empty list.
const props = defineProps({
  modelValue: { type: [String, Number, Array], default: '' },
  // [{ id, name }] from the metadata cache, or null to fall back to typing.
  options: { type: Array, default: null },
  placeholder: { type: String, default: 'value' },
});
const emit = defineEmits(['update:modelValue']);

const list = computed(() => {
  const v = props.modelValue;
  if (Array.isArray(v)) return v;
  return v === '' || v === null || v === undefined ? [] : [v];
});

const remaining = computed(() =>
  (props.options ?? []).filter((opt) => !list.value.some((v) => String(v) === String(opt.id)))
);

function labelFor(value) {
  return props.options?.find((opt) => String(opt.id) === String(value))?.name ?? String(value);
}

function emitList(next) {
  emit('update:modelValue', next.length === 0 ? '' : next.length === 1 ? next[0] : next);
}

function add(value) {
  const text = String(value ?? '').trim();
  if (!text || list.value.some((v) => String(v) === text)) return;
  emitList([...list.value, value]);
}

function remove(index) {
  emitList(list.value.filter((_, i) => i !== index));
}

function onPick(event) {
  add(event.target.value);
  event.target.value = '';
}

function onEnter(event) {
  add(event.target.value);
  event.target.value = '';
}
</script>

<template>
  <!-- No dropdown data and a single value: the plain text box it always was. -->
  <input
    v-if="!options && list.length <= 1"
    :placeholder="placeholder"
    :value="list[0] ?? ''"
    @input="emitList($event.target.value === '' ? [] : [$event.target.value])"
  />

  <span v-else class="picker">
    <span v-for="(value, i) in list" :key="`${value}-${i}`" class="chip">
      {{ labelFor(value) }}
      <button type="button" class="chip-x" :title="`Remove ${labelFor(value)}`" @click="remove(i)">&times;</button>
    </span>
    <select v-if="options" value="" :disabled="!remaining.length" @change="onPick">
      <option value="" disabled>{{ list.length ? '+ or…' : `${placeholder}…` }}</option>
      <option v-for="opt in remaining" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
    </select>
    <input v-else :placeholder="`+ ${placeholder}, Enter`" @keydown.enter.prevent="onEnter" />
  </span>
</template>

<style scoped>
.picker { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 0.3rem; }
.chip {
  display: inline-flex; align-items: center; gap: 0.2rem; background: var(--primary-soft);
  border: 1px solid var(--border); border-radius: 999px; padding: 0.1rem 0.25rem 0.1rem 0.6rem; font-size: 0.85rem;
}
.chip-x {
  background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 1rem; line-height: 1;
  padding: 0 0.2rem;
}
.chip-x:hover { color: var(--danger); }
</style>
