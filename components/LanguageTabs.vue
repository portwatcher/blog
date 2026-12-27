<template>
  <nav
    v-if="tabs.length > 1"
    class="language-tabs"
    :aria-label="label"
    role="tablist"
  >
    <NuxtLink
      v-for="tab in tabs"
      :key="tab.lang"
      class="language-tab"
      :to="tab.to"
      replace
      :class="{ active: tab.active }"
      :aria-selected="tab.active"
      role="tab"
    >
      {{ tab.label }}
    </NuxtLink>
  </nav>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

defineProps<{
  tabs: { lang: string, label: string, active: boolean, to: RouteLocationRaw }[]
  label: string
}>()
</script>

<style scoped>
.language-tabs {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin: 0 0 -1px;
  padding: 0 0.25rem;
  font-size: 0.9rem;
  line-height: 1;
}

.language-tab {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: 0 0.95rem;
  border-bottom: 2px solid transparent;
  color: var(--color-muted);
  text-decoration: none;
}

.language-tab:hover,
.language-tab.active {
  color: var(--color-heading);
}

.language-tab.active {
  border-bottom-color: var(--color-heading);
}

@media (max-width: 640px) {
  .language-tabs {
    justify-content: flex-start;
    padding-left: 0;
  }
}
</style>
