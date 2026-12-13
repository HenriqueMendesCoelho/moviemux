<script setup lang="ts">
import AccountAvatar from './AccountAvatar.vue';
import MiniProfileName from '~/modules/profile/mini-profile/components/MiniProfileName.vue';
import type { MovieReviewReference } from '~/modules/profile/mini-profile/contract';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import type { BadgeProjection } from '~/modules/progression/utils/badgeProjection';
defineProps<{
  label: string;
  avatarUrl?: string;
  badge?: BadgeProjection;
  own?: boolean;
  profileReference?: MovieReviewReference;
}>();
</script>
<template>
  <div class="mm-review-person">
    <AccountAvatar
      class="mm-review-avatar"
      :class="{ 'mm-own-avatar': own }"
      :name="label"
      :avatar-url="avatarUrl"
    />
    <div class="mm-review-identity">
      <div class="mm-review-name">
        <MiniProfileName v-if="profileReference" :label="label" :reference="profileReference" />
        <template v-else>{{ label }}</template>
        <AccountIdentityBadges v-if="badge" :badge="badge" />
        <slot name="own" />
      </div>
      <slot />
    </div>
  </div>
</template>
<style scoped>
.mm-review-person {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
}
.mm-review-avatar {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 12px;
  border: 1px solid var(--mm-border);
  background: color-mix(in srgb, var(--mm-link) 10%, var(--mm-raised));
  color: var(--mm-link);
  font-size: 0.8rem;
  font-weight: 700;
}
.mm-own-avatar {
  border-color: var(--mm-link);
}
.mm-review-identity {
  min-width: 0;
}
.mm-review-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
@media (max-width: 700px) {
  .mm-review-avatar {
    width: 32px;
    height: 32px;
  }
}
</style>
