<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { shopApi } from '@/lib/shop'

const route = useRoute()
const busy = ref(true)
const error = ref('')
const success = ref(false)

async function verifyEmail(token: string) {
  try {
    await shopApi.verifyEmail({ token })
    success.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to verify email. The link may be expired.'
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  const tokenParam = route.query.token
  if (!tokenParam || typeof tokenParam !== 'string') {
    error.value = 'Invalid verification link. Please request a new one.'
    busy.value = false
    return
  }
  void verifyEmail(tokenParam)
})
</script>

<template>
  <div class="account-page shop-panel">
    <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Email verification</p>
    <div v-if="busy" class="mt-8 grid min-h-40 place-items-center text-note">
      <p class="text-sm font-bold">Verifying your email…</p>
    </div>
    <div v-else-if="success" class="mt-6 text-center">
      <h1 class="farm-title text-3xl sm:text-4xl text-ink">Email verified</h1>
      <p class="mt-3 leading-7 text-note">You can now sign in to the shop.</p>
      <RouterLink to="/#shop-account" class="mt-6 inline-flex rounded-sm bg-action px-6 py-3 text-sm font-bold text-white">Return to Shop</RouterLink>
    </div>
    <div v-else class="mt-6 text-center">
      <h1 class="farm-title text-3xl sm:text-4xl text-ink">Verification failed</h1>
      <p class="mt-3 leading-7 text-note">{{ error }}</p>
      <RouterLink to="/" class="mt-6 inline-flex rounded-sm bg-action px-6 py-3 text-sm font-bold text-white">Go to account</RouterLink>
    </div>
  </div>
</template>
