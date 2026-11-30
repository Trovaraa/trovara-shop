<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import type { ShopDeliveryQuantity, ShopOrder } from '@/lib/shop'

const props = defineProps<{
  order: ShopOrder
  save: (id: string, items: ShopDeliveryQuantity[]) => Promise<void>
}>()

const receiptId = useId()
const maxQuantity = 2_147_483_647
const editing = ref(false)
const saving = ref(false)
const error = ref('')
const quantities = ref<Record<string, number | ''>>({})
const confirmButton = ref<HTMLButtonElement | null>(null)
const formHeading = ref<HTMLHeadingElement | null>(null)
const savedHeading = ref<HTMLHeadingElement | null>(null)

const lines = computed(() => props.order.items.flatMap((item) =>
  item.orderItemId ? [{ ...item, orderItemId: item.orderItemId }] : [],
))
const receipt = computed(() => props.order.deliveryVerification?.customer)
const received = computed(() => new Map(receipt.value?.items.map((item) => [item.orderItemId, item.quantity])))
const canConfirm = computed(() =>
  Boolean(props.order.deliveryVerification) &&
  ['dispatched', 'delivered'].includes(props.order.status) &&
  lines.value.length > 0 && lines.value.length === props.order.items.length &&
  new Set(lines.value.map((item) => item.orderItemId)).size === lines.value.length,
)

async function start() {
  quantities.value = Object.fromEntries(lines.value.map((item) => [item.orderItemId, item.quantity]))
  error.value = ''
  editing.value = true
  await nextTick()
  formHeading.value?.focus()
}

async function cancel() {
  editing.value = false
  await nextTick()
  confirmButton.value?.focus()
}

async function submit() {
  if (saving.value || receipt.value || !editing.value || !canConfirm.value) return
  const items: ShopDeliveryQuantity[] = []
  for (const line of lines.value) {
    const quantity = quantities.value[line.orderItemId]
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 0 || quantity > maxQuantity) {
      error.value = 'Enter a valid whole quantity for each item. Use 0 for a missing item.'
      return
    }
    items.push({ orderItemId: line.orderItemId, quantity })
  }
  saving.value = true
  error.value = ''
  try {
    await props.save(props.order.id, items)
    editing.value = false
    await nextTick()
    savedHeading.value?.focus()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not save your delivery receipt. Try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="receipt || canConfirm" class="mt-5 border-t border-slate-800 pt-4">
    <div v-if="receipt" role="status">
      <h4 ref="savedHeading" tabindex="-1" class="font-black text-os-fg">Receipt recorded</h4>
      <time class="mt-1 block text-xs text-slate-400" :datetime="receipt.recordedAt">
        {{ new Date(receipt.recordedAt).toLocaleString('en-NG') }}
      </time>
      <dl class="mt-3 space-y-2 text-sm">
        <div v-for="line in lines" :key="line.orderItemId" class="flex justify-between gap-4">
          <dt>{{ line.productName }}</dt>
          <dd v-if="received.has(line.orderItemId)" class="text-slate-400">
            {{ received.get(line.orderItemId) }} {{ line.unit }} received
          </dd>
        </div>
      </dl>
    </div>
    <form v-else-if="editing" :aria-labelledby="receiptId" @submit.prevent="submit">
      <h4 :id="receiptId" ref="formHeading" tabindex="-1" class="font-black text-os-fg">Confirm what you received</h4>
      <p class="mt-1 text-sm leading-6 text-slate-400">Enter the quantities you received. Use 0 for a missing item.</p>
      <fieldset :disabled="saving" class="mt-3 space-y-3">
        <label
          v-for="line in lines"
          :key="line.orderItemId"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"
        >
          <span>
            <span class="block font-bold text-os-fg">{{ line.productName }}</span>
            <span class="text-xs text-slate-400">{{ line.quantity }} {{ line.unit }} ordered</span>
          </span>
          <span class="flex items-center gap-2">
            <span class="text-xs text-slate-400">Received ({{ line.unit }})</span>
            <input
              v-model.number="quantities[line.orderItemId]"
              type="number"
              inputmode="numeric"
              min="0"
              :max="maxQuantity"
              step="1"
              required
              class="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-os-fg"
            />
          </span>
        </label>
        <p class="text-xs leading-5 text-slate-400">Check the quantities before saving. You can submit this receipt once.</p>
        <div class="flex flex-wrap gap-3">
          <button type="submit" class="rounded-xl bg-farm-green px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            {{ saving ? 'Saving receipt…' : 'Save receipt' }}
          </button>
          <button type="button" class="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-os-fg" @click="cancel">Cancel</button>
        </div>
      </fieldset>
      <p v-if="error" role="alert" class="mt-2 text-sm text-red-400">{{ error }}</p>
    </form>
    <button
      v-else
      ref="confirmButton"
      type="button"
      class="rounded-xl bg-farm-green px-4 py-3 text-sm font-bold text-white"
      @click="start"
    >Confirm receipt</button>
  </section>
</template>
