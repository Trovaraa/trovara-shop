<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import {
  shopApi,
  ShopApiError,
  formatShopPrice,
  isAllowedPaystackCheckoutUrl,
  type ShopAccount,
  type ShopCatalog,
  type ShopOrder,
  type ShopProduct,
  type ShopCredits,
  type ShopDeliverySlot,
  type ShopDraftBasket,
  type ShopRecurringOrder,
} from '@/lib/shop'
import { bookableDeliverySlots, formatDeliveryDate, formatDeliveryHours } from '@/lib/shop-delivery'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { TELEGRAM_ORDER_URL } from '@/lib/telegram'
import OrderDeliveryConfirmation from '@/components/OrderDeliveryConfirmation.vue'
import ShopHeroArt from '@/components/ShopHeroArt.vue'
import { FARM_PRODUCTS_URL, productImage } from '@/lib/farm'
import { applyShopIndexing } from '@/lib/indexing'

type Tab = 'shop' | 'credits' | 'orders' | 'connect'
type AuthMode = 'login' | 'register' | 'forgot'

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const authError = ref('')
const authNotice = ref('')
const catalogWarning = ref('')
const sessionWarning = ref('')
const checkoutError = ref('')
const checkoutNeedsRefresh = ref(false)
const refreshingCatalog = ref(false)
const activeTab = ref<Tab>('shop')
const authMode = ref<AuthMode>('register')
const account = ref<ShopAccount | null>(null)
watch(account, (value) => {
  applyShopIndexing(window.location.pathname, Boolean(window.location.search), Boolean(value))
}, { immediate: true, flush: 'post' })
const products = ref<ShopProduct[]>([])
const deliverySlots = ref<ShopDeliverySlot[]>([])
const deliveryTimeZone = ref<ShopCatalog['deliveryTimeZone']>()
const deliveryClock = ref(Date.now())
const familyBasketAvailable = ref<ShopCatalog['familyBasketAvailable']>()
const orders = ref<ShopOrder[]>([])
const recurringOrders = ref<ShopRecurringOrder[]>([])
const credits = ref<ShopCredits | null>(null)
const channels = ref<{ channel: string; name: string | null }[]>([])
const linkCode = ref('')
const linkExpiry = ref('')
const showLinkForm = ref(false)
const cart = reactive<Record<string, number>>({})
const familyBasketActive = ref(false)
const showCheckout = ref(false)
const needsVerification = ref(false)
const authForm = reactive({ name: '', email: '', phone: '', password: '' })
const checkoutForm = reactive({
  address: '',
  phone: '',
  deliverySlotId: '',
  deliveryDate: '',
  recurrenceFrequency: '' as '' | 'weekly' | 'fortnightly' | 'monthly',
  recurringOrderId: '',
})

const telegramLinked = computed(() =>
  channels.value.some((channel) => channel.channel.toLowerCase() === 'telegram'),
)
const whatsappLinked = computed(() =>
  channels.value.some((channel) => channel.channel.toLowerCase() === 'whatsapp'),
)
const hasLinkedChannels = computed(() => channels.value.length > 0)
const cartLines = computed(() =>
  products.value
    .filter((product) => (cart[product.id] ?? 0) > 0)
    .map((product) => ({ product, quantity: cart[product.id] ?? 0 })),
)
const cartCount = computed(() => cartLines.value.reduce((sum, line) => sum + line.quantity, 0))
const cartTotalKobo = computed(() =>
  cartLines.value.reduce((sum, line) => sum + line.product.priceKobo * line.quantity, 0),
)
const familyBasketProducts = computed(() =>
  familyBasketAvailable.value === false
    ? []
    : products.value.filter((product) => product.familyBasketQuantity > 0),
)
const familyBasketNeedsReview = computed(() =>
  familyBasketActive.value && (
    !familyBasketProducts.value.length ||
    familyBasketProducts.value.some((product) => (cart[product.id] ?? 0) < product.familyBasketQuantity)
  ),
)
const familyBasketPriceKobo = computed(() =>
  familyBasketProducts.value.reduce(
    (sum, product) => sum + product.priceKobo * product.familyBasketQuantity,
    0,
  ),
)
const latestOrder = computed(() => orders.value[0] ?? null)
const scheduledDeliverySlots = computed(() =>
  deliveryTimeZone.value ? bookableDeliverySlots(deliverySlots.value, deliveryClock.value) : [],
)
const checkoutDeliverySlots = computed(() =>
  deliveryTimeZone.value ? scheduledDeliverySlots.value : deliverySlots.value,
)
const checkoutDeliverySlot = computed(() =>
  checkoutDeliverySlots.value.find((slot) => slot.id === checkoutForm.deliverySlotId),
)
const checkoutWindowMissing = computed(() =>
  Boolean(deliveryTimeZone.value && deliverySlots.value.length && !checkoutDeliverySlot.value),
)
const nextScheduledDelivery = computed(() => scheduledDeliverySlots.value[0])

let linkPollTimer: ReturnType<typeof setInterval> | null = null
let basketSyncTimer: ReturnType<typeof setTimeout> | null = null
let deliveryClockTimer: ReturnType<typeof setInterval> | null = null

function stopLinkPoll() {
  if (linkPollTimer) {
    clearInterval(linkPollTimer)
    linkPollTimer = null
  }
}

function stopBasketSync() {
  if (basketSyncTimer) {
    clearTimeout(basketSyncTimer)
    basketSyncTimer = null
  }
}

function basketPayload() {
  return {
    items: cartLines.value.map((line) => ({
      productId: line.product.id,
      quantity: line.quantity,
    })),
    familyBasketActive: familyBasketActive.value,
  }
}

async function syncBasket() {
  stopBasketSync()
  if (!account.value) return
  try {
    await shopApi.saveBasket(basketPayload())
  } catch {
    sessionWarning.value = 'Your basket is still on this device, but it could not be synced to your account or linked chat.'
  }
}

function scheduleBasketSync() {
  if (!account.value) return
  stopBasketSync()
  basketSyncTimer = setTimeout(() => void syncBasket(), 300)
}

function hydrateBasket(basket: ShopDraftBasket) {
  for (const key of Object.keys(cart)) delete cart[key]
  const activeIds = new Set(products.value.map((product) => product.id))
  for (const item of basket.items) {
    if (activeIds.has(item.productId)) cart[item.productId] = item.quantity
  }
  familyBasketActive.value = basket.familyBasketActive && basket.items.length > 0
}

function minimumQuantity(productId: string) {
  if (!familyBasketActive.value) return 0
  return products.value.find((product) => product.id === productId)?.familyBasketQuantity ?? 0
}

function setQuantity(productId: string, quantity: number) {
  cart[productId] = Math.max(minimumQuantity(productId), Math.min(100, quantity))
  scheduleBasketSync()
}

