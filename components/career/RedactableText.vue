<template>
  <span
    v-if="redacted"
    class="redacted"
    aria-hidden="true"
  >{{ text }}</span>
  <template v-else>{{ text }}</template>
</template>

<script setup lang="ts">
defineProps<{
  text: string
  redacted: boolean
}>()
</script>
