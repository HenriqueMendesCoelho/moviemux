<template>
  <section class="mm-form mm-browse-scope" :aria-busy="busy">
    <h2>{{ t('account.manageUser') }}</h2>
    <form class="mm-browse-toolbar mm-admin-search" @submit.prevent="searchUser">
      <div class="mm-toolbar-search">
        <label class="mm-toolbar-label" :for="searchId">{{ t('account.userEmail') }}</label>
        <div class="mm-toolbar-search-control">
          <input
            :id="searchId"
            class="mm-toolbar-search-input"
            v-model.trim="email"
            type="email"
            :disabled="busy"
            required
          />
          <span aria-hidden="true" class="mm-search-indicator"><BaseIcon name="search" /></span>
        </div>
      </div>
      <button class="mm-btn mm-btn-primary" :disabled="busy">
        {{ busy ? t('account.wait') : t('account.findUser') }}
      </button>
    </form>
    <p v-if="error" role="alert" class="mm-error">{{ error }}</p>
    <template v-if="user.id"
      ><h3 class="mm-admin-user-heading">
        <AccountAvatar
          class="mm-inline-avatar"
          :name="user.name"
          :avatar-url="avatarForVisibleName(user.avatar_url, user.name)"
        />
        {{ user.name }}
        <AccountIdentityBadges :badge="badgeForVisibleName(user.progression_badge, user.name)" />
      </h3>
      <BaseUserInfoPanel v-model="user" :all-read-only="true" :show-adm-info="true" />
      <div class="mm-actions">
        <AdminLegacyControl
          :account-id="user.id"
          :account-name="user.name"
          :disabled="busy"
          @changed="searchUser"
        />
        <button class="mm-btn" :disabled="busy || isMyself" @click="changeRole('promote')">
          {{ t('account.promote') }}</button
        ><button class="mm-btn" :disabled="busy || isMyself" @click="changeRole('demote')">
          {{ t('account.demote') }}</button
        ><button
          class="mm-btn mm-btn-danger"
          :disabled="busy || isMyself"
          @click="changeRole('block')"
        >
          {{ t('account.block') }}</button
        ><button
          class="mm-btn mm-btn-danger"
          :disabled="busy || isMyself"
          @click="changeRole('delete')"
        >
          {{ t('account.delete') }}
        </button>
      </div>
      <p v-if="isMyself" class="mm-muted">
        {{ t('account.selfPermission') }}
      </p></template
    >
  </section>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import AdminLegacyControl from '~/modules/progression/components/AdminLegacyControl.vue';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { avatarForVisibleName } from '~/modules/profile/avatar/visibleProjection';
import { badgeForVisibleName } from '~/modules/progression/utils/badgeProjection';
import BaseIcon from '~/core/components/BaseIcon.vue';
import User from 'src/core/domain/user/User';
import BaseUserInfoPanel from 'src/core/components/BaseUserInfoPanel.vue';
import UserService from 'src/core/services/UserService';
import { useUserStore } from 'src/core/stores/UserStore';
import { showSuccess } from 'src/core/utils/NotificationUtils';
const store = useUserStore();
const email = ref('');
const searchId = useId();
const user = ref(new User());
const busy = ref(false);
const errorMessage = ref<() => string>(() => '');
const error = computed(() => errorMessage.value());
const isMyself = computed(() => user.value.id === store.user.id);
const actorScope = computed(() =>
  store.user.isLoged && store.isAdmin && store.user.id && store.user.generation
    ? `${store.user.id}:${store.user.generation}`
    : '',
);
let epoch = 0;
let disposed = false;
watch(
  actorScope,
  () => {
    epoch++;
    user.value = new User();
    email.value = '';
    busy.value = false;
    errorMessage.value = () => '';
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  disposed = true;
  epoch++;
});
watch(email, () => {
  user.value = new User();
  errorMessage.value = () => '';
});
async function searchUser() {
  if (busy.value || !email.value || !actorScope.value) return;
  const requestedEmail = email.value,
    actor = actorScope.value,
    version = ++epoch;
  const current = () =>
    !disposed && epoch === version && actorScope.value === actor && email.value === requestedEmail;
  busy.value = true;
  errorMessage.value = () => '';
  try {
    const result = await UserService.getUserAdm(requestedEmail);
    if (current()) user.value = result;
  } catch {
    if (current()) {
      errorMessage.value = () => t('account.userNotFound');
      user.value = new User();
    }
  } finally {
    if (!disposed && epoch === version && actorScope.value === actor) busy.value = false;
  }
}
async function changeRole(action: 'promote' | 'demote' | 'block' | 'delete') {
  if (busy.value || !actorScope.value || !user.value.id || isMyself.value) return;
  if (
    !window.confirm(
      t(`account.${action}UserConfirm`, { name: user.value.name, email: user.value.email }),
    )
  )
    return;
  const targetId = user.value.id;
  const targetEmail = email.value;
  const actor = actorScope.value,
    version = ++epoch;
  const current = () => !disposed && epoch === version && actorScope.value === actor;
  const isCurrentTarget = () =>
    current() && user.value.id === targetId && email.value === targetEmail;
  busy.value = true;
  errorMessage.value = () => '';
  try {
    if (action === 'delete') {
      await UserService.deleteUser(targetId);
      if (isCurrentTarget()) user.value = new User();
    } else {
      const methods = {
        promote: UserService.promoteUser,
        demote: UserService.demoteUser,
        block: UserService.blockUser,
      };
      const updated = await methods[action](targetId);
      if (isCurrentTarget()) user.value = updated;
    }
    if (current()) showSuccess(() => t('account.userUpdated'));
  } catch {
    if (current()) errorMessage.value = () => t('account.actionFailed');
  } finally {
    if (current()) busy.value = false;
  }
}
</script>

<style scoped>
.mm-admin-search {
  margin: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.85rem;
}
.mm-admin-search .mm-field {
  min-width: 0;
  margin: 0;
}
@container movie-browse (min-width: 31em) {
  .mm-admin-search {
    grid-template-columns: minmax(0, 1fr) max-content;
  }
}
.mm-inline-avatar {
  width: 28px;
  height: 28px;
  vertical-align: middle;
  font-size: 0.7rem;
  margin-inline-end: 4px;
}
</style>
