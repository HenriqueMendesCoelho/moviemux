<script setup lang="ts">
import { useId, computed } from 'vue';
import { framePaths, type badgeArtwork } from '../utils/badgeArtwork';
const props = defineProps<{ artwork: (typeof badgeArtwork)[number]; earned: boolean }>();
const uid = useId().replace(/[^a-z0-9-]/gi, '');
const frame = computed(() => framePaths[props.artwork.silhouette]);
const url = (name: string) => `url(#${uid}-${name})`;
</script>

<template>
  <svg
    viewBox="0 0 120 136"
    class="tw:w-full tw:max-w-[108px] tw:overflow-visible"
    :class="earned ? 'tw:drop-shadow-md' : 'tw:grayscale tw:opacity-65'"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <linearGradient :id="`${uid}-metal`" x1="0" x2=".85" y1="0" y2="1">
        <stop :stop-color="artwork.shine" />
        <stop offset=".28" :stop-color="artwork.primary" />
        <stop offset=".55" :stop-color="artwork.shadow" />
        <stop offset=".76" :stop-color="artwork.primary" />
        <stop offset="1" :stop-color="artwork.shine" />
      </linearGradient>
      <radialGradient :id="`${uid}-field`" cx=".45" cy=".28" r=".8">
        <stop :stop-color="artwork.shadow" />
        <stop offset=".85" :stop-color="artwork.field" />
      </radialGradient>
      <linearGradient :id="`${uid}-motif`" x1="0" x2=".7" y1="0" y2="1">
        <stop :stop-color="artwork.shine" />
        <stop offset="1" :stop-color="artwork.primary" />
      </linearGradient>
    </defs>
    <path :d="frame" :fill="url('metal')" :stroke="artwork.field" stroke-width="2" />
    <path
      :d="frame"
      transform="translate(6 7) scale(.9)"
      :fill="url('field')"
      :stroke="artwork.shine"
      stroke-opacity=".55"
      stroke-width="1.2"
    />
    <path
      :d="frame"
      transform="translate(12 14) scale(.8)"
      fill="none"
      :stroke="artwork.primary"
      stroke-opacity=".4"
      stroke-width="1"
    />
    <path
      d="M25 28 60 13 95 28M19 42l4 34 13 20M101 42l-4 34-13 20"
      fill="none"
      stroke="#fff"
      stroke-opacity=".14"
      stroke-width="1"
    />
    <g
      v-if="artwork.milestone >= 70"
      :stroke="artwork.primary"
      stroke-width="1.5"
      fill="none"
      opacity=".8"
    >
      <path
        d="M21 82 14 65l8 6 3 11m-4-13-8-16 9 6m0 23 12 10-3-10-8-5M99 82l7-17-8 6-3 11m4-13 8-16-9 6m0 23-12 10 3-10 8-5"
      />
      <path d="M16 33 23 26l7 7-7 7zM90 33l7-7 7 7-7 7z" :fill="artwork.shine" />
    </g>
    <g v-if="artwork.milestone >= 600" :fill="artwork.shine">
      <path d="M60 9l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
      <path d="M18 43l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM102 43l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
    </g>
    <circle
      cx="60"
      cy="56"
      r="35"
      fill="none"
      :stroke="artwork.primary"
      stroke-width="1.1"
      stroke-dasharray="2 5"
      opacity=".5"
    />
    <path
      :d="artwork.motif"
      :stroke="url('motif')"
      fill="none"
      stroke-width="2.9"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M24 96l12-8h48l12 8-5 18H29z"
      :fill="url('metal')"
      :stroke="artwork.field"
      stroke-width="1.5"
    />
    <path d="M35 94h50l6 5-4 10H33l-4-10z" :fill="artwork.field" />
    <text
      x="60"
      y="105.5"
      text-anchor="middle"
      :fill="artwork.shine"
      font-size="14"
      font-weight="800"
      font-family="system-ui,sans-serif"
      letter-spacing=".6"
    >
      {{ artwork.milestone }}
    </text>
    <path d="m60 115 6 4-6 4-6-4z" :fill="artwork.shine" />
  </svg>
</template>
