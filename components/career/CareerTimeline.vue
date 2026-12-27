<template>
  <div
    class="timeline"
    :style="{ '--span': timeline.span, '--count': timeline.columns.length }"
  >
    <div
      class="axis"
      aria-hidden="true"
    >
      <span
        v-for="{ year, top } in timeline.years"
        :key="year"
        class="axis-year"
        :style="{ top: `${top}%` }"
      >{{ year }}</span>
      <span
        class="axis-now"
        :style="{ top: `${timeline.now}%` }"
      >{{ text('now') }}</span>
    </div>

    <div class="plot">
      <div class="canvas">
        <span
          v-for="{ year, top } in timeline.years"
          :key="year"
          class="line"
          :style="{ top: `${top}%` }"
          aria-hidden="true"
        ></span>
        <span
          class="line line--now"
          :style="{ top: `${timeline.now}%` }"
          aria-hidden="true"
        ></span>

        <ol class="columns">
          <li
            v-for="{ entry, top, bottom } in timeline.columns"
            :key="entry.id"
            class="column"
          >
            <button
              type="button"
              class="column-button"
              :class="{
                'column-button--active': entry.id === activeId,
                'column-button--pinned': entry.id === pinnedId,
                'column-button--education': entry.kind === 'education',
                'column-button--ongoing': !entry.end,
              }"
              :style="{ '--before': `${top}fr`, '--after': `${100 - top}fr` }"
              :aria-expanded="entry.id === pinnedId"
              :aria-controls="panelId"
              @pointerenter="onPointerEnter($event, entry.id)"
              @pointerleave="emit('leave')"
              @focus="onFocus($event, entry.id)"
              @blur="emit('leave')"
              @click="emit('toggle', entry.id)"
            >
              <span
                class="bar"
                :style="{ top: `${top}%`, height: `${bottom - top}%` }"
              ></span>
              <span class="label">
                <span class="organization">
                  <CareerRedactableText
                    :text="entry.organization"
                    :redacted="entry.private"
                  />
                </span>
                <span
                  v-if="entry.location"
                  class="location"
                >
                  <CareerRedactableText
                    :text="entry.location"
                    :redacted="entry.private"
                  />
                </span>
                <span class="visually-hidden">
                  <template v-if="entry.private">{{ text('private') }}</template>
                  {{ text(entry.kind) }}, {{ formatPeriod(entry) }}
                </span>
              </span>
            </button>
          </li>
        </ol>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { buildCareerTimeline, type CareerEntry } from '~/lib/career'

const props = defineProps<{
  entries: CareerEntry[]
  today: string
  activeId: string
  pinnedId: string
  panelId: string
}>()

const emit = defineEmits<{
  preview: [id: string]
  leave: []
  toggle: [id: string]
}>()

const { text } = useCareerText()
const formatPeriod = useCareerPeriod()
const timeline = computed(() => buildCareerTimeline(props.entries, props.today))

const onPointerEnter = (event: PointerEvent, id: string) => {
  // A finger has no hover: its tap arrives as a click.
  if (event.pointerType !== 'touch') {
    emit('preview', id)
  }
}

const onFocus = (event: FocusEvent, id: string) => {
  if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) {
    emit('preview', id)
  }
}
</script>

<style scoped>
.timeline {
  --chart-height: clamp(28rem, calc(var(--span) * 4.5rem), 88rem);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 0.75rem;
  padding-bottom: 1.75rem;
}

.axis {
  position: relative;
  width: 2.75rem;
  height: var(--chart-height);
  color: var(--color-muted);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.axis-year,
.axis-now {
  position: absolute;
  left: 0;
  margin-top: 0.4rem;
  white-space: nowrap;
}

.axis-now {
  color: var(--color-heading);
}

.plot {
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
}

.canvas {
  position: relative;
  height: var(--chart-height);
  /* Keeps every column wide enough to tap; past that the chart scrolls sideways. */
  min-width: calc(var(--count) * 3rem);
}

.line {
  position: absolute;
  right: 0;
  left: 0;
  height: 1px;
  background: var(--color-soft-border);
}

.line--now {
  z-index: 1;
  margin-top: -1px;
  pointer-events: none;
  background: var(--color-heading);
}

.columns {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(var(--count), minmax(2.75rem, 10rem));
  grid-template-rows: 100%;
  column-gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.column {
  container-type: inline-size;
  min-width: 0;
  height: 100%;
}

/* The label starts where the bar does. When too little is left below, its row
   refuses to shrink and the label ends at the bottom of the chart instead. */
.column-button {
  position: relative;
  display: grid;
  grid-template-rows: minmax(0, var(--before)) minmax(max-content, var(--after));
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-heading);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.column-button:focus-visible {
  outline: 2px solid var(--color-heading);
  outline-offset: -2px;
}

.bar {
  --bar-fill: 8%;
  position: absolute;
  right: 0;
  left: 0;
  border-radius: 0.2rem;
  background: color-mix(in oklch, var(--color-heading) var(--bar-fill), var(--color-surface));
  transition: background-color 140ms ease, box-shadow 140ms ease;
}

.column-button--education .bar {
  --bar-fill: 0%;
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--color-heading) 24%, var(--color-surface));
}

.column-button--ongoing .bar {
  border-bottom-right-radius: 0;
  border-bottom-left-radius: 0;
}

.column-button--active .bar {
  --bar-fill: 17%;
}

.column-button--education.column-button--active .bar {
  --bar-fill: 7%;
}

.column-button--pinned .bar {
  --bar-fill: 26%;
}

.column-button--education.column-button--pinned .bar {
  box-shadow: inset 0 0 0 1px var(--color-heading);
}

.label {
  position: relative;
  grid-row: 2;
  display: block;
  padding: 0.6rem 0.65rem;
  overflow-wrap: anywhere;
}

/* A name longer than its bar runs over the outline; the halo opens a gap in it. */
.column-button--education .label {
  text-shadow: 0 0 2px var(--color-surface), 0 0 3px var(--color-surface), 0 0 4px var(--color-surface);
}

.organization,
.location {
  display: block;
}

.organization {
  font-family: var(--font-serif);
  font-size: 1rem;
  line-height: 1.35;
}

.location {
  margin-top: 0.2rem;
  color: color-mix(in oklch, var(--color-text) 78%, var(--color-surface));
  font-size: 0.75rem;
  line-height: 1.5;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@container (max-width: 7rem) {
  .label {
    justify-self: center;
    padding: 0.7rem 0;
    writing-mode: vertical-rl;
    white-space: nowrap;
  }

  .location {
    margin-top: 0;
    margin-right: 0.1rem;
  }
}

@media (min-width: 60rem) {
  .columns {
    column-gap: 0.5rem;
  }
}

@media (max-width: 40rem) {
  .timeline {
    column-gap: 0.25rem;
  }

  .axis {
    width: 2.25rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bar {
    transition: none;
  }
}
</style>
