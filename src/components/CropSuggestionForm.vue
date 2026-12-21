<script setup lang="ts">
import { ref, watch } from 'vue'
import { shopApi } from '@/lib/shop'

const props = defineProps<{ accountEmail?: string }>()
const crop = ref('')
const guestEmail = ref('')
const busy = ref(false)
const error = ref('')
const success = ref(false)

watch(() => props.accountEmail, () => { guestEmail.value = '' })

async function submitSuggestion() {
  if (busy.value) return
  error.value = ''
  success.value = false
  const name = crop.value.trim().replace(/\s+/gu, ' ')
  const email = guestEmail.value.trim()
  if (name.length < 2 || name.length > 120) {
    error.value = 'Enter a crop name between 2 and 120 characters.'
    return
  }
  if (!props.accountEmail && !email) {
    error.value = 'Enter your email address to send a suggestion.'
    return
  }

  busy.value = true
  try {
    const result = await shopApi.suggestCrop(props.accountEmail ? { crop: name } : { crop: name, email })
    if (result.ok !== true) throw new Error('We could not confirm your suggestion. Please try again.')
    success.value = true
    crop.value = ''
    guestEmail.value = ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'We could not send your suggestion. Please try again.'
  } finally {
    busy.value = false
  }
}

</script>

<template>
  <section class="shop-panel mt-8 grid gap-6 md:grid-cols-2" aria-labelledby="crop-suggestion-title">
    <div>
      <h2 id="crop-suggestion-title" class="farm-title text-3xl text-ink">Influence our next grow cycle</h2>
      <blockquote class="mt-3 border-l-2 border-leaf pl-4 text-sm leading-6 text-note">
        “The better the information moving backwards from the table to the farm, the better food can move forwards from the farm to the table.”
      </blockquote>
    </div>
    <form aria-labelledby="crop-suggestion-title" @submit.prevent="submitSuggestion">
      <fieldset :disabled="busy" class="space-y-4">
        <label class="block text-sm font-bold text-ink">
          Crop name
          <input v-model="crop" class="shop-field" required minlength="2" maxlength="120" />
        </label>
        <label class="block text-sm font-bold text-ink">
          Email
          <input v-if="accountEmail" :value="accountEmail" class="shop-field" type="email" readonly />
          <input v-else v-model="guestEmail" class="shop-field" type="email" autocomplete="email" required maxlength="254" />
        </label>
        <button type="submit" class="primary">
          {{ busy ? 'Sending…' : 'Send crop suggestion' }}
        </button>
      </fieldset>
      <p v-if="error" class="mt-3 text-sm text-error" role="alert">{{ error }}</p>
      <p v-if="success" class="mt-3 text-sm font-semibold text-leaf" role="status">Thanks. Your crop suggestion was received.</p>
    </form>
  </section>
</template>
