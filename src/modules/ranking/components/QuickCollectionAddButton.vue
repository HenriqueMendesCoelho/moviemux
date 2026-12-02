<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import QuickCollectionAddDialog from './QuickCollectionAddDialog.vue';
import { validQuickFilm, type QuickCollectionFilm } from '../services/QuickCollectionAddService';
defineProps<{ film: QuickCollectionFilm }>();
const { t } = useI18n();
const user = useUserStore();
const opened = ref(false),
  mounted = ref(false);
function open() {
  mounted.value = true;
  opened.value = true;
}
</script>
<template>
  <button
    v-if="user.user.isLoged && validQuickFilm(film)"
    type="button"
    class="mm-button mm-quick-add-trigger"
    @click="open"
  >
    <BaseIcon name="plus" />{{ t('quickCollectionAdd.title') }}
  </button>
  <QuickCollectionAddDialog v-if="mounted" v-model="opened" :film="film" @hide="mounted = false" />
</template>
