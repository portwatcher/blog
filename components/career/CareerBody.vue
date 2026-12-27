<template>
  <div class="post">
    <ContentRenderer
      class="markdown"
      :value="{ body }"
      :components="components"
    />
  </div>
</template>

<script setup lang="ts">
import type { MDCRoot } from '@nuxtjs/mdc'
import CareerLink from './CareerLink.vue'
import '~/assets/css/article-markdown.css'

defineProps<{
  body: MDCRoot
}>()

const components = { a: CareerLink }
</script>
