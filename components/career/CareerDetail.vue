<template>
  <article class="detail">
    <button
      v-if="pinned"
      type="button"
      class="detail-close"
      :aria-label="text('close')"
      @click="emit('close')"
    >
      <X
        :size="18"
        :stroke-width="1.5"
        aria-hidden="true"
      />
    </button>
    <header class="detail-header">
      <p class="detail-period">{{ formatPeriod(entry) }}</p>
      <h2>
        <CareerRedactableText
          :text="entry.organization"
          :redacted="entry.private"
        />
      </h2>
      <p
        v-if="entry.position"
        class="detail-position"
      >
        <CareerRedactableText
          :text="entry.position"
          :redacted="entry.private"
        />
      </p>
      <p
        v-if="entry.location"
        class="detail-location"
      >
        <CareerRedactableText
          :text="entry.location"
          :redacted="entry.private"
        />
      </p>
      <p
        v-if="entry.private"
        class="detail-private"
      >
        {{ text('private') }}
      </p>
    </header>
    <CareerBody
      class="detail-body"
      :body="entry.body"
      :aria-hidden="entry.private || undefined"
    />
  </article>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
import type { CareerEntry } from '~/lib/career'

defineProps<{
  entry: CareerEntry
  pinned: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const { text } = useCareerText()
const formatPeriod = useCareerPeriod()
</script>

<style scoped>
.detail-header {
  margin-bottom: 1.25rem;
}

.detail-header p {
  margin: 0;
}

.detail-header h2 {
  margin: 0.4rem 0 0.35rem;
  color: var(--color-heading);
  font-size: 1.35rem;
  font-weight: normal;
  line-height: 1.35;
}

.detail-period,
.detail-location,
.detail-private {
  color: var(--color-muted);
  font-size: 0.8125rem;
  line-height: 1.6;
}

.detail-position {
  line-height: 1.6;
}

.detail-header .detail-private {
  margin-top: 0.6rem;
}

/* Floated and sticky: stays in the corner however far a long description is scrolled. */
.detail-close {
  position: sticky;
  top: 0;
  z-index: 1;
  float: right;
  display: inline-flex;
  width: 2.75rem;
  height: 2.75rem;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: -0.75rem -0.75rem 0 0.5rem;
  border: 0;
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-muted);
  cursor: pointer;
}

.detail-close:hover {
  color: var(--color-heading);
}

.detail-close:focus-visible {
  outline: 2px solid var(--color-heading);
  outline-offset: -6px;
}

.detail-body.post {
  font-size: 1rem;
  line-height: 1.8;
}

.detail-body :deep(.markdown > :first-child) {
  margin-top: 0;
}

.detail-body :deep(.markdown > :last-child) {
  margin-bottom: 0;
}
</style>
