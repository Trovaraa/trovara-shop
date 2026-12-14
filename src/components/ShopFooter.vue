<script setup lang="ts">
import TrovaraLogo from '@/components/TrovaraLogo.vue'
import { TROVARA_CAREERS_URL, TROVARA_SOCIAL_LINKS, TROVARA_WEBSITE_URL } from '@/lib/public-links'
</script>

<template>
  <footer class="border-t border-rule">
    <div class="wrap flex flex-wrap items-start justify-between gap-x-12 gap-y-7 py-10">
      <div>
        <a :href="TROVARA_WEBSITE_URL" class="inline-flex min-h-11 items-center" aria-label="Visit Trovara Farm">
          <TrovaraLogo descriptor="" />
        </a>
        <p class="mt-1 text-sm text-note">Ogun State, Nigeria</p>
      </div>
      <nav aria-label="Trovara Farm">
        <p class="font-display text-2xl">Trovara Farm</p>
        <div class="mt-1 flex flex-wrap gap-x-5">
          <a class="nav-link" :href="TROVARA_WEBSITE_URL + 'products/'">Products</a>
          <a class="nav-link" :href="TROVARA_CAREERS_URL">Careers</a>
          <a class="nav-link" :href="TROVARA_WEBSITE_URL + 'contact/'">Contact</a>
          <a class="nav-link" :href="TROVARA_WEBSITE_URL + 'privacy/'">Privacy</a>
        </div>
      </nav>
      <nav aria-label="Trovara Farm social media">
        <p class="font-display text-2xl">Follow the farm</p>
        <div class="mt-1 flex flex-wrap gap-x-5">
          <a v-for="social in TROVARA_SOCIAL_LINKS" :key="social.label" :href="social.href"
            target="_blank" rel="noopener noreferrer" class="nav-link">{{ social.label }}</a>
        </div>
      </nav>
    </div>
  </footer>
</template>
