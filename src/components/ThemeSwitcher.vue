<script setup lang="ts">
import { ref } from 'vue'
import { getActiveTheme, setTheme, type ThemeMode } from '@/lib/theme'

const mode = ref<ThemeMode>(getActiveTheme())

function select(next: ThemeMode) {
  if (mode.value === next) return
  setTheme(next)
  mode.value = next
}
</script>

<template>
  <div class="flex shrink-0 gap-0.5 sm:border-l sm:border-rule sm:pl-5" role="group" aria-label="Color theme">
    <button
      type="button"
      class="grid size-11 place-items-center rounded-full text-note hover:text-ink aria-pressed:bg-muted aria-pressed:text-ink"
      :aria-pressed="mode === 'dark'"
      aria-label="Dark mode"
      title="Dark mode"
      @click="select('dark')"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
        />
      </svg>
    </button>
    <button
      type="button"
      class="grid size-11 place-items-center rounded-full text-note hover:text-ink aria-pressed:bg-muted aria-pressed:text-ink"
      :aria-pressed="mode === 'light'"
      aria-label="Light mode"
      title="Light mode"
      @click="select('light')"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
        />
      </svg>
    </button>
  </div>
</template>