function buildFamilyBasket() {
  if (!familyBasketProducts.value.length) return
  familyBasketActive.value = true
  for (const product of familyBasketProducts.value) {
    cart[product.id] = Math.max(cart[product.id] ?? 0, product.familyBasketQuantity)
  }
  scheduleBasketSync()
  document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function keepIndividualProducts() {
  familyBasketActive.value = false
  checkoutForm.recurringOrderId = ''
  checkoutForm.recurrenceFrequency = ''
  scheduleBasketSync()
}

function clearBasket(sync = true) {
  for (const key of Object.keys(cart)) delete cart[key]
  familyBasketActive.value = false
  checkoutForm.recurringOrderId = ''
  checkoutForm.recurrenceFrequency = ''
  if (sync) scheduleBasketSync()
}

function dateInputValue(date: Date) {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function legacyNextDeliveryDate(slot: ShopDeliverySlot) {
  const now = new Date()
  const candidate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const daysAhead = (slot.dayOfWeek - candidate.getUTCDay() + 7) % 7
  candidate.setUTCDate(candidate.getUTCDate() + daysAhead)
  const [hour, minute] = slot.startTime.split(':').map(Number)
  candidate.setUTCHours(hour, minute, 0, 0)
  if (candidate.getTime() - now.getTime() < slot.cutoffHours * 60 * 60 * 1000) {
    candidate.setUTCDate(candidate.getUTCDate() + 7)
  }
  return dateInputValue(candidate)
}

function selectDeliverySlot(slotId: string) {
  const slot = checkoutDeliverySlots.value.find((candidate) => candidate.id === slotId)
  checkoutForm.deliverySlotId = slot?.id ?? ''
  checkoutForm.deliveryDate = !slot ? '' : deliveryTimeZone.value
    ? slot.nextDeliveryDate ?? ''
    : legacyNextDeliveryDate(slot)
}

function prepareDeliverySelection(preferredId = checkoutForm.deliverySlotId) {
  deliveryClock.value = Date.now()
  const slot = checkoutDeliverySlots.value.find((candidate) => candidate.id === preferredId)
    ?? checkoutDeliverySlots.value[0]
  if (
    slot?.id === checkoutForm.deliverySlotId &&
    checkoutForm.deliveryDate &&
    (!slot.nextDeliveryDate || checkoutForm.deliveryDate >= slot.nextDeliveryDate)
  ) return
  selectDeliverySlot(slot?.id ?? '')
}

function setCatalog(catalog: ShopCatalog) {
  products.value = catalog.products ?? []
  deliverySlots.value = catalog.deliverySlots ?? []
  deliveryTimeZone.value = catalog.deliveryTimeZone === 'Africa/Lagos' ? catalog.deliveryTimeZone : undefined
  familyBasketAvailable.value = catalog.familyBasketAvailable
  deliveryClock.value = Date.now()
}

async function refreshCatalog() {
  refreshingCatalog.value = true
  try {
    setCatalog(await shopApi.catalog())
    clearMessages()
    prepareDeliverySelection()
    if (familyBasketNeedsReview.value && showCheckout.value) {
      showCheckout.value = false
      activeTab.value = 'shop'
      await nextTick()
      document.getElementById('family-basket-review')?.focus()
    }
  } catch {
    const message = 'We could not update the shop right now. Your basket is still here. Please try again.'
    if (showCheckout.value) checkoutError.value = message
    else error.value = message
  } finally {
    refreshingCatalog.value = false
  }
}

function clearMessages() {
  error.value = ''
  notice.value = ''
  authError.value = ''
  authNotice.value = ''
  checkoutError.value = ''
  checkoutNeedsRefresh.value = false
}

function clearAuthMessages() {
  authError.value = ''
  authNotice.value = ''
}

function setAuthMode(mode: AuthMode) {
  authMode.value = mode
  clearAuthMessages()
}

function scrollToAccount() {
  document.getElementById('shop-account')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

async function viewProducts() {
  activeTab.value = 'shop'
  await nextTick()
  document.getElementById(familyBasketProducts.value.length ? 'family-basket' : 'shop-products-heading')?.focus()
}

async function openSignIn() {
  setAuthMode('login')
  await nextTick()
  document.getElementById('shop-account-heading')?.focus()
}

async function refreshChannels() {
  if (!account.value) return
  const me = await shopApi.me()
  channels.value = me.channels
}

async function loadAccountData() {
  if (!account.value) return
  const hadLocalBasket = cartCount.value > 0
  const [orderData, me, creditData, recurringData, basketData] = await Promise.all([
    shopApi.orders(),
    shopApi.me(),
    shopApi.credits(),
    (shopApi.recurringOrders?.() ?? Promise.resolve({ recurringOrders: [] })).catch(() => ({
      recurringOrders: [],
    })),
    shopApi.basket(),
  ])
  orders.value = orderData.orders
  channels.value = me.channels
  credits.value = creditData.credits
  recurringOrders.value = recurringData.recurringOrders
  if (hadLocalBasket) scheduleBasketSync()
  else hydrateBasket(basketData.basket)
}

async function submitAuth() {
  clearAuthMessages()
  busy.value = true
  try {
    if (authMode.value === 'register') {
      const result = await shopApi.register({
        name: authForm.name,
        email: authForm.email,
        phone: authForm.phone || undefined,
        password: authForm.password,
      })
      authForm.password = ''
      authNotice.value = result.message || 'Check your email to verify your account.'
      needsVerification.value = true
    } else {
      const result = await shopApi.login({ email: authForm.email, password: authForm.password })
      account.value = result.account
      checkoutForm.phone = result.account.phone ?? ''
      authForm.password = ''
      needsVerification.value = false
      authNotice.value = 'Welcome back.'
      await loadAccountData()
    }
  } catch (err) {
    if (err instanceof ShopApiError && err.needsVerification) {
      needsVerification.value = true
      authNotice.value = err.message || 'Please verify your email address before signing in.'
      authError.value = ''
    } else {
      authError.value = err instanceof Error ? err.message : 'Unable to sign in.'
    }
    scrollToAccount()
  } finally {
    busy.value = false
  }
}

async function submitForgotPassword() {
  clearAuthMessages()
  busy.value = true
  try {
    const result = await shopApi.forgotPassword({ email: authForm.email })
    authNotice.value = result.message || 'Check your email for a password reset link.'
    authForm.email = ''
  } catch (err) {
    authError.value = err instanceof Error ? err.message : 'Unable to send reset link.'
    scrollToAccount()
  } finally {
    busy.value = false
  }
}

async function resendVerification() {
  clearAuthMessages()
  busy.value = true
  try {
    const result = await shopApi.resendVerification({ email: authForm.email })
    authNotice.value = result.message || 'Verification email sent. Check your inbox.'
  } catch (err) {
    authError.value = err instanceof Error ? err.message : 'Unable to resend verification.'
    scrollToAccount()
  } finally {
    busy.value = false
  }
}

async function logout() {
  clearMessages()
  busy.value = true
  try {
    await shopApi.logout()
    account.value = null
    orders.value = []
    recurringOrders.value = []
    credits.value = null
    channels.value = []
    linkCode.value = ''
    showLinkForm.value = false
    stopLinkPoll()
    stopBasketSync()
    activeTab.value = 'shop'
  } finally {
    busy.value = false
  }
}

function beginCheckout() {
  clearMessages()
  if (!cartCount.value || familyBasketNeedsReview.value) return
  if (!account.value) {
    authMode.value = 'login'
    authError.value = 'Create an account or sign in before checkout so your order can be tracked.'
    authNotice.value = ''
    scrollToAccount()
    return
  }
  checkoutForm.phone = checkoutForm.phone || account.value.phone || ''
  prepareDeliverySelection()
  showCheckout.value = true
}

function reorder(order: ShopOrder) {
  clearMessages()
  clearBasket(false)
  for (const item of order.items) {
    if (item.productId && products.value.some((product) => product.id === item.productId)) {
      cart[item.productId] = item.quantity
    }
  }
  if (!cartCount.value) {
    error.value = 'The products from this order are not currently available.'
    return
  }
  scheduleBasketSync()
  activeTab.value = 'shop'
  beginCheckout()
}

async function confirmDelivery(id: string) {
  const currentAccount = account.value
  if (!currentAccount) throw new Error('Sign in to confirm your delivery.')
  const { deliveryVerification } = await shopApi.confirmDelivery(id)
  if (account.value !== currentAccount) return
  orders.value = orders.value.map((order) => order.id === id ? { ...order, deliveryVerification } : order)
}

function reviewRecurring(plan: ShopRecurringOrder) {
  clearMessages()
  clearBasket(false)
  for (const item of plan.items) {
    if (products.value.some((product) => product.id === item.productId)) {
      cart[item.productId] = item.quantity
    }
  }
  familyBasketActive.value = plan.familyBasketActive === true
  checkoutForm.address = plan.address
  checkoutForm.phone = plan.phone || account.value?.phone || ''
  checkoutForm.recurrenceFrequency = plan.frequency
  checkoutForm.recurringOrderId = plan.id
  prepareDeliverySelection(plan.deliverySlotId ?? '')
  scheduleBasketSync()
  activeTab.value = 'shop'
  if (!familyBasketNeedsReview.value) showCheckout.value = true
}

async function stopRecurring(plan: ShopRecurringOrder) {
  clearMessages()
  busy.value = true
  try {
    await shopApi.cancelRecurringOrder(plan.id)
    notice.value = 'Recurring basket stopped. No future checkout reminders will be created.'
    await loadAccountData()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to stop the recurring basket.'
  } finally {
    busy.value = false
  }
}

async function placeOrder() {
  clearMessages()
  if (!cartCount.value || familyBasketNeedsReview.value) {
    checkoutError.value = 'Review your basket before placing the order.'
    return
  }
  deliveryClock.value = Date.now()
  if (deliveryTimeZone.value && deliverySlots.value.length && (
    !checkoutDeliverySlot.value ||
    (checkoutDeliverySlot.value.nextDeliveryDate && checkoutForm.deliveryDate < checkoutDeliverySlot.value.nextDeliveryDate)
  )) {
    checkoutError.value = 'That delivery window has closed. Check delivery windows and choose again.'
    checkoutNeedsRefresh.value = true
    return
  }
  busy.value = true
  try {
    const result = await shopApi.placeOrder({
      ...basketPayload(),
      address: checkoutForm.address,
      phone: checkoutForm.phone || undefined,
      deliverySlotId: checkoutForm.deliverySlotId || undefined,
      deliveryDate: checkoutForm.deliveryDate || undefined,
      recurrenceFrequency: checkoutForm.recurrenceFrequency || undefined,
      recurringOrderId: checkoutForm.recurringOrderId || undefined,
    })
    clearBasket()
    showCheckout.value = false
    notice.value = `Order ${result.reference} has been received.`
    await loadAccountData()
    activeTab.value = 'orders'
    if (result.payment?.authorizationUrl) {
      if (isAllowedPaystackCheckoutUrl(result.payment.authorizationUrl)) {
        window.location.assign(result.payment.authorizationUrl)
      } else {
        notice.value = `Order ${result.reference} has been received. Open Paystack from your order if you still need to pay.`
      }
    }
  } catch (err) {
    checkoutError.value = err instanceof Error ? err.message : 'Unable to place the order.'
    checkoutNeedsRefresh.value = err instanceof ShopApiError && (
      err.code === 'family_basket_changed' ||
      err.code === 'family_basket_unavailable' ||
      err.code === 'delivery_window_changed'
    )
  } finally {
    busy.value = false
  }
}

async function createLinkCode() {
  clearMessages()
  busy.value = true
  try {
    const result = await shopApi.linkCode()
    linkCode.value = result.code
    linkExpiry.value = result.expiresAt
    showLinkForm.value = true
    startLinkPoll()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to create a link code.'
  } finally {
    busy.value = false
  }
}

function startLinkPoll() {
  stopLinkPoll()
  const linkedBefore = new Set(channels.value.map((c) => c.channel.toLowerCase()))
  linkPollTimer = setInterval(async () => {
    try {
      if (linkExpiry.value && Date.now() > new Date(linkExpiry.value).getTime()) {
        stopLinkPoll()
        return
      }
      await refreshChannels()
      const newlyLinked = channels.value.find((c) => !linkedBefore.has(c.channel.toLowerCase()))
      if (newlyLinked) {
        linkCode.value = ''
        showLinkForm.value = false
        notice.value = `${newlyLinked.channel.charAt(0).toUpperCase()}${newlyLinked.channel.slice(1)} is linked to your shop account.`
        stopLinkPoll()
      }
    } catch {
      // Keep polling through transient network blips while the code is live.
    }
  }, 3000)
}

async function checkLinkStatus() {
  clearMessages()
  busy.value = true
  try {
    const before = channels.value.length
    await refreshChannels()
    if (channels.value.length > before || hasLinkedChannels.value) {
      if (hasLinkedChannels.value) {
        linkCode.value = ''
        showLinkForm.value = false
        notice.value = telegramLinked.value && whatsappLinked.value
          ? 'Telegram and WhatsApp are linked to your shop account.'
          : telegramLinked.value
            ? 'Telegram is linked to your shop account.'
            : whatsappLinked.value
              ? 'WhatsApp is linked to your shop account.'
              : 'Your chat channel is linked.'
        stopLinkPoll()
      } else {
        notice.value = 'Not linked yet. Send the link message in Telegram or WhatsApp, then check again.'
      }
    } else {
      notice.value = 'Not linked yet. Send the link message in Telegram or WhatsApp, then check again.'
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to check link status.'
  } finally {
    busy.value = false
  }
}

async function copyLinkCommand() {
  if (!linkCode.value) return
  await navigator.clipboard.writeText(`link ${linkCode.value}`)
  notice.value = 'Link command copied.'
}

async function copyReferralLink() {
  if (!credits.value?.referralUrl) return
  try {
    await navigator.clipboard.writeText(credits.value.referralUrl)
    notice.value = 'Referral link copied.'
  } catch {
    error.value = 'Your browser could not copy the link. Press and hold the link to copy it.'
  }
}

watch(activeTab, (tab) => {
  if (tab === 'connect' && account.value) {
    void refreshChannels().catch(() => {
      /* ignore — page still usable */
    })
  }
})

watch(deliveryTimeZone, (timeZone) => {
  if (deliveryClockTimer) clearInterval(deliveryClockTimer)
  deliveryClockTimer = timeZone ? setInterval(() => { deliveryClock.value = Date.now() }, 15_000) : null
})

onUnmounted(() => {
  stopLinkPoll()
  stopBasketSync()
  if (deliveryClockTimer) clearInterval(deliveryClockTimer)
})

async function loadShop() {
  loading.value = true
  error.value = ''
  catalogWarning.value = ''
  sessionWarning.value = ''
  const [sessionResult, catalogResult] = await Promise.allSettled([
    shopApi.session(),
    shopApi.catalog(),
  ])
  if (catalogResult.status === 'fulfilled') {
    setCatalog(catalogResult.value)
  } else {
    products.value = []
    deliverySlots.value = []
    deliveryTimeZone.value = undefined
    familyBasketAvailable.value = undefined
    catalogWarning.value = 'Live checkout is unavailable right now. Product forecasts and waitlists are still available.'
  }
  if (sessionResult.status === 'fulfilled') {
    account.value = sessionResult.value.account
    checkoutForm.phone = account.value?.phone ?? ''
    if (account.value) {
      try {
        await loadAccountData()
      } catch {
        sessionWarning.value = 'We could not refresh your orders or chat links. Your signed-in account is still available.'
      }
    }
  } else {
    sessionWarning.value = 'Account services are temporarily unavailable. You can still browse product forecasts and try again shortly.'
  }
  loading.value = false
}

onMounted(loadShop)

const fieldClass =
  'mt-2 min-h-12 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 font-normal text-white outline-hidden focus:border-farm-green'
const cardClass = 'rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl'
const tabClass = (on: boolean) =>
  on
    ? 'min-h-11 shrink-0 rounded-xl bg-farm-green px-5 text-sm font-bold text-white'
    : 'min-h-11 shrink-0 rounded-xl px-5 text-sm font-bold capitalize text-slate-400 hover:bg-slate-800'
</script>

<template>
  <div>
    <section class="mb-8 grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(240px,420px)]">
      <div>
        <h1 class="text-3xl font-black text-os-fg sm:text-5xl">Trovara Shop</h1>
        <p v-if="familyBasketProducts.length" class="mt-4 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
          See what comes in the Trovara Family Basket and add more of what your household needs.
        </p>
        <p v-else-if="!loading && products.length" class="mt-4 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
          Choose from our available products to build your own order.
        </p>
        <p v-else-if="!loading && !catalogWarning" class="mt-4 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
          See what we’re growing and join a waitlist for future harvests.
        </p>
        <div v-if="!loading && products.length && deliveryTimeZone" class="mt-4 text-sm leading-6 text-slate-400">
          <template v-if="nextScheduledDelivery">
            <p>
              <span class="font-bold text-os-fg">Next scheduled delivery</span>
              <span class="block sm:ml-2 sm:inline">
                {{ formatDeliveryDate(nextScheduledDelivery.nextDeliveryDate) }} · {{ formatDeliveryHours(nextScheduledDelivery) }} WAT
              </span>
            </p>
            <details v-if="scheduledDeliverySlots.length > 1" class="mt-1">
              <summary class="cursor-pointer font-semibold text-farm-green">More delivery windows</summary>
              <ul class="mt-2 space-y-1">
                <li v-for="slot in scheduledDeliverySlots.slice(1)" :key="slot.id">
                  {{ formatDeliveryDate(slot.nextDeliveryDate) }} · {{ formatDeliveryHours(slot) }} WAT
                </li>
              </ul>
            </details>
          </template>
          <template v-else>
            <p>No delivery dates are available right now.</p>
            <button v-if="deliverySlots.length" type="button" class="min-h-11 font-bold text-farm-green underline" :disabled="refreshingCatalog" @click="refreshCatalog">
              {{ refreshingCatalog ? 'Checking…' : 'Check delivery windows' }}
            </button>
          </template>
        </div>
        <div class="mt-6 flex flex-wrap gap-3">
          <button
            v-if="!loading && products.length"
            type="button"
            class="rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white hover:bg-farm-green-dark"
            @click="viewProducts"
          >
            {{ familyBasketProducts.length ? 'View the Family Basket' : 'Browse available products' }}
          </button>
          <a v-else-if="!loading" :href="FARM_PRODUCTS_URL" class="rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white hover:bg-farm-green-dark">
            View products &amp; waitlists
          </a>
          <button
            v-if="!loading && !account"
            type="button"
            class="rounded-xl border border-slate-700 px-5 py-3 text-sm font-semibold text-os-fg hover:bg-slate-800"
            @click="openSignIn"
          >
            Sign in
          </button>
          <button
            v-else-if="latestOrder && products.length"
            type="button"
            class="rounded-xl border border-slate-700 px-5 py-3 text-sm font-semibold text-os-fg hover:bg-slate-800"
            @click="reorder(latestOrder)"
          >
            Buy again
          </button>
        </div>
      </div>
      <ShopHeroArt class="mx-auto w-full max-w-md" />
    </section>

    <div
      v-if="catalogWarning || sessionWarning"
      class="mb-6 rounded-2xl border border-farm-gold/35 bg-farm-gold/10 px-5 py-4 text-sm text-os-fg"
      role="status"
    >
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p class="font-black">Some live shop services are taking a break.</p>
          <p class="mt-1 leading-6 text-slate-400">{{ [catalogWarning, sessionWarning].filter(Boolean).join(' ') }}</p>
        </div>
        <button type="button" class="min-h-11 shrink-0 rounded-xl border border-slate-600 px-4 py-2 font-bold" :disabled="loading" @click="loadShop">
          {{ loading ? 'Checking…' : 'Check again' }}
        </button>
      </div>
    </div>

    <div
      v-if="error || notice"
      class="mb-6 flex flex-col gap-3 rounded-2xl border px-5 py-4 text-sm font-semibold sm:flex-row sm:items-center sm:justify-between"
      :class="error ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-farm-green/30 bg-farm-green/10 text-farm-green'"
      role="status"
    >
      <span>{{ error || notice }}</span>
      <button
        v-if="error"
        type="button"
        class="min-h-11 shrink-0 rounded-xl border border-current px-4 py-2 font-bold"
        :disabled="loading"
        @click="loadShop"
      >
        {{ loading ? 'Checking…' : 'Try again' }}
      </button>
    </div>

    <div class="mb-8 flex gap-2 overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/70 p-2" aria-label="Account sections">
      <button v-for="tab in (['shop', 'credits', 'orders', 'connect'] as Tab[])" :key="tab" type="button" :class="tabClass(activeTab === tab)" @click="activeTab = tab">
        {{
          tab === 'credits'
            ? credits
              ? `Trovara Credits · ${credits.balance.toLocaleString('en-NG')}`
              : 'Trovara Credits'
            : tab === 'orders'
            ? `My orders${orders.length ? ` (${orders.length})` : ''}`
            : tab === 'connect'
              ? hasLinkedChannels
                ? 'Connect chat · Linked'
                : 'Connect chat'
              : `Shop${cartCount ? ` (${cartCount})` : ''}`
        }}
      </button>
    </div>

    <div v-if="loading" class="grid min-h-64 place-items-center text-slate-500" role="status">Loading the shop…</div>

    <div v-else-if="activeTab === 'shop'" class="grid gap-8" :class="products.length ? 'lg:grid-cols-[minmax(0,1fr)_23rem]' : 'grid-cols-1'">
      <section id="shop-products">
        <div class="mb-6">
          <h2 id="shop-products-heading" class="text-2xl font-black text-os-fg" tabindex="-1">{{ products.length ? 'Shop products' : 'Harvest catalogue' }}</h2>
        </div>
        <article
          v-if="familyBasketProducts.length"
          class="mb-6 rounded-3xl border border-farm-green/35 bg-farm-green/10 p-5 sm:p-6"
        >
          <div class="flex flex-wrap items-start justify-between gap-5">
            <div>
              <h3 id="family-basket" class="text-xl font-black text-os-fg" tabindex="-1">Trovara Family Basket</h3>
              <p class="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                The standard items stay in the basket. You can increase their quantities and add anything else below.
              </p>
              <p class="mt-3 text-sm text-slate-300">
                <span v-for="(product, index) in familyBasketProducts" :key="product.id">
                  {{ product.familyBasketQuantity }} {{ product.unit }} {{ product.name }}<span v-if="index < familyBasketProducts.length - 1"> · </span>
                </span>
              </p>
            </div>
            <div class="text-left sm:text-right">
              <p class="text-2xl font-black text-farm-green">{{ formatShopPrice(familyBasketPriceKobo) }}</p>
              <button type="button" class="mt-3 rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white" @click="buildFamilyBasket">
                {{ familyBasketActive ? 'Family Basket added' : 'Build my Family Basket' }}
              </button>
            </div>
          </div>
        </article>
        <div v-if="products.length" class="grid gap-5 sm:grid-cols-2">
          <article v-for="product in products" :key="product.id" class="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
            <div class="relative h-44 bg-slate-950">
              <img v-if="productImage(product.name)" :src="productImage(product.name)!" :alt="product.name" class="h-full w-full object-cover" />
              <span class="absolute left-4 top-4 rounded-full bg-slate-950/85 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-farm-green">{{ product.sku }}</span>
              <span class="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-[#123a22]">
                {{ product.provenance === 'trovara_sourced' ? 'Trovara Sourced' : 'Trovara grown · Traceable' }}
              </span>
            </div>
            <div class="p-4 sm:p-5">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 class="text-lg font-black text-os-fg">{{ product.name }}</h3>
                  <p class="mt-1 text-xs text-slate-500">Sold per {{ product.unit }}</p>
                  <p v-if="product.description" class="mt-2 text-xs leading-5 text-slate-400">{{ product.description }}</p>
                </div>
                <p class="shrink-0 font-black text-farm-green">{{ formatShopPrice(product.priceKobo, product.currency) }}</p>
              </div>
              <div class="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div class="inline-flex items-center rounded-xl border border-slate-700">
                  <button
                    type="button"
                    class="h-11 w-11 text-xl disabled:opacity-40"
                    :aria-label="`Remove one ${product.name}`"
                    :disabled="(cart[product.id] ?? 0) <= minimumQuantity(product.id)"
                    @click="setQuantity(product.id, (cart[product.id] ?? 0) - 1)"
                  >−</button>
                  <span class="min-w-9 text-center font-black">{{ cart[product.id] ?? 0 }}</span>
                  <button type="button" class="h-11 w-11 text-xl" :aria-label="`Add one ${product.name}`" @click="setQuantity(product.id, (cart[product.id] ?? 0) + 1)">+</button>
                </div>
                <button type="button" class="rounded-xl bg-farm-green px-4 py-3 text-sm font-bold text-white" @click="setQuantity(product.id, Math.max(1, cart[product.id] ?? 0))">Add to basket</button>
              </div>
              <p v-if="familyBasketActive && product.familyBasketQuantity > 0" class="mt-3 text-xs font-semibold text-farm-green">
                {{ product.familyBasketQuantity }} {{ product.unit }} included in your Family Basket and cannot be removed.
              </p>
            </div>
          </article>
        </div>
        <div v-else :class="cardClass" class="text-center">
          <p class="text-lg font-black text-os-fg">{{ catalogWarning ? 'The live catalogue is temporarily unavailable' : 'No products are on sale right now' }}</p>
          <p class="mt-3 text-sm leading-6 text-slate-400">
            View our product range and join a waitlist for updates on future harvests.
          </p>
          <a :href="FARM_PRODUCTS_URL" class="mt-6 inline-flex rounded-xl bg-farm-green px-6 py-3 text-sm font-bold text-white">View products & waitlists</a>
        </div>
      </section>

      <aside v-if="products.length" :class="cardClass" class="h-fit lg:sticky lg:top-6">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-black text-os-fg">Your basket</h2>
          <span class="rounded-full bg-slate-800 px-3 py-1 text-xs font-black text-farm-green">{{ cartCount }} items</span>
        </div>
        <div v-if="cartLines.length" class="mt-5 divide-y divide-slate-800">
          <div v-for="line in cartLines" :key="line.product.id" class="flex justify-between gap-4 py-4 text-sm">
            <div>
              <p class="font-bold text-os-fg">{{ line.product.name }}</p>
              <p class="text-slate-500">{{ line.quantity }} × {{ line.product.unit }}</p>
              <p class="mt-1 text-[11px] font-bold uppercase tracking-wide text-farm-green">
                {{ line.product.provenance === 'trovara_sourced' ? 'Trovara Sourced' : 'Traceable' }}
              </p>
              <p v-if="familyBasketActive && line.product.familyBasketQuantity > 0" class="mt-1 text-[11px] text-slate-500">
                Standard Family Basket item
              </p>
            </div>
            <p class="font-bold">{{ formatShopPrice(line.product.priceKobo * line.quantity, line.product.currency) }}</p>
          </div>
        </div>
        <p v-else class="mt-5 rounded-2xl bg-slate-950 p-5 text-sm leading-6 text-slate-500">
          Add a product to start your basket.
        </p>
        <div class="mt-5 flex justify-between border-t border-slate-800 pt-5">
          <span class="font-bold">Estimated total</span>
          <strong class="text-xl text-farm-green">{{ formatShopPrice(cartTotalKobo) }}</strong>
        </div>
        <p v-if="account && cartLines.length" class="mt-3 text-xs leading-5 text-slate-500">
          Saved to your account so your linked WhatsApp or Telegram bot can see it.
        </p>
        <div v-if="familyBasketNeedsReview" id="family-basket-review" tabindex="-1" class="mt-5 rounded-xl border border-farm-gold/35 bg-farm-gold/10 p-4 text-sm leading-6 text-os-fg">
          <template v-if="familyBasketProducts.length">
            <p>The standard Family Basket contents have changed. Check the new quantities before checkout.</p>
            <button type="button" class="mt-2 min-h-11 font-bold text-farm-green underline" @click="buildFamilyBasket">Update Family Basket</button>
          </template>
          <template v-else>
            <p>The Family Basket is temporarily unavailable. You can keep the individual products still available in your basket.</p>
            <button type="button" class="mt-2 min-h-11 font-bold text-farm-green underline" @click="keepIndividualProducts">Keep individual products</button>
          </template>
        </div>
        <button type="button" class="mt-5 w-full rounded-xl bg-farm-green py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50" :disabled="!cartCount || familyBasketNeedsReview" @click="beginCheckout">Continue to checkout</button>
        <div class="mt-5 border-t border-slate-800 pt-5">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Or continue with a chat assistant</p>
          <div class="mt-3 grid gap-2" :class="TELEGRAM_ORDER_URL ? 'grid-cols-2' : 'grid-cols-1'">
            <a :href="buildWhatsAppLink(products.length ? 'Hi Trovara Farm, I would like help with products currently in the farm shop.' : 'Hi Trovara Farm, I would like waitlist updates and to prepare a shop account before harvest checkout opens.')" target="_blank" rel="noopener" class="rounded-xl bg-[#25D366] px-3 py-3 text-center text-xs font-bold text-white">WhatsApp</a>
            <a v-if="TELEGRAM_ORDER_URL" :href="TELEGRAM_ORDER_URL" target="_blank" rel="noopener" class="rounded-xl bg-[#229ED9] px-3 py-3 text-center text-xs font-bold text-white">Telegram</a>
          </div>
        </div>
      </aside>
    </div>

    <section v-else-if="activeTab === 'credits'" class="mx-auto max-w-4xl">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-black uppercase tracking-[0.2em] text-farm-green">Trovara Credits</p>
          <h2 class="mt-2 text-2xl font-black text-os-fg">Your rewards</h2>
        </div>
        <p class="text-xs text-slate-500">For eligible Trovara Farm products only · Promotional credits, not cash</p>
      </div>

      <div v-if="!account" :class="cardClass" class="mt-6 text-center">
        <p class="text-lg font-black text-os-fg">Sign in to view your Trovara Credits</p>
        <p class="mt-2 text-sm leading-6 text-slate-400">Your balance and personal referral link belong to your shop account.</p>
        <button type="button" class="mt-5 rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white" @click="setAuthMode('login'); scrollToAccount()">Sign in</button>
      </div>

      <template v-else-if="credits">
        <div class="mt-6 grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <article class="credit-balance-card overflow-hidden rounded-3xl border border-[#889058]/40 bg-[#18311f] p-6 shadow-xl sm:p-8">
            <div class="flex items-start justify-between gap-5">
              <div>
                <p class="text-xs font-black uppercase tracking-[0.22em] text-[#c5ce82]">Available balance</p>
                <p class="credit-balance-on-dark mt-4 text-5xl font-black">{{ credits.balance.toLocaleString('en-NG') }}</p>
                <p class="credit-balance-on-dark mt-2 text-sm font-bold">Trovara Credits available now</p>
              </div>
              <img src="/brand/trovara-credits-symbol.svg" alt="" class="h-20 w-20 shrink-0" />
            </div>
            <div class="mt-6 rounded-2xl border border-white/15 bg-black/15 p-4">
              <p class="credit-balance-on-dark text-sm font-black">
                {{ credits.welcomeCreditAwarded ? `${credits.welcomeCredits.toLocaleString('en-NG')} welcome credits awarded` : 'Welcome credits not awarded' }}
              </p>
              <p class="credit-balance-muted mt-1 text-xs leading-5">
                {{ credits.welcomeCreditAwarded
                  ? `The ${credits.welcomeCredits.toLocaleString('en-NG')} welcome-credit award was added to this account.`
                  : `This account has not received the ${credits.welcomeCredits.toLocaleString('en-NG')} welcome-credit award.` }}
              </p>
            </div>
          </article>

          <article :class="cardClass">
            <p class="text-xs font-black uppercase tracking-[0.18em] text-farm-green">Invite someone</p>
            <h3 class="mt-2 text-xl font-black text-os-fg">Earn {{ credits.referralCredits.toLocaleString('en-NG') }} more Trovara Credits</h3>
            <p class="mt-3 text-sm leading-6 text-slate-400">
              Share your link. Your reward stays pending until your referred friend makes their first eligible Trovara Farm purchase and its {{ credits.referralRefundWindowDays }}-day refund period ends without a refund.
            </p>
            <div v-if="credits.referralPendingCount > 0" class="mt-4 rounded-2xl border border-farm-gold/35 bg-farm-gold/10 p-4">
              <p class="text-sm font-black text-os-fg">
                {{ (credits.referralPendingCount * credits.referralCredits).toLocaleString('en-NG') }} Trovara Credits pending
              </p>
              <p class="mt-1 text-xs leading-5 text-slate-400">
                From {{ credits.referralPendingCount }} {{ credits.referralPendingCount === 1 ? 'referred friend' : 'referred friends' }}. This is a promotional-credit amount, not cash.
              </p>
            </div>
            <div class="mt-5 rounded-2xl bg-slate-950 p-4">
              <p class="break-all text-sm font-semibold text-farm-green">{{ credits.referralUrl }}</p>
            </div>
            <div class="mt-4 flex flex-wrap gap-3">
              <button type="button" class="min-h-11 rounded-xl bg-farm-green px-5 text-sm font-bold text-white" @click="copyReferralLink">Copy referral link</button>
              <a :href="`https://wa.me/?text=${encodeURIComponent(`Complete Trovara Farm's food survey with my link: ${credits.referralUrl}`)}`" target="_blank" rel="noopener" class="inline-flex min-h-11 items-center rounded-xl border border-slate-700 px-5 text-sm font-bold text-os-fg">Share on WhatsApp</a>
            </div>
          </article>
        </div>

        <article :class="cardClass" class="mt-5">
          <h3 class="text-xl font-black text-os-fg">How referrals work</h3>
          <div class="mt-4 grid gap-3 md:grid-cols-3">
            <div class="rounded-2xl bg-slate-950 p-4 text-sm leading-6 text-slate-400">
              <span class="font-black text-farm-green">1. Refer</span>
              <p class="mt-1">Your friend completes the Trovara Farm survey using your personal link and activates their account.</p>
            </div>
            <div class="rounded-2xl bg-slate-950 p-4 text-sm leading-6 text-slate-400">
              <span class="font-black text-farm-green">2. First purchase</span>
              <p class="mt-1">They buy an eligible product sold by Trovara Farm. Your {{ credits.referralCredits.toLocaleString('en-NG') }}-credit reward remains pending.</p>
            </div>
            <div class="rounded-2xl bg-slate-950 p-4 text-sm leading-6 text-slate-400">
              <span class="font-black text-farm-green">3. Reward activates</span>
              <p class="mt-1">After the {{ credits.referralRefundWindowDays }}-day refund period passes without a refund, the credits move into your available balance.</p>
            </div>
          </div>
          <p class="mt-4 text-xs leading-5 text-slate-500">
            Trovara Credits can only be used to buy eligible products sold by Trovara Farm. They cannot be withdrawn, transferred, or exchanged for cash.
          </p>
        </article>

        <div class="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div :class="cardClass">
            <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Referred surveys</p>
            <p class="mt-2 text-3xl font-black text-os-fg">{{ credits.referralCount }}</p>
          </div>
          <div :class="cardClass">
            <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Rewards pending</p>
            <p class="mt-2 text-3xl font-black text-farm-gold">{{ (credits.referralPendingCount * credits.referralCredits).toLocaleString('en-NG') }}</p>
            <p class="mt-1 text-xs text-slate-500">Trovara Credits · {{ credits.referralPendingCount }} {{ credits.referralPendingCount === 1 ? 'referral' : 'referrals' }}</p>
          </div>
          <div :class="cardClass">
            <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Rewards activated</p>
            <p class="mt-2 text-3xl font-black text-farm-green">{{ (credits.referralActivatedCount * credits.referralCredits).toLocaleString('en-NG') }}</p>
            <p class="mt-1 text-xs text-slate-500">Trovara Credits · {{ credits.referralActivatedCount }} {{ credits.referralActivatedCount === 1 ? 'referral' : 'referrals' }}</p>
          </div>
          <div :class="cardClass">
            <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Welcome award</p>
            <p class="mt-2 text-2xl font-black" :class="credits.welcomeCreditAwarded ? 'text-farm-green' : 'text-slate-500'">
              {{ credits.welcomeCreditAwarded ? 'Awarded' : 'Not awarded' }}
            </p>
            <p class="mt-1 text-xs text-slate-500">{{ credits.welcomeCredits.toLocaleString('en-NG') }} Trovara Credits</p>
          </div>
        </div>

        <div :class="cardClass" class="mt-4">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Your referral code</p>
          <p class="mt-2 break-all text-xl font-black text-farm-gold">{{ credits.referralCode }}</p>
        </div>

        <article :class="cardClass" class="mt-5">
          <h3 class="text-xl font-black text-os-fg">Trovara Credits activity</h3>
          <div v-if="credits.transactions.length" class="mt-4 divide-y divide-slate-800">
            <div v-for="entry in credits.transactions" :key="entry.id" class="flex items-center justify-between gap-4 py-4">
              <div>
                <p class="font-bold text-os-fg">{{ entry.description }}</p>
                <p class="mt-1 text-xs text-slate-500">{{ new Date(entry.createdAt).toLocaleDateString('en-NG') }}</p>
              </div>
              <p class="shrink-0 text-lg font-black" :class="entry.amount > 0 ? 'text-farm-green' : 'text-red-300'">
                {{ entry.amount > 0 ? '+' : '' }}{{ entry.amount.toLocaleString('en-NG') }}
              </p>
            </div>
          </div>
          <p v-else class="mt-4 text-sm text-slate-500">No Trovara Credits activity yet.</p>
        </article>
      </template>
    </section>

    <section v-else-if="activeTab === 'orders'" class="mx-auto max-w-4xl">
      <h2 class="text-2xl font-black text-os-fg">Your orders</h2>
      <div v-if="!account" :class="cardClass" class="mt-6 text-slate-400">Sign in below to see orders placed on the website, WhatsApp, or Telegram.</div>
      <div v-else>
        <article v-if="recurringOrders.length" :class="cardClass" class="mt-6">
          <h3 class="text-xl font-black text-os-fg">Upcoming basket checkouts</h3>
          <p class="mt-2 text-sm leading-6 text-slate-400">
            Recurring baskets are reminders, not automatic orders. Review each basket and approve payment at checkout.
          </p>
          <div class="mt-4 space-y-3">
            <div
              v-for="plan in recurringOrders"
              :key="plan.id"
              class="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p class="font-black capitalize text-os-fg">{{ plan.frequency }} {{ plan.familyBasketActive ? 'Family Basket' : 'basket' }}</p>
                <p class="mt-1 text-xs leading-5 text-slate-500">
                  Review due {{ new Date(plan.nextCheckoutAt).toLocaleDateString('en-NG') }}
                  <template v-if="plan.deliveryLabel"> · {{ plan.deliveryLabel }}</template>
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" class="rounded-xl bg-farm-green px-4 py-3 text-sm font-bold text-white" @click="reviewRecurring(plan)">Review & checkout</button>
                <button type="button" class="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-300" :disabled="busy" @click="stopRecurring(plan)">Stop recurring</button>
              </div>
            </div>
          </div>
        </article>
      <div v-if="orders.length" class="mt-6 space-y-4">
        <article v-for="order in orders" :key="order.id" :class="cardClass">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p class="text-xs font-black uppercase tracking-wider text-farm-green">{{ order.reference }}</p>
              <h3 class="mt-1 text-xl font-black capitalize text-os-fg">{{ order.status.replace('_', ' ') }}</h3>
              <p class="mt-1 text-xs text-slate-500">Ordered {{ new Date(order.createdAt).toLocaleDateString('en-NG') }} via {{ order.source }}</p>
              <p v-if="order.deliveryDate" class="mt-1 text-xs font-semibold text-farm-green">
                Delivery {{ new Date(`${order.deliveryDate}T12:00:00`).toLocaleDateString('en-NG') }}<template v-if="order.deliveryLabel"> · {{ order.deliveryLabel }}</template>
              </p>
            </div>
            <span class="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold capitalize">{{ order.paymentStatus.replace('_', ' ') }}</span>
          </div>
          <ul class="mt-5 space-y-2 border-t border-slate-800 pt-4 text-sm">
            <li v-for="(item, index) in order.items" :key="item.orderItemId ?? index" class="flex justify-between gap-4">
              <span>
                {{ item.productName }}
                <small v-if="item.provenance === 'trovara_sourced'" class="ml-2 rounded-full bg-farm-gold/10 px-2 py-1 font-bold text-farm-gold">Trovara Sourced</small>
              </span>
              <span class="text-slate-500">{{ item.quantity }} {{ item.unit }}</span>
            </li>
          </ul>
          <a
            v-if="order.traceabilityUrl"
            :href="order.traceabilityUrl"
            target="_blank"
            rel="noopener"
            class="mt-5 inline-flex items-center gap-2 rounded-xl border border-farm-green px-4 py-3 text-sm font-bold text-farm-green"
          >
            Open traceability record for Trovara-grown items →
          </a>
          <p v-else-if="order.items.every((item) => item.provenance === 'trovara_sourced')" class="mt-5 text-xs text-slate-500">
            This order contains Trovara Sourced products from trusted farmers, so it does not have Trovara farm-lot traceability.
          </p>
          <p v-else class="mt-5 text-xs text-slate-500">Your traceability link will appear here when the Trovara-grown lot is verified.</p>
          <button type="button" class="mt-4 rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-os-fg" @click="reorder(order)">Order again</button>
          <OrderDeliveryConfirmation :order="order" :confirm="confirmDelivery" />
        </article>
      </div>
      <div v-else :class="cardClass" class="mt-6 text-center text-slate-500">No orders yet. Your first order will appear here.</div>
      </div>
    </section>

    <section v-else class="mx-auto max-w-3xl">
      <h2 class="text-2xl font-black text-os-fg">
        {{ telegramLinked && whatsappLinked
          ? 'Telegram and WhatsApp linked'
          : telegramLinked
            ? 'Telegram linked'
            : whatsappLinked
              ? 'WhatsApp linked'
              : 'Connect Telegram or WhatsApp' }}
      </h2>
      <p class="mt-3 leading-7 text-slate-400">
        Website orders only appear in chat after you link. Create a code, open the Trovara customer bot on Telegram or WhatsApp, and send
        <code class="rounded-sm bg-slate-800 px-1.5 py-0.5 text-sm font-semibold text-os-fg">link YOURCODE</code>.
      </p>
      <div v-if="account" :class="cardClass" class="mt-6">
        <div v-if="hasLinkedChannels" class="rounded-2xl border border-farm-green/30 bg-farm-green/10 p-5" role="status">
          <p class="text-lg font-black text-os-fg">
            <template v-if="telegramLinked && whatsappLinked">Telegram and WhatsApp are linked to this shop account.</template>
            <template v-else-if="telegramLinked">Telegram is linked to this shop account.</template>
            <template v-else-if="whatsappLinked">WhatsApp is linked to this shop account.</template>
            <template v-else>A chat channel is linked to this shop account.</template>
          </p>
        </div>
        <div v-if="!hasLinkedChannels || showLinkForm || linkCode" class="mt-6">
          <button v-if="!linkCode" type="button" class="rounded-xl bg-farm-green px-5 py-3 text-sm font-bold text-white" :disabled="busy" @click="createLinkCode">
            {{ busy ? 'Creating…' : 'Create a secure link code' }}
          </button>
          <div v-else class="rounded-2xl bg-slate-950 p-6">
            <p class="text-xs font-bold uppercase tracking-wider text-slate-500">Send this exact message to the Trovara customer bot</p>
            <div class="mt-3 flex flex-wrap items-center justify-between gap-4">
              <code class="text-xl font-black text-farm-gold">link {{ linkCode }}</code>
              <button type="button" class="rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold" @click="copyLinkCommand">Copy</button>
            </div>
            <p class="mt-3 text-xs text-slate-500">Expires {{ new Date(linkExpiry).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }} and works once.</p>
            <div class="mt-5 flex flex-wrap gap-3">
              <a v-if="TELEGRAM_ORDER_URL" :href="TELEGRAM_ORDER_URL" target="_blank" rel="noopener" class="rounded-xl bg-[#229ED9] px-4 py-3 text-sm font-bold text-white">Open Telegram</a>
              <a :href="buildWhatsAppLink(`link ${linkCode}`)" target="_blank" rel="noopener" class="rounded-xl bg-[#25D366] px-4 py-3 text-sm font-bold text-white">Open WhatsApp</a>
              <button type="button" class="rounded-xl bg-slate-800 px-4 py-3 text-sm font-bold" :disabled="busy" @click="checkLinkStatus">
                {{ busy ? 'Checking…' : "I've sent it. Check status" }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div v-else :class="cardClass" class="mt-6 text-slate-400">Create an account or sign in below before linking a chat.</div>
    </section>

    <section id="shop-account" :class="cardClass" class="mx-auto mt-12 max-w-3xl">
      <div
        v-if="authError || authNotice"
        class="mb-6 rounded-2xl border px-5 py-4 text-sm font-semibold"
        :class="authError ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-farm-green/30 bg-farm-green/10 text-farm-green'"
        role="alert"
      >
        {{ authError || authNotice }}
      </div>
      <template v-if="account">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p class="text-xs font-black uppercase tracking-wider text-farm-green">Signed in</p>
            <h2 class="mt-1 text-2xl font-black text-os-fg">{{ account.name }}</h2>
            <p class="mt-1 text-sm text-slate-400">{{ account.email }}</p>
          </div>
          <button type="button" class="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold" :disabled="busy" @click="logout">Sign out</button>
        </div>
      </template>
      <template v-else-if="authMode === 'forgot'">
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-black uppercase tracking-wider text-farm-green">Reset password</p>
            <h2 class="mt-1 text-2xl font-black text-os-fg">Forgot your password?</h2>
          </div>
          <button type="button" class="text-sm font-bold text-farm-green" @click="setAuthMode('login')">Back to sign in</button>
        </div>
        <form class="mt-6 grid gap-4" @submit.prevent="submitForgotPassword">
          <label class="text-sm font-bold text-os-fg">Email<input v-model="authForm.email" required type="email" autocomplete="email" :class="fieldClass" /></label>
          <button type="submit" class="rounded-xl bg-farm-green py-3 text-sm font-bold text-white" :disabled="busy">{{ busy ? 'Sending…' : 'Send reset link' }}</button>
        </form>
      </template>
      <template v-else>
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-black uppercase tracking-wider text-farm-green">Customer account</p>
            <h2 id="shop-account-heading" class="mt-1 text-2xl font-black text-os-fg" tabindex="-1">{{ authMode === 'login' ? 'Sign in to Trovara Shop' : 'Create your account' }}</h2>
          </div>
          <button type="button" class="text-sm font-bold text-farm-green" @click="setAuthMode(authMode === 'login' ? 'register' : 'login')">
            {{ authMode === 'login' ? 'Create account' : 'I have an account' }}
          </button>
        </div>
        <div v-if="needsVerification" class="mt-5 rounded-2xl border border-farm-green/30 bg-farm-green/10 p-5">
          <p class="text-sm font-bold text-farm-green">Email verification required</p>
          <p class="mt-2 text-sm leading-6 text-slate-400">Check your inbox for a verification link. If you didn't receive it, enter your email and we'll send it again.</p>
          <button type="button" class="mt-4 rounded-xl bg-farm-green px-4 py-2 text-sm font-bold text-white" :disabled="busy || !authForm.email" @click="resendVerification">
            {{ busy ? 'Sending…' : 'Resend verification' }}
          </button>
        </div>
        <form class="mt-6 grid gap-4 sm:grid-cols-2" @submit.prevent="submitAuth">
          <label v-if="authMode === 'register'" class="text-sm font-bold text-os-fg">Name<input v-model="authForm.name" required minlength="2" autocomplete="name" :class="fieldClass" /></label>
          <label class="text-sm font-bold text-os-fg">Email<input v-model="authForm.email" required type="email" autocomplete="email" :class="fieldClass" /></label>
          <label v-if="authMode === 'register'" class="text-sm font-bold text-os-fg">Phone <span class="font-normal text-slate-500">(optional)</span><input v-model="authForm.phone" type="tel" autocomplete="tel" :class="fieldClass" /></label>
          <label class="text-sm font-bold text-os-fg">Password<input v-model="authForm.password" required type="password" minlength="8" :autocomplete="authMode === 'register' ? 'new-password' : 'current-password'" :class="fieldClass" /></label>
          <button type="submit" class="rounded-xl bg-farm-green py-3 text-sm font-bold text-white sm:col-span-2" :disabled="busy">
            {{ busy ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account' }}
          </button>
        </form>
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" class="font-bold text-farm-green hover:underline" @click="setAuthMode('forgot')">Forgot password?</button>
          <p class="text-slate-500">
            <button type="button" class="font-bold text-farm-green hover:underline" @click="setAuthMode(authMode === 'login' ? 'register' : 'login')">
              {{ authMode === 'login' ? 'Create an account' : 'Sign in' }}
            </button>
          </p>
        </div>
      </template>
    </section>

    <div v-if="showCheckout" class="fixed inset-0 z-80 grid place-items-center overflow-y-auto bg-black/70 p-4" @click.self="showCheckout = false">
      <form class="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:p-8" @submit.prevent="placeOrder">
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-black uppercase tracking-wider text-farm-green">Delivery details</p>
            <h2 class="mt-1 text-2xl font-black text-os-fg">Complete your order</h2>
          </div>
          <button type="button" class="grid h-11 w-11 place-items-center rounded-xl border border-slate-700" aria-label="Close checkout" @click="showCheckout = false">×</button>
        </div>
        <label class="mt-6 block text-sm font-bold text-os-fg">Delivery address<textarea v-model="checkoutForm.address" required minlength="5" rows="4" :class="fieldClass" class="py-3" /></label>
        <label class="mt-4 block text-sm font-bold text-os-fg">Delivery phone<input v-model="checkoutForm.phone" type="tel" :class="fieldClass" /></label>
        <div v-if="checkoutDeliverySlots.length" class="mt-4 grid gap-4 sm:grid-cols-2">
          <label class="block text-sm font-bold text-os-fg">
            Delivery window
            <select
              v-model="checkoutForm.deliverySlotId"
              required
              :class="fieldClass"
              @change="selectDeliverySlot(checkoutForm.deliverySlotId)"
            >
              <option value="" disabled>Select a delivery window</option>
              <option v-for="slot in checkoutDeliverySlots" :key="slot.id" :value="slot.id">
                {{ slot.label }} · {{ formatDeliveryHours(slot) }}<template v-if="deliveryTimeZone"> WAT</template>
              </option>
            </select>
          </label>
          <label class="block text-sm font-bold text-os-fg">
            Delivery date
            <input v-model="checkoutForm.deliveryDate" required type="date" :min="checkoutDeliverySlot?.nextDeliveryDate ?? undefined" :class="fieldClass" />
          </label>
        </div>
        <p v-if="checkoutWindowMissing && !checkoutError" class="mt-4 text-sm leading-6 text-slate-400">
          Check the current delivery windows and choose a date before placing your order.
        </p>
        <label class="mt-4 block text-sm font-bold text-os-fg">
          Repeat this basket <span class="font-normal text-slate-500">(optional)</span>
          <select v-model="checkoutForm.recurrenceFrequency" :class="fieldClass">
            <option value="">One-time order</option>
            <option value="weekly">Every week</option>
            <option value="fortnightly">Every 2 weeks</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
        <p v-if="checkoutForm.recurrenceFrequency" class="mt-3 rounded-xl border border-farm-gold/30 bg-farm-gold/10 p-4 text-xs leading-5 text-slate-300">
          We will prepare the same basket as a future checkout reminder. Nothing is charged or ordered automatically: you must review and approve every repeat order.
        </p>
        <div class="mt-6 flex items-center justify-between border-t border-slate-800 pt-5">
          <span class="font-bold">Estimated total</span>
          <strong class="text-xl text-farm-green">{{ formatShopPrice(cartTotalKobo) }}</strong>
        </div>
        <p v-if="checkoutError" role="alert" class="mt-4 rounded-xl border border-red-400/35 bg-red-400/10 p-4 text-sm leading-6 text-red-200">{{ checkoutError }}</p>
        <button v-if="checkoutNeedsRefresh || checkoutWindowMissing" type="button" class="mt-2 min-h-11 font-bold text-farm-green underline" :disabled="refreshingCatalog" @click="refreshCatalog">
          {{ refreshingCatalog ? 'Checking…' : 'Check availability' }}
        </button>
        <button type="submit" class="mt-5 w-full rounded-xl bg-farm-green py-3 text-sm font-bold text-white disabled:opacity-50" :disabled="busy || refreshingCatalog || checkoutWindowMissing || familyBasketNeedsReview">{{ busy ? 'Opening secure checkout…' : 'Review payment & place order' }}</button>
      </form>
    </div>
  </div>
</template>
