<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import type { ShopOrder } from '@/lib/shop'

const props = defineProps<{
  order: ShopOrder
  confirm: (id: string) => Promise<void>
}>()

const headingId = useId()
const saving = ref(false)
const error = ref('')
const savedHeading = ref<HTMLHeadingElement | null>(null)
const report = computed(() => props.order.deliveryVerification?.customer)
const reportedQuantities = computed(() =>
  new Map(report.value?.items.map(({ orderItemId, quantity }) => [orderItemId, quantity])),
)
const confirmedInFull = computed(() =>
  report.value?.items.length === props.order.items.length &&
  props.order.items.every(({ orderItemId, quantity }) =>
    orderItemId && reportedQuantities.value.get(orderItemId) === quantity,
  ),
)
const canConfirm = computed(() =>
  Boolean(props.order.deliveryVerification) &&
  ['dispatched', 'delivered'].includes(props.order.status) &&
  props.order.items.length > 0,
)

async function confirmDelivery() {
  if (saving.value || report.value || !canConfirm.value) return
  saving.value = true
  error.value = ''
  try {
    await props.confirm(props.order.id)
    await nextTick()
    savedHeading.value?.focus({ preventScroll: true })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not confirm your delivery. Try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="report || canConfirm" :aria-labelledby="headingId" class="mt-5 border-t border-slate-800 pt-4">
    <div v-if="report" role="status">
      <h4 :id="headingId" ref="savedHeading" tabindex="-1" class="font-black text-os-fg">
        {{ confirmedInFull ? 'Delivery confirmed' : 'Delivery report recorded' }}
      </h4>
      <time class="mt-1 block text-xs text-slate-400" :datetime="report.recordedAt">
        {{ new Date(report.recordedAt).toLocaleString('en-NG') }}
      </time>
      <dl v-if="!confirmedInFull" class="mt-3 space-y-2 text-sm">
        <template v-for="line in order.items" :key="line.orderItemId">
          <div v-if="line.orderItemId && reportedQuantities.has(line.orderItemId)" class="flex justify-between gap-4">
            <dt>{{ line.productName }}</dt>
            <dd class="text-slate-400">{{ reportedQuantities.get(line.orderItemId) }} {{ line.unit }} received</dd>
          </div>
        </template>
      </dl>
    </div>
    <div v-else>
      <h4 :id="headingId" class="font-black text-os-fg">Have these items been delivered?</h4>
      <p :id="`${headingId}-help`" class="mt-1 text-sm text-slate-400">Select Yes once the whole order has arrived.</p>
      <button
        type="button"
        :aria-describedby="`${headingId} ${headingId}-help`"
        class="mt-3 rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
        :disabled="saving"
        @click="confirmDelivery"
      >{{ saving ? 'Confirming…' : 'Yes' }}</button>
      <p v-if="error" role="alert" class="mt-2 text-sm text-red-400">{{ error }}</p>
    </div>
  </section>
</template>
