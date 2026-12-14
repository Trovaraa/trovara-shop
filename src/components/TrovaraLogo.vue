<script setup lang="ts">
withDefaults(defineProps<{ descriptor?: string }>(), { descriptor: 'Shop' })
</script>

<template>
  <span class="inline-flex items-center gap-1.5 whitespace-nowrap sm:gap-2.5">
    <img src="/brand/trovara-monogram-tile-v1.svg" alt="" class="size-8 sm:size-9" width="36" height="36" />
    <span class="font-black tracking-[0.035em] sm:text-lg">TROVARA</span>
    <span v-if="descriptor" class="font-display text-xl italic text-leaf max-[420px]:hidden">{{ descriptor }}</span>
  </span>
</template>
