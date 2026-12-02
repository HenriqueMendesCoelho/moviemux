<template>
  <section class="mm-form mm-browse-scope" :aria-busy="busy">
    <h2>{{ t('account.allUsers') }}</h2>
    <div class="mm-browse-toolbar mm-admin-search">
      <div class="mm-toolbar-search">
        <label class="mm-toolbar-label" :for="searchId">{{ t('account.filter') }}</label>
        <div class="mm-toolbar-search-control">
          <input
            :id="searchId"
            class="mm-toolbar-search-input"
            v-model.trim="filter"
            type="search"
            :placeholder="t('account.nameOrEmail')"
          />
          <span aria-hidden="true" class="mm-search-indicator"><BaseIcon name="search" /></span>
        </div>
      </div>
      <button class="mm-btn" :disabled="busy" @click="load">{{ t('account.refresh') }}</button>
    </div>
    <p v-if="error" role="alert" class="mm-error">{{ error }}</p>
    <div class="mm-table-wrap">
      <table class="mm-table mm-data-table">
        <caption class="mm-sr-only">
          {{
            t('account.registeredUsers')
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ t('account.person') }}</th>
            <th>{{ t('account.roles') }}</th>
            <th>{{ t('account.activity') }}</th>
            <th>{{ t('account.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="user in pagedRows" :key="user.id">
            <td class="mm-user-identity">
              <strong
                ><AccountAvatar
                  class="mm-inline-avatar"
                  :name="user.name"
                  :avatar-url="avatarForVisibleName(user.avatar_url, user.name)" />
                {{ user.name }}
                <AccountIdentityBadges
                  :badge="badgeForVisibleName(user.progression_badge, user.name)" /></strong
              ><span>{{ user.email }}</span>
            </td>
            <td :data-label="t('account.roles')">
              <span v-for="role in user.roles" :key="role" class="mm-admin-role">{{ role }}</span>
            </td>
            <td>
              <BaseDisclosure class="mm-user-dates">
                <template #summary>{{ t('account.viewDates') }}</template>
                <dl>
                  <dt>{{ t('account.registration') }}</dt>
                  <dd>{{ formatDate(user.created_at) }}</dd>
                  <dt>{{ t('account.updated') }}</dt>
                  <dd>{{ formatDate(user.updated_at) }}</dd>
                  <dt>{{ t('account.lastLogin') }}</dt>
                  <dd>{{ formatDate(user.statistics?.last_login_at) }}</dd>
                </dl>
              </BaseDisclosure>
            </td>
            <td class="mm-user-row-actions">
              <div class="mm-actions">
                <button class="mm-btn" @click="copy(user.email)">
                  {{ t('account.copyEmail') }}</button
                ><button
                  class="mm-btn mm-btn-danger"
                  :disabled="busy || user.id === store.user.id"
                  @click="remove(user)"
                >
                  {{ t('account.delete') }}
                </button>
                <AdminLegacyControl
                  :account-id="user.id"
                  :account-name="user.name"
                  :disabled="busy"
                  @changed="load"
                />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <nav class="mm-actions mm-pagination" :aria-label="t('account.pagination')">
      <button class="mm-btn" :disabled="page <= 1" @click="page--">
        {{ t('account.previous') }}
      </button>
      <span role="status">{{
        t(
          'account.pageSummary',
          { page, pages: pageCount, count: visibleUsers.length },
          visibleUsers.length,
        )
      }}</span>
      <button class="mm-btn" :disabled="page >= pageCount" @click="page++">
        {{ t('account.next') }}
      </button>
    </nav>
    <p v-if="!busy && !visibleUsers.length" class="mm-muted">{{ t('account.noUsers') }}</p>
  </section>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { avatarForVisibleName } from '~/modules/profile/avatar/visibleProjection';
import { badgeForVisibleName } from '~/modules/progression/utils/badgeProjection';
import AdminLegacyControl from '~/modules/progression/components/AdminLegacyControl.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import BaseDisclosure from 'src/core/components/BaseDisclosure.vue';
import type User from 'src/core/domain/user/User';
import UserService from 'src/core/services/UserService';
import { useUserStore } from 'src/core/stores/UserStore';
import { showSuccess } from 'src/core/utils/NotificationUtils';
const users = ref<User[]>([]);
const busy = ref(false);
const errorMessage = ref<() => string>(() => '');
const error = computed(() => errorMessage.value());
const filter = ref('');
const searchId = useId();
const store = useUserStore();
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
    users.value = [];
    busy.value = false;
    errorMessage.value = () => '';
    if (actorScope.value) void load();
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  disposed = true;
  epoch++;
});
const visibleUsers = computed(() =>
  users.value.filter((user) =>
    `${user.name} ${user.email}`.toLocaleLowerCase().includes(filter.value.toLocaleLowerCase()),
  ),
);
const page = ref(1);
const pageSize = 20;
const pageCount = computed(() => Math.max(1, Math.ceil(visibleUsers.value.length / pageSize)));
const pagedRows = computed(() =>
  visibleUsers.value.slice((page.value - 1) * pageSize, page.value * pageSize),
);
watch(pageCount, (count) => {
  page.value = Math.min(page.value, count);
});
watch(filter, () => {
  page.value = 1;
});
onMounted(load);
function formatDate(value?: Date | string) {
  return value ? new Date(value).toLocaleString(locale.value) : t('account.notRecorded');
}
async function load() {
  if (busy.value || !actorScope.value) return;
  const version = ++epoch,
    actor = actorScope.value;
  const current = () => !disposed && epoch === version && actorScope.value === actor;
  busy.value = true;
  errorMessage.value = () => '';
  try {
    const result = await UserService.listUsersAdm();
    if (current()) users.value = result;
  } catch {
    if (current()) errorMessage.value = () => t('account.usersLoadFailed');
  } finally {
    if (current()) busy.value = false;
  }
}
async function copy(email: string) {
  try {
    await navigator.clipboard.writeText(email);
    showSuccess(() => t('account.emailCopied'));
  } catch {
    errorMessage.value = () => t('account.copyEmailFailed');
  }
}
async function remove(user: User) {
  if (
    busy.value ||
    !actorScope.value ||
    user.id === store.user.id ||
    !window.confirm(t('account.deleteUserConfirm', { name: user.name, email: user.email }))
  )
    return;
  const version = ++epoch,
    actor = actorScope.value;
  const current = () => !disposed && epoch === version && actorScope.value === actor;
  busy.value = true;
  errorMessage.value = () => '';
  try {
    await UserService.deleteUser(user.id);
    if (current()) {
      users.value = users.value.filter((item) => item.id !== user.id);
      showSuccess(() => t('account.userDeleted'));
    }
  } catch {
    if (current()) errorMessage.value = () => t('account.userDeleteFailed');
  } finally {
    if (current()) busy.value = false;
  }
}
</script>

<style scoped>
.mm-table-wrap {
  max-height: 36rem;
  overflow: auto;
}
.mm-user-identity {
  min-width: 0;
}
.mm-user-identity > strong,
.mm-user-identity > span {
  display: block;
  overflow-wrap: anywhere;
}
.mm-user-identity > span {
  color: var(--mm-muted);
  margin-top: 5px;
}
.mm-user-dates :deep(.mm-disclosure-trigger) {
  min-height: 44px;
  display: flex;
  align-items: center;
  cursor: pointer;
  color: var(--mm-link);
  white-space: nowrap;
}
.mm-user-dates dl {
  font-size: 12px;
  margin: 0 0 8px;
}
.mm-user-dates dt {
  color: var(--mm-muted);
  margin-top: 8px;
}
.mm-user-dates dd {
  margin: 3px 0;
}
.mm-user-row-actions .mm-btn {
  font-size: 12px;
  min-height: 44px;
  padding: 8px 10px;
}
@media (max-width: 700px) {
  .mm-table-wrap {
    max-height: none;
    overflow: visible;
  }
  .mm-table thead {
    display: none;
  }
  .mm-table,
  .mm-table tbody {
    display: block;
  }
  .mm-table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding: 14px 0;
    border-bottom: 1px solid var(--mm-border);
  }
  .mm-table.mm-data-table > tbody > tr > td {
    display: block;
    padding: 6px 0;
    border: 0;
    border-radius: 0;
    background: transparent;
  }
  .mm-table td[data-label]::before {
    content: attr(data-label) ': ';
    color: var(--mm-muted);
  }
}
.mm-pagination {
  flex-wrap: wrap;
}

.mm-admin-search {
  margin: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.85rem;
}
.mm-admin-search .mm-field {
  min-width: 0;
  margin: 0;
}
.mm-admin-role {
  display: inline-flex;
  align-items: center;
  padding: 0.25rem 0.55rem;
  margin: 0.125rem;
  background: var(--mm-tint, var(--mm-raised));
  border: 1px solid var(--mm-tint-border, var(--mm-border));
  border-radius: 999px;
  color: var(--mm-link);
  font-size: 0.72rem;
  font-weight: 700;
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
