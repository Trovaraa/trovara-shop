<script setup lang="ts">
import { productImage } from '@/lib/farm'

defineProps<{ crops: string[] | null }>()
const status = 'Opening Paystack for payment…'
</script>

<template>
  <Teleport to="body">
    <p role="status" class="sr-only">{{ crops ? status : '' }}</p>
    <div v-if="crops" class="harvest-backdrop" aria-hidden="true">
      <div class="harvest-card">
        <div class="garden">
          <span class="furrows"></span>
          <div
            v-for="(crop, index) in crops"
            :key="index"
            class="plant"
            :style="{ '--plot': index, '--delay': index * 120 + 'ms' }"
          >
            <span class="stalk"></span>
            <span class="produce" :class="{ tomato: crop.toLowerCase().includes('tomato') }">
              <img v-if="productImage(crop)" :src="productImage(crop) ?? undefined" alt="" />
            </span>
          </div>
          <span class="harvest-sweep"></span>
          <span class="crate"></span>
        </div>
        <p>{{ status }}</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.harvest-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgb(5 19 13 / 72%);
}

.harvest-card {
  width: min(100%, 25rem);
  padding: 0.875rem;
  border: 1px solid #4b775e;
  border-radius: 1.25rem;
  background: #10271c;
  color: #f5f8ef;
  text-align: center;
  font-size: 0.875rem;
  font-weight: 700;
  box-shadow: 0 1.5rem 4rem rgb(0 0 0 / 35%);
}

.harvest-card p {
  margin-top: 0.75rem;
}

.garden {
  position: relative;
  container-type: inline-size;
  height: clamp(5.5rem, 28vw, 8rem);
  overflow: hidden;
  border: 1px solid #51735b;
  border-radius: 0.875rem;
  background: radial-gradient(ellipse at 32% 34%, #3d6b4b, #183d2a 75%);
}

.furrows {
  position: absolute;
  inset: 59% -5% -28%;
  border-radius: 45% 40% 0 0;
  background: repeating-linear-gradient(160deg, #466142 0 14px, #324b32 14px 24px);
  transform: skewX(-16deg);
}

.plant {
  position: absolute;
  bottom: 26%;
  left: calc(11% + var(--plot) * 18%);
  width: clamp(2rem, 12cqw, 3rem);
  height: 66%;
}

.stalk {
  position: absolute;
  bottom: 0;
  left: 49%;
  width: 3px;
  height: 55%;
  border-radius: 4px;
  background: #a0cc77;
  transform-origin: bottom;
  animation: stem-cut 1020ms var(--delay) ease-in both;
}

.produce {
  position: absolute;
  z-index: 2;
  bottom: 38%;
  width: 100%;
  aspect-ratio: 1;
  border: 2px solid #b4ce81;
  border-radius: 66% 34% 62% 38%;
  background: radial-gradient(ellipse at 68% 24%, #b3ce73, #538d48 74%);
  box-shadow: 0 0.25rem 0.5rem rgb(13 35 23 / 36%);
  overflow: hidden;
  animation: gather-crop 1560ms var(--delay) cubic-bezier(0.3, 0.65, 0.4, 1) both;
}

.produce img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.produce.tomato {
  border-color: #efab78;
  border-radius: 49% 47% 46% 50%;
  background: radial-gradient(ellipse at 66% 25%, #e48962, #a43b2f 76%);
}

.harvest-sweep {
  position: absolute;
  z-index: 3;
  top: 42%;
  left: 6%;
  width: 36%;
  height: 22%;
  border-bottom: 3px solid #f3d988;
  border-radius: 50%;
  opacity: 0;
  filter: drop-shadow(0 0 0.35rem #f4d177);
  animation: harvest-sweep 1220ms ease-out both;
}

.crate {
  position: absolute;
  z-index: 4;
  right: 7%;
  bottom: 21%;
  width: 24%;
  height: 28%;
  border: 2px solid #d8b176;
  border-top: 4px solid #edc58c;
  border-radius: 3px 3px 8px 8px;
  background: repeating-linear-gradient(to bottom, #a87342 0 30%, #795333 30% 36%);
  box-shadow: 0 0.25rem 0.5rem rgb(13 35 23 / 40%);
}

@keyframes stem-cut {
  0%, 35% { transform: scaleY(1); opacity: 1; }
  85%, 100% { transform: skewX(-30deg) scaleY(0.23); opacity: 0.72; }
}

@keyframes gather-crop {
  0%, 18% { transform: translate(0, 0) rotate(-12deg) scale(1); opacity: 1; }
  42% { transform: translate(8cqw, -22%) rotate(13deg) scale(0.95); opacity: 1; }
  82% { opacity: 1; }
  100% { transform: translate(calc(65cqw - var(--plot) * 18cqw), 75%) rotate(-26deg) scale(0.42); opacity: 0; }
}

@keyframes harvest-sweep {
  0% { transform: translateX(-52%) rotate(-18deg) scaleX(0.58); opacity: 0; }
  28%, 64% { opacity: 0.95; }
  100% { transform: translateX(135%) rotate(-18deg) scaleX(1); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .stalk, .produce, .harvest-sweep { animation: none; }
}
</style>
