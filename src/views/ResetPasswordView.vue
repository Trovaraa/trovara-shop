<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { shopApi } from '@/lib/shop'

const route = useRoute()
const busy = ref(false)
const error = ref('')
const success = ref(false)
const token = ref('')
const form = reactive({ password: '', confirmPassword: '' })

async function submitReset() {
  error.value = ''
  if (form.password !== form.confirmPassword) {
    error.value = 'Passwords do not match.'
    return
  }
  busy.value = true
  try {
    await shopApi.resetPassword({ token: token.value, newPassword: form.password })
    success.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to reset password. The link may be expired.'
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  const tokenParam = route.query.token
  if (!tokenParam || typeof tokenParam !== 'string') {
    error.value = 'Invalid reset link. Please request a new one.'
    return
  }
  token.value = tokenParam
})
</script>

<template>
  <div class="account-page shop-panel">
    <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Password reset</p>
    <div v-if="success" class="mt-6 text-center">
      <h1 class="farm-title text-3xl sm:text-4xl text-ink">Password changed</h1>
      <p class="mt-3 leading-7 text-note">You can now sign in to your Trovara account with your new password.</p>
      <RouterLink to="/" class="mt-6 inline-flex rounded-sm bg-action px-6 py-3 text-sm font-bold text-white">Go to account</RouterLink>
    </div>
    <div v-else class="mt-6">
      <h1 class="farm-title text-3xl sm:text-4xl text-ink">Set your new password</h1>
      <div v-if="error" class="mt-4 rounded-sm border border-error/35 bg-error/10 px-5 py-4 text-sm font-semibold text-error">
        {{ error }}
      </div>
      <form v-if="token" class="mt-6 grid gap-4" @submit.prevent="submitReset">
        <label class="text-sm font-bold text-ink">
          New password
          <input
            v-model="form.password"
            required
            type="password"
            minlength="8"
            autocomplete="new-password"
            class="shop-field"
          />
        </label>
        <label class="text-sm font-bold text-ink">
          Confirm new password
          <input
            v-model="form.confirmPassword"
            required
            type="password"
            minlength="8"
            autocomplete="new-password"
            class="shop-field"
          />
        </label>
        <button type="submit" class="rounded-sm bg-action py-3 text-sm font-bold text-white" :disabled="busy">
          {{ busy ? 'Resetting password…' : 'Reset password' }}
        </button>
      </form>
      <p class="mt-6 text-center text-sm text-note">
        <RouterLink to="/" class="font-bold text-leaf hover:underline">Back to account</RouterLink>
      </p>
    </div>
  </div>
</template>
