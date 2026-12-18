<template>
  <a
    v-if="isHashLink"
    :href="normalizedHref"
    :target="props.target"
  >
    <slot />
  </a>
  <NuxtLink
    v-else
    :href="props.href"
    :target="props.target"
  >
    <slot />
  </NuxtLink>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  href?: string
  target?: '_blank' | '_parent' | '_self' | '_top' | (string & object) | null
}>(), {
  href: '',
  target: undefined,
})

const normalizedHref = computed(() => props.href.trim())
const isHashLink = computed(() => normalizedHref.value.startsWith('#'))
</script>
