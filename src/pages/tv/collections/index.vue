<script setup lang="ts">
import TvView from '~/modules/tv/TvView.vue';
definePageMeta({ name: 'tv-collections', layout: 'default', roles: ['ADM', 'USER'] });
</script>
<template><TvView /></template>
