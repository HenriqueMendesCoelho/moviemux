<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { computed } from 'vue';
import {
  isRecommendationId,
  type RecommendationDirection,
} from '~/modules/recommendations/contract';
import View from '~/modules/recommendations/views/RecommendationInboxView.vue';
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const requestedDirection = computed<RecommendationDirection>(() =>
  route.query.direction === 'OUTGOING' ? 'OUTGOING' : 'INCOMING',
);
const requestedRecommendation = computed(() =>
  isRecommendationId(route.query.recommendation) ? route.query.recommendation : undefined,
);
function changeDirection(direction: RecommendationDirection) {
  void router.replace({
    name: 'recommendations',
    query: direction === 'OUTGOING' ? { direction } : {},
  });
}
definePageMeta({ name: 'recommendations', layout: 'default', roles: ['ADM', 'USER'] });
useHead(() => ({ title: `MovieMux - ${t('recommendations.title')}` }));
</script>
<template>
  <View
    :requested-direction="requestedDirection"
    :requested-recommendation="requestedRecommendation"
    @direction-change="changeDirection"
  />
</template>
