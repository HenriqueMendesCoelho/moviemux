<script setup lang="ts">
import { useId } from 'vue';
defineProps<{ earned: boolean }>();
const uid = useId().replace(/[^a-z0-9-]/gi, '');
</script>
<template>
  <svg
    viewBox="0 0 132 150"
    aria-hidden="true"
    focusable="false"
    class="tw:w-[92px] tw:shrink-0 tw:overflow-visible"
    :class="earned ? 'tw:drop-shadow-lg' : 'tw:grayscale tw:opacity-65'"
  >
    <defs>
      <linearGradient :id="uid + '-metal'" x1="0" y1="0" x2=".9" y2="1">
        <stop stop-color="#FFF4C8" />
        <stop offset=".25" stop-color="#DBB66F" />
        <stop offset=".52" stop-color="#80532C" />
        <stop offset=".76" stop-color="#E2B56A" />
        <stop offset="1" stop-color="#FFEFBE" />
      </linearGradient>
      <radialGradient :id="uid + '-field'">
        <stop stop-color="#573C64" />
        <stop offset="1" stop-color="#241A37" />
      </radialGradient>
    </defs>
    <path d="M34 4h27l8 30-23 37-20-9z" fill="#913E61" stroke="#E4AD72" stroke-width="2" />
    <path d="M71 4h27l8 58-20 9-23-37z" fill="#633C82" stroke="#E4AD72" stroke-width="2" />
    <path d="M42 4h9l12 32-16 24-8 4zM81 4h9l3 60-8-4-16-24z" fill="#FFE6AC" opacity=".35" />
    <path d="M54 35h24v19H54z" :fill="`url(#${uid}-metal)`" stroke="#895C35" />
    <path
      d="M66 45l8 4 9-1 6 7 9 1 4 9 8 4 1 9 7 7-3 9 3 9-7 7-1 9-8 4-4 9-9 1-6 7-9-1-8 4-8-4-9 1-6-7-9-1-4-9-8-4-1-9-7-7 3-9-3-9 7-7 1-9 8-4 4-9 9-1 6-7 9 1z"
      :fill="`url(#${uid}-metal)`"
      stroke="#765237"
      stroke-width="2"
    />
    <circle cx="66" cy="94" r="39" :fill="`url(#${uid}-field)`" stroke="#FFE6AD" stroke-width="2" />
    <circle
      cx="66"
      cy="94"
      r="34"
      fill="none"
      stroke="#E0B76E"
      stroke-dasharray="1 4"
      stroke-width="2"
    />
    <g fill="#D5AD68" stroke="#FFE8BA" stroke-width=".7">
      <path d="M45 113q-19-12-12-30 1 8 7 10l-4-13 8 9-2-15 7 10 1 21z" />
      <path d="M87 113q19-12 12-30-1 8-7 10l4-13-8 9 2-15-7 10-1 21z" />
      <path d="M49 75l-5-15 12 7 10-13 10 13 12-7-5 15z" />
    </g>
    <circle cx="66" cy="96" r="20" fill="none" stroke="#FFE5A7" stroke-width="2.2" />
    <g fill="#E3B96F">
      <circle cx="66" cy="96" r="4" />
      <circle cx="66" cy="84" r="4.5" />
      <circle cx="78" cy="96" r="4.5" />
      <circle cx="66" cy="108" r="4.5" />
      <circle cx="54" cy="96" r="4.5" />
    </g>
    <path d="M43 119h46l-3 10H46z" fill="#241A37" stroke="#D7B276" />
    <text
      x="66"
      y="126.5"
      fill="#FFE9BC"
      text-anchor="middle"
      font-size="8"
      font-weight="800"
      letter-spacing=".6"
      font-family="system-ui,sans-serif"
    >
      LEGACY
    </text>
  </svg>
</template>
