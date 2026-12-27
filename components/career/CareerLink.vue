<template>
  <a
    v-if="isExternal"
    class="career-link"
    :class="{ 'career-link--icon': icon }"
    :style="icon ? { '--link-icon': `url('${icon}')` } : undefined"
    :href="href"
    target="_blank"
    rel="noopener"
  ><slot /></a>
  <NuxtLink
    v-else
    class="career-link"
    :to="href"
  ><slot /></NuxtLink>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  href?: string
  /** Copy of the linked site's icon, added by the server. */
  icon?: string
}>(), {
  href: '',
  icon: '',
})

const isExternal = computed(() => /^https?:\/\//i.test(props.href))
</script>

<style scoped>
.career-link.career-link {
  padding: 0.1em 0.15em;
  margin: 0 -0.15em;
  border-radius: 0.2rem;
  color: var(--color-heading);
  text-decoration: underline;
  text-decoration-color: color-mix(in oklch, var(--color-muted) 45%, transparent);
  text-decoration-thickness: 1px;
  text-underline-offset: 0.26em;
  transition: background-color 120ms ease, text-decoration-color 120ms ease;
}

/* Painted on the link itself, so the icon can never be wrapped away from its text. */
.career-link.career-link--icon {
  padding-left: 1.4em;
  margin-left: 0;
  background-image: var(--link-icon);
  background-position: 0.15em center;
  background-repeat: no-repeat;
  background-size: 1em 1em;
}

.career-link.career-link:hover {
  background-color: color-mix(in oklch, var(--color-heading) 7%, transparent);
  text-decoration-color: var(--color-muted);
  text-decoration-thickness: 1px;
}

.career-link:focus-visible {
  outline: 2px solid var(--color-heading);
  outline-offset: 1px;
}

@media (prefers-reduced-motion: reduce) {
  .career-link.career-link {
    transition: none;
  }
}
</style>
