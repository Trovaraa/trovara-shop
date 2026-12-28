<script setup lang="ts">
import { ref } from 'vue'
import type { ShopTransfer } from '@/lib/shop'

defineProps<{ transfer: ShopTransfer }>()
const feedback = ref('')
async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    feedback.value = label + ' copied.'
  } catch {
    feedback.value = 'Select the text above and copy it manually.'
  }
}
</script>

<template>
  <section class="mt-4 min-w-0 rounded-sm border border-field bg-white p-4 text-sm leading-6 text-ink">
    <h3 class="font-bold">Bank transfer · {{ (transfer.amountKobo / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' }) }}</h3>
    <p class="mt-1 break-words">{{ transfer.bank }} · {{ transfer.accountName }}</p>
    <div class="flex flex-wrap items-center gap-x-4">
      <strong class="select-all font-mono text-lg">{{ transfer.accountNumber }}</strong>
      <button type="button" class="min-h-11 font-bold text-leaf underline" @click="copy(transfer.accountNumber, 'Account number')">Copy account number</button>
    </div>
    <p class="mt-2">Use this full order ID as your transfer narration.</p>
    <code class="block select-all break-all font-bold">{{ transfer.narration }}</code>
    <button type="button" class="min-h-11 font-bold text-leaf underline" @click="copy(transfer.narration, 'Order ID')">Copy order ID</button>
    <p role="status" class="text-leaf">{{ feedback }}</p>
    <p class="text-note">Transfer only once. If you’ve paid, wait for Finance to confirm the credit.</p>
  </section>
</template>
