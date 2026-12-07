<template>
  <label class="mm-field" :class="$attrs.class" :style="$attrs.style"
    ><span v-if="label">{{ label }}</span
    ><span class="mm-input-wrap">
      <textarea
        v-if="type === 'textarea'"
        v-bind="inputAttrs()"
        :value="modelValue ?? ''"
        :required="required"
        ref="inputElement"
        data-mm-managed-validation
        :aria-invalid="invalid"
        :aria-describedby="describedBy()"
        @input="input"
        @blur="validate"
        @invalid.prevent="validate" /><input
        v-else
        v-bind="inputAttrs()"
        :type="type"
        :value="modelValue ?? ''"
        :required="required"
        ref="inputElement"
        data-mm-managed-validation
        :aria-invalid="invalid"
        :aria-describedby="describedBy()"
        @input="input"
        @blur="validate"
        @invalid.prevent="validate" /><button
        v-if="canClear()"
        type="button"
        class="mm-button mm-button-ghost"
        :aria-label="t('components.clearField', { label: label || t('components.field') })"
        @click="clear"
      >
        <BaseIcon name="close" /></button
      ><button
        v-if="icon"
        type="button"
        class="mm-button mm-button-ghost"
        :title="iconTooltip"
        :aria-label="iconTooltip || t('components.openLink')"
        @click="emit('iconClick')"
      >
        <BaseIcon name="arrow" /></button></span
    ><small :id="errorId" v-if="error" class="mm-error" role="alert">{{
      error.startsWith('components.') ? t(error) : error
    }}</small
    ><slot
  /></label>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import BaseIcon from './BaseIcon.vue';
import { onBeforeUnmount, onMounted, ref, useAttrs, useId, watch } from 'vue';
import { validityMessage } from '../validation/nativeConstraints';
defineOptions({ inheritAttrs: false });
type Rule = (value: string) => boolean | string | Promise<boolean | string>;
const props = withDefaults(
  defineProps<{
    label?: string;
    modelValue?: string;
    customRules?: Rule;
    icon?: string;
    iconTooltip?: string;
    required?: boolean;
    cursorTooltip?: string;
    iconCursor?: string;
    type?: string;
    clearable?: boolean;
  }>(),
  { required: false, type: 'text', clearable: true },
);
const emit = defineEmits<{ 'update:modelValue': [value: string]; iconClick: [] }>();
const error = ref('');
const invalid = ref(false);
const attrs = useAttrs();
const errorId = useId();
const inputElement = ref<HTMLInputElement | HTMLTextAreaElement>();
let form: HTMLFormElement | null = null;
onMounted(() => {
  form = inputElement.value?.form ?? null;
  form?.addEventListener('reset', resetValidation);
});
onBeforeUnmount(() => form?.removeEventListener('reset', resetValidation));
function describedBy() {
  return (
    [attrs['aria-describedby'], error.value ? errorId : undefined].filter(Boolean).join(' ') ||
    undefined
  );
}
watch(
  () => props.modelValue,
  () => {
    if (invalid.value) void validate();
  },
  { flush: 'post' },
);
function inputAttrs() {
  const { class: _class, style: _style, ...rest } = attrs;
  void _class;
  void _style;
  return rest;
}
function canClear() {
  const readOnly = attrs.readonly === '' || Boolean(attrs.readonly);
  const disabled = attrs.disabled === '' || Boolean(attrs.disabled);
  return props.clearable && Boolean(props.modelValue) && !readOnly && !disabled;
}
function clear() {
  emit('update:modelValue', '');
  error.value = '';
  invalid.value = false;
}
function input(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}
async function validate() {
  const value = props.modelValue || '';
  const result =
    props.required && !value.trim()
      ? 'components.required'
      : ((inputElement.value && validityMessage(inputElement.value)) ??
        (await props.customRules?.(value)));
  invalid.value = result === false || typeof result === 'string';
  error.value =
    result === false ? 'components.invalidValue' : typeof result === 'string' ? result : '';
  return !invalid.value;
}
async function hasErrors() {
  return !(await validate());
}
async function resetValidation() {
  invalid.value = false;
  error.value = '';
}
defineExpose({ hasErrors, resetValidation, validate });
</script>
