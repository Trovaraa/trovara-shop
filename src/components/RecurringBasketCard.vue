<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatShopPrice, shopApi, type RecurringChange, type ShopProduct, type ShopRecurringOrder } from '@/lib/shop'
import { formatDeliveryDate, formatDeliveryHours, type ScheduledDeliverySlot } from '@/lib/shop-delivery'

const props = defineProps<{
  plan: ShopRecurringOrder
  products: ShopProduct[]
  slots: ScheduledDeliverySlot[]
  now: number
  reviewBlocked: boolean
  busy: boolean
  familyAvailable: boolean
}>()
const emit = defineEmits<{ review: []; stop: []; saved: [plan: ShopRecurringOrder] }>()
const mode = ref<RecurringChange['action'] | 'stop' | null>(null)
const saving = ref(false)
const error = ref('')
const saved = ref('')
const quantities = ref<Record<string, number>>({})
const slotId = ref('')
const deliveryDate = ref('')
const chosenSlot = computed(() => props.slots.find((slot) => slot.id === slotId.value))
const locked = computed(() => props.busy || saving.value)
const closed = computed(() => !!props.plan.orderCutoffAt && Date.parse(props.plan.orderCutoffAt) < props.now)
const canManage = computed(() => !!props.plan.updatedAt && !!props.plan.orderCutoffAt)
const lines = computed(() => props.plan.items.map((item) => ({
  ...item, product: props.products.find((product) => product.id === item.productId),
})))
const missing = computed(() => lines.value.some((line) => !line.product))
const unavailable = computed(() => props.plan.familyBasketActive && !props.familyAvailable)
const needsWindow = computed(() => props.plan.deliverySlotId && (
  props.plan.deliverySlotActive === false ||
  (props.plan.deliveryDate && !props.slots.some((slot) => slot.id === props.plan.deliverySlotId))
))
const items = computed(() => props.products.map((product) => ({
  productId: product.id, quantity: quantities.value[product.id] ?? 0,
})).filter(({ quantity }) => quantity > 0))
const secondary = 'min-h-11 rounded-sm border border-field px-3 py-2 text-sm font-semibold text-ink hover:bg-muted disabled:opacity-50'
const dateFormat = new Intl.DateTimeFormat('en-NG', {
  timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function localTime(iso: string) {
  return dateFormat.format(new Date(iso)) + ' WAT'
}
function minimum(product: ShopProduct) {
  return props.plan.familyBasketActive ? product.familyBasketQuantity : 0
}
function chooseSlot(id: string) {
  slotId.value = id
  deliveryDate.value = chosenSlot.value?.nextDeliveryDate ?? ''
  if (id === props.plan.deliverySlotId && props.plan.deliveryDate && props.plan.deliveryDate >= deliveryDate.value) {
    deliveryDate.value = props.plan.deliveryDate
  }
}
function begin(action: typeof mode.value) {
  saved.value = ''
  error.value = ''
  mode.value = action
  if (action === 'edit') {
    quantities.value = Object.fromEntries(props.products.map((product) => {
      const current = props.plan.items.find((item) => item.productId === product.id)
      return [product.id, Math.max(minimum(product), current?.quantity ?? 0)]
    }))
  }
  if (action === 'reschedule') {
    chooseSlot(props.slots.find((slot) => slot.id === props.plan.deliverySlotId)?.id ?? props.slots[0]?.id ?? '')
  }
}
watch(() => props.plan.updatedAt, () => { mode.value = null })

async function submit() {
  if (!mode.value || locked.value) return
  if (mode.value === 'stop') {
    mode.value = null
    emit('stop')
    return
  }
  if (closed.value) return
  let change: RecurringChange
  if (mode.value === 'edit') {
    if (!items.value.length || items.value.length > 20) {
      error.value = 'Choose between 1 and 20 products.'
      return
    }
    change = { action: 'edit', items: items.value }
  } else if (mode.value === 'reschedule') {
    const slot = chosenSlot.value
    if (!slot || !deliveryDate.value || deliveryDate.value < slot.nextDeliveryDate ||
      new Date(deliveryDate.value + 'T00:00:00Z').getUTCDay() !== slot.dayOfWeek) {
      error.value = 'Choose an available date that matches the delivery day.'
      return
    }
    change = { action: 'reschedule', deliverySlotId: slot.id, deliveryDate: deliveryDate.value }
  } else {
    change = { action: 'skip' }
  }
  error.value = ''
  saving.value = true
  try {
    const { plan } = await shopApi.updateRecurringOrder(props.plan, change)
    saved.value = change.action === 'skip' ? 'Skipped one delivery.' :
      change.action === 'edit' ? 'Basket saved for future checkouts.' : 'Delivery schedule updated.'
    mode.value = null
    emit('saved', plan)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to update your basket. Please try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="rounded-sm border border-rule bg-paper p-4 text-sm leading-6 text-ink sm:p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 class="text-base font-bold capitalize">{{ plan.frequency }} {{ plan.familyBasketActive ? 'Family Basket' : 'basket' }}</h4>
        <p class="mt-1 font-semibold text-leaf">{{ localTime(plan.nextCheckoutAt) }}<template v-if="plan.deliveryLabel"> · {{ plan.deliveryLabel }}</template></p>
        <p v-if="plan.orderCutoffAt" class="text-note">
          {{ closed ? 'Changes closed' : 'Make changes by' }} {{ localTime(plan.orderCutoffAt) }}
        </p>
      </div>
      <button v-if="!mode" type="button" class="primary" :disabled="locked || reviewBlocked || closed || missing || unavailable || !!needsWindow" @click="emit('review')">
        Review &amp; checkout
      </button>
    </div>
    <ul class="mt-3 divide-y divide-rule border-y border-rule py-1">
      <li v-for="line in lines" :key="line.productId" class="flex justify-between gap-4 py-1">
        <span>{{ line.product?.name ?? 'Unavailable item' }}</span>
        <span class="shrink-0 font-semibold tabular-nums">{{ line.quantity }} {{ line.product?.unit }}</span>
      </li>
    </ul>
    <p v-if="missing" class="mt-2 text-error">Edit your basket to remove unavailable items before checkout.</p>
    <p v-if="unavailable" class="mt-2 text-error">The standard Family Basket is temporarily unavailable.</p>
    <p v-if="needsWindow && !closed" class="mt-2 text-error">This window is unavailable. Reschedule before checkout.</p>
    <p v-if="closed" class="mt-2 text-note">The cutoff has passed. No order will be placed automatically.</p>
    <p v-if="saved" role="status" class="mt-3 font-semibold text-leaf">{{ saved }}</p>
    <div v-if="!mode" class="mt-4 flex flex-wrap gap-2">
      <template v-if="canManage && !closed">
        <button type="button" :class="secondary" :disabled="locked || unavailable || !products.length" @click="begin('edit')">Edit basket</button>
        <button v-if="slots.length" type="button" :class="secondary" :disabled="locked" @click="begin('reschedule')">Reschedule</button>
        <button v-if="plan.skipTo" type="button" :class="secondary" :disabled="locked" @click="begin('skip')">Skip next delivery</button>
      </template>
      <button type="button" class="min-h-11 px-2 font-semibold text-note underline" :disabled="locked" @click="begin('stop')">Stop recurring</button>
    </div>
    <form v-else class="mt-4" @submit.prevent="submit">
      <template v-if="mode === 'edit'">
        <h5 class="font-bold">Edit products and add-ons</h5>
        <p class="text-note">Set an extra to 0 to remove it. Prices and stock are checked at checkout.</p>
        <p v-if="missing" class="text-error">Saving will remove the unavailable items above.</p>
        <label v-for="product in products" :key="product.id" class="mt-2 flex items-center justify-between gap-3">
          <span>
            <strong>{{ product.name }}</strong> · {{ formatShopPrice(product.priceKobo, product.currency) }} / {{ product.unit }}
            <span v-if="minimum(product)" class="block text-xs text-leaf">Includes {{ minimum(product) }} {{ product.unit }} as standard</span>
          </span>
          <input v-model.number="quantities[product.id]" class="min-h-11 w-20 shrink-0 rounded-sm border border-field bg-surface px-2 text-base" type="number" :aria-label="product.name + ' quantity'" :min="minimum(product)" max="100" step="1" required />
        </label>
      </template>
      <template v-else-if="mode === 'reschedule'">
        <p class="text-note">Choose the next delivery. Future repeats follow this schedule. Availability is checked at checkout.</p>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <label>Delivery window
            <select class="shop-field" :value="slotId" required @change="chooseSlot(($event.target as HTMLSelectElement).value)">
              <option v-for="slot in slots" :key="slot.id" :value="slot.id">{{ slot.label }} · {{ formatDeliveryHours(slot) }} WAT</option>
            </select>
          </label>
          <label>Next delivery date
            <input v-model="deliveryDate" type="date" class="shop-field" :min="chosenSlot?.nextDeliveryDate" step="7" required />
          </label>
        </div>
        <p v-if="chosenSlot" class="mt-2 text-note">First available date is {{ formatDeliveryDate(chosenSlot.nextDeliveryDate) }}. Choose the same weekday.</p>
      </template>
      <p v-else-if="mode === 'skip' && plan.skipTo">Skip this delivery and move the next checkout to <strong>{{ localTime(plan.skipTo) }}</strong>?</p>
      <p v-else>Stop repeating this basket? Orders already placed will stay unchanged.</p>
      <p v-if="error" role="alert" class="mt-3 text-error">{{ error }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button class="primary" :disabled="locked || (mode !== 'stop' && closed)" type="submit">
          {{ saving ? 'Saving…' : mode === 'edit' ? 'Save basket' : mode === 'reschedule' ? 'Save schedule' : mode === 'skip' ? 'Confirm skip' : 'Confirm stop' }}
        </button>
        <button type="button" :disabled="locked" :class="secondary" @click="begin(null)">Cancel</button>
      </div>
    </form>
  </section>
</template>
