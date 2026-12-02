<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { RATING_COMMENT_LIMIT } from '../utils/ratingComment';

const value = defineModel<string>({ required: true });
defineProps<{ disabled?: boolean }>();
const { t } = useI18n();
const id = useId();
</script>
<template>
  <div class="mm-rating-comment-field">
    <label :for="id">{{ t('rankingOwnRating.comment') }}</label>
    <p :id="id + '-hint'">{{ t('rankingOwnRating.commentHint') }}</p>
    <textarea
      :id="id"
      v-model="value"
      :maxlength="RATING_COMMENT_LIMIT"
      :disabled="disabled"
      :aria-describedby="id + '-hint ' + id + '-count'"
      :placeholder="t('rankingOwnRating.commentPlaceholder')"
      rows="3"
    />
    <small :id="id + '-count'">{{ value.length }}/{{ RATING_COMMENT_LIMIT }}</small>
  </div>
</template>
<style scoped>
.mm-rating-comment-field {
  display: grid;
  gap: 6px;
  min-width: 0;
  width: 100%;
}
.mm-rating-comment-field label {
  font-weight: 650;
}
.mm-rating-comment-field p,
.mm-rating-comment-field small {
  margin: 0;
  color: var(--mm-muted);
  font-size: 0.86rem;
  overflow-wrap: anywhere;
}
.mm-rating-comment-field small {
  justify-self: end;
}
.mm-rating-comment-field textarea {
  width: 100%;
  min-width: 0;
  min-height: 82px;
  box-sizing: border-box;
  resize: vertical;
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  background: var(--mm-surface);
  color: var(--mm-text);
  font: inherit;
  padding: 10px 12px;
}
.mm-rating-comment-field textarea:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
</style>
