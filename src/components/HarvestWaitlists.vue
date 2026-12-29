<script setup lang="ts">
import { computed } from 'vue'
import { FARM_PRODUCTS_URL, farmProduce } from '@/lib/farm'

const props = defineProps<{ months?: Record<string, string>; upcomingOnly?: boolean }>()
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const waitlists = computed(() => farmProduce.map(crop => {
  const month = props.months?.[crop.id]
  const period = typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? monthFormat.format(new Date(month + '-01T00:00:00Z')) : null
  return { ...crop, period }
}).filter(crop => !props.upcomingOnly || crop.period))
</script>

<template>
  <h3 v-if="upcomingOnly && waitlists.length" class="farm-title mt-10 mb-5 text-3xl">Coming to the shop</h3>
  <ul v-if="waitlists.length" class="harvest-list" aria-label="Harvest waitlists">
    <li v-for="crop in waitlists" :key="crop.id">
      <a :href="`${FARM_PRODUCTS_URL}/${crop.id}/#waitlist`" class="group" :aria-label="`Join the waitlist for ${crop.name}`" :aria-describedby="`month-${crop.id}`">
        <div class="produce">
          <img :src="`/images/products/story-${crop.art}.webp`" alt="" width="210" height="160" loading="lazy" />
          <img v-if="crop.id === 'eggs'" class="egg" src="/images/products/story-egg.webp" alt="" loading="lazy" />
        </div>
        <h3 class="font-display text-2xl leading-tight tracking-tight md:text-[1.65rem]">{{ crop.name }}</h3>
        <p :id="`month-${crop.id}`" class="text-sm text-note">{{ crop.period ? 'Expected ' + crop.period : 'Date to be confirmed' }}</p>
        <span class="text-sm font-medium text-leaf group-hover:underline">Join waitlist <span aria-hidden="true">→</span></span>
      </a>
    </li>
  </ul>
</template>

<style scoped>
.harvest-list { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 1.5rem; }
a { display: flex; height: 100%; flex-direction: column; align-items: flex-start; gap: .75rem; }
.produce { position: relative; width: 100%; height: clamp(8rem, 13vw, 11rem); }
img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 .55rem .5rem #3015011c);
}
.egg { position: absolute; width: 21%; height: 29%; left: 13%; bottom: 1%; rotate: -48deg; }
h3 { margin-top: .5rem; }
a > span { margin-top: auto; display: inline-flex; gap: .65rem; align-items: center; min-height: 2rem; }
@media (prefers-reduced-motion: no-preference) and (hover: hover) {
  img { transition: transform .18s ease-out; }
  a:hover img { transform: translateY(-4px) rotate(-2deg); }
}
@media (max-width: 860px) {
  .harvest-list { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 2rem; }
  a { display: grid; grid-template-columns: 28% auto; gap: .15rem 1rem; padding: 1rem 0; border-top: 1px solid var(--tv-rule); }
  .produce { grid-row: span 3; height: 5.5rem; align-self: center; }
  h3 { margin-top: 0; align-self: end; }
  a > span { margin-top: 0; }
}
@media (max-width: 640px) {
  .harvest-list { grid-template-columns: 1fr; }
}
</style>
