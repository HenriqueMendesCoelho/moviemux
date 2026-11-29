<template>
  <section class="mm-loading-state tw:min-w-0">
    <p class="mm-sr-only" role="status">{{ label }}</p>
    <div class="mm-loading-shapes tw:min-w-0" aria-busy="true" aria-hidden="true"><slot /></div>
  </section>
</template>
<script setup lang="ts">
defineProps<{ label: string }>();
</script>
