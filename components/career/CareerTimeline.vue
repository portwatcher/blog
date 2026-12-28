<template>
  <div
    class="timeline"
    :style="{ '--months': timeline.months, '--count': timeline.columns.length }"
  >
    <div
      class="axis"
      aria-hidden="true"
    >
      <span
        v-for="{ year, start, end } in timeline.years"
        :key="year"
        class="axis-year"
        :style="{ gridRow: `${start} / ${end}` }"
      >{{ year }}</span>
      <span
        class="axis-now"
        :style="{ gridRow: timeline.now - 1 }"
      >{{ text('now') }}</span>
    </div>

    <div class="plot">
      <span
        v-for="{ year, start } in timeline.years"
        :key="year"
        class="line"
        :style="{ gridRow: start }"
        aria-hidden="true"
      ></span>
      <span
        class="line line--now"
        :style="{ gridRow: timeline.now - 1 }"
        aria-hidden="true"
      ></span>

      <ol class="columns">
        <li
          v-for="{ entry, start, end } in timeline.columns"
          :key="entry.id"
          class="column"
        >
          <button
            type="button"
            class="column-button"
            :class="[`place-${entry.place}`, {
              'column-button--active': entry.id === activeId,
              'column-button--pinned': entry.id === pinnedId,
              'column-button--education': entry.kind === 'education',
              'column-button--ongoing': !entry.end,
            }]"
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
              :style="{ gridRow: `${start} / ${end}` }"
            >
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
            </span>
          </button>
        </li>
      </ol>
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
/* One row for each month. A row is as tall as its share of time asks for, unless a
   name is longer than its bar: then the months of that bar grow until it fits.
   Everything below hangs on these rows through subgrids. */
.timeline {
  --month: calc(clamp(28rem, calc(var(--months) * 0.375rem), 88rem) / var(--months));
  display: grid;
  grid-template-rows: repeat(var(--months), minmax(var(--month), auto));
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 0.75rem;
  padding-bottom: 1.75rem;
}

.axis,
.plot,
.columns,
.column,
.column-button {
  display: grid;
  grid-row: 1 / -1;
  grid-template-rows: subgrid;
}

.axis {
  width: 2.75rem;
  color: var(--color-muted);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.axis-year,
.axis-now {
  grid-column: 1;
  padding-top: 0.4rem;
  white-space: nowrap;
}

/* Hangs below its line without making the month above it any taller. */
.axis-now {
  align-self: end;
  height: 0;
  padding-top: 0;
  color: var(--color-heading);
  transform: translateY(0.4rem);
}

.plot {
  /* Keeps every column wide enough to tap; past that the chart scrolls sideways. */
  grid-template-columns: minmax(calc(var(--count) * 3rem), 1fr);
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
}

.line {
  grid-column: 1;
  align-self: start;
  height: 1px;
  background: var(--color-soft-border);
}

.line--now {
  z-index: 1;
  align-self: end;
  pointer-events: none;
  background: var(--color-heading);
}

.columns {
  grid-column: 1;
  grid-template-columns: repeat(var(--count), minmax(2.75rem, 10rem));
  column-gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.column {
  min-width: 0;
}

.column-button {
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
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

/* Each location has a color. Private entries keep the neutral one, like entries
   without a location or past the eighth, so it gives nothing away. */
.column-button {
  --place: color-mix(in oklch, var(--color-heading) 38%, var(--color-surface));
}

.place-1 { --place: #257de0; }
.place-2 { --place: #f2a600; }
.place-3 { --place: #008a17; }
.place-4 { --place: #ee7fac; }
.place-5 { --place: #6a4ce2; }
.place-6 { --place: #f47230; }
.place-7 { --place: #00b894; }
.place-8 { --place: #ec4647; }

.bar {
  --bar-fill: 20%;
  container-type: inline-size;
  min-width: 0;
  /* The colored edge. */
  padding-left: 3px;
  border-radius: 0.2rem;
  background: color-mix(in oklab, var(--place) var(--bar-fill), var(--color-surface));
  box-shadow: inset 3px 0 0 var(--place);
  transition: background-color 140ms ease, box-shadow 140ms ease;
}

.column-button--education .bar {
  --bar-fill: 4%;
  box-shadow: inset 3px 0 0 var(--place), inset 0 0 0 1px color-mix(in oklab, var(--place) 60%, var(--color-surface));
}

.column-button--ongoing .bar {
  border-bottom-right-radius: 0;
  border-bottom-left-radius: 0;
}

.column-button--active .bar {
  --bar-fill: 34%;
}

.column-button--education.column-button--active .bar {
  --bar-fill: 14%;
}

.column-button--pinned .bar {
  --bar-fill: 46%;
}

.column-button--education.column-button--pinned .bar {
  --bar-fill: 20%;
  box-shadow: inset 3px 0 0 var(--place), inset 0 0 0 1px var(--place);
}

.label {
  position: relative;
  display: block;
  padding: 0.6rem 0.65rem;
  overflow-wrap: anywhere;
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
    margin-right: auto;
    margin-left: auto;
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
