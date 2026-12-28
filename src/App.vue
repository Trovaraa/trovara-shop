<script setup lang="ts">
import { provide } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import HiringBanner from '@/components/HiringBanner.vue'
import ShopFooter from '@/components/ShopFooter.vue'
import ThemeSwitcher from '@/components/ThemeSwitcher.vue'
import TrovaraLogo from '@/components/TrovaraLogo.vue'
import { TROVARA_WEBSITE_URL } from '@/lib/public-links'

provide('shopCartTarget', '#header-cart')
</script>

<template>
  <div class="flex min-h-screen flex-col text-ink">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="sticky top-0 z-40 border-b border-rule bg-paper">
      <nav class="wrap flex min-h-16 flex-wrap items-center gap-x-3 whitespace-nowrap max-[360px]:gap-x-1 md:min-h-18 lg:gap-x-7" aria-label="Main navigation">
        <RouterLink to="/" class="mr-auto flex min-h-11 items-center max-[360px]:text-sm" aria-label="Trovara Shop">
          <TrovaraLogo />
        </RouterLink>
        <a class="nav-link farm-link max-[370px]:hidden" :href="TROVARA_WEBSITE_URL">The farm</a>
        <a class="nav-link hidden sm:inline-flex" :href="TROVARA_WEBSITE_URL + 'journal/'">Journal</a>
        <HiringBanner class="hidden md:inline-flex" />
        <ThemeSwitcher />
        <div id="header-cart" class="empty:hidden"></div>
      </nav>
    </header>
    <main id="main" class="wrap flex-1 pb-16 md:pb-24" tabindex="-1">
      <RouterView />
    </main>
    <ShopFooter />
  </div>
</template>

<style scoped>
@media (max-width: 580px) {
  nav:has(#header-cart:not(:empty)) .farm-link { display: none; }
}
</style>
