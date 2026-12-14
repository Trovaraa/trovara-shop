<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { shopApi, ShopApiError, type CreditInvitation, type ShopCredits } from '@/lib/shop'

const route = useRoute()
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const token = ref('')
const invitation = ref<CreditInvitation | null>(null)
const credits = ref<ShopCredits | null>(null)
const needsSignIn = ref(false)
const form = reactive({ password: '', confirmPassword: '' })

async function claim() {
  error.value = ''
  needsSignIn.value = false
  if (form.password !== form.confirmPassword) {
    error.value = 'Passwords do not match.'
    return
  }
  busy.value = true
  try {
    const result = await shopApi.claimCredits({ token: token.value, password: form.password })
    credits.value = result.credits
    form.password = ''
    form.confirmPassword = ''
  } catch (err) {
    if (err instanceof ShopApiError && err.needsSignIn) {
      needsSignIn.value = true
    }
    error.value = err instanceof Error ? err.message : 'Unable to claim these Trovara Credits.'
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  const tokenParam = route.query.token
  if (!tokenParam || typeof tokenParam !== 'string') {
    error.value = 'This invitation link is invalid.'
    loading.value = false
    return
  }
  token.value = tokenParam
  try {
    invitation.value = (await shopApi.creditInvitation(tokenParam)).invitation
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'This invitation is invalid or has expired.'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="account-page overflow-hidden rounded-sm border border-rule bg-surface">
    <div class="bg-[#143b29] px-6 py-8 text-center sm:px-10">
      <img src="/brand/trovara-credits-symbol.svg" alt="Trovara Credits" class="mx-auto h-24 w-24" />
      <p class="mt-5 text-xs font-semibold uppercase tracking-wider text-[#c3dca8]">Trovara Credits</p>
      <h1 class="mt-3 farm-title text-4xl text-white">Your 2,000 Trovara Credits are ready.</h1>
    </div>

    <div class="p-6 sm:p-10">
      <div v-if="loading" class="grid min-h-40 place-items-center text-note">
        Checking your invitation…
      </div>

      <div v-else-if="credits" class="text-center">
        <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Account activated</p>
        <p class="mt-4 text-5xl font-semibold text-ink">{{ credits.balance.toLocaleString('en-NG') }}</p>
        <p class="mt-2 font-bold text-note">Trovara Credits</p>
        <p class="mt-6 text-sm leading-6 text-note">
          Your balance and personal referral link are now in your Trovara Farm account.
        </p>
        <div class="mt-6 rounded-sm border border-field bg-paper p-5 text-left">
          <p class="text-sm font-semibold text-ink">How your referral reward works</p>
          <ol class="mt-3 space-y-3 text-sm leading-6 text-note">
            <li><strong class="text-leaf">1.</strong> Share your personal survey link.</li>
            <li><strong class="text-leaf">2.</strong> Your friend completes the survey, activates their account, and makes their first eligible Trovara Farm purchase.</li>
            <li><strong class="text-leaf">3.</strong> Your {{ credits.referralCredits.toLocaleString('en-NG') }} Trovara Credits become available after that purchase passes its {{ credits.referralRefundWindowDays }}-day refund period without a refund.</li>
          </ol>
        </div>
        <p class="mt-5 text-xs leading-5 text-note">
          Trovara Credits can only be used to buy eligible products sold by Trovara Farm. They are promotional credits, not cash, and cannot be withdrawn or transferred.
        </p>
        <RouterLink to="/" class="mt-7 inline-flex min-h-12 items-center rounded-sm bg-action px-6 font-bold text-white">
          Open my account
        </RouterLink>
      </div>

      <template v-else-if="invitation">
        <p class="text-lg font-semibold text-ink">Hi {{ invitation.name.split(' ')[0] }},</p>
        <p class="mt-3 text-sm leading-6 text-note">
          Create a password to activate the Trovara Farm account reserved for
          <strong class="text-ink">{{ invitation.email }}</strong>.
        </p>
        <div v-if="error" class="mt-5 rounded-sm border border-error/35 bg-error/10 px-5 py-4 text-sm font-semibold text-error" role="alert">
          {{ error }}
          <RouterLink v-if="needsSignIn" to="/" class="mt-3 block font-bold text-leaf">
            Sign in to your account
          </RouterLink>
        </div>
        <form class="mt-6 grid gap-4" @submit.prevent="claim">
          <label class="text-sm font-bold text-ink">
            Create password
            <input v-model="form.password" required type="password" minlength="8" maxlength="128" autocomplete="new-password" class="shop-field" />
          </label>
          <label class="text-sm font-bold text-ink">
            Confirm password
            <input v-model="form.confirmPassword" required type="password" minlength="8" maxlength="128" autocomplete="new-password" class="shop-field" />
          </label>
          <button type="submit" class="min-h-12 rounded-sm bg-action px-5 font-bold text-white disabled:opacity-60" :disabled="busy">
            {{ busy ? 'Activating…' : 'Activate account and claim 2,000 Trovara Credits' }}
          </button>
        </form>
        <p class="mt-6 text-xs leading-5 text-note">
          Trovara Credits can only be used to buy eligible products sold by Trovara Farm. They are promotional credits, not cash. Referral credits become available only after the referred friend's first eligible purchase passes its refund period. This invitation expires
          {{ new Date(invitation.expiresAt).toLocaleDateString('en-NG') }}.
        </p>
      </template>

      <div v-else class="text-center">
        <h2 class="farm-title text-3xl sm:text-4xl text-ink">Invitation unavailable</h2>
        <p class="mt-3 text-sm leading-6 text-note">{{ error }}</p>
        <RouterLink to="/" class="mt-6 inline-flex rounded-sm border border-field px-5 py-3 text-sm font-bold text-ink">Go to shop</RouterLink>
      </div>
    </div>
  </div>
</template>
