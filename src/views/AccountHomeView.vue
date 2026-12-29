<script setup lang="ts">
import BankTransfer from '@/components/BankTransfer.vue'
import { computed, inject, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import {
  shopApi,
  ShopApiError,
  formatShopPrice,
  isAllowedPaystackCheckoutUrl,
  type ShopAccount,
  type ShopCatalog,
  type ShopCheckoutOrder,
  type ShopCheckoutOrderInput,
  type ShopCheckoutQuote,
  type ShopOrder,
  type ShopProduct,
  type ShopCredits,
  type ShopDeliverySlot,
  type ShopDeliveryArea,
  type ShopDraftBasket,
  type ShopRecurringOrder,
} from '@/lib/shop'
import {
  checkoutAttemptSlot, clearCheckoutAttempt, getOrCreateCheckoutAttempt,
  readCheckoutAttempt, readCheckoutOrder, rememberCheckoutOrder,
} from '@/lib/checkout-attempt'
import { bookableDeliverySlots, formatDeliveryDate, formatDeliveryHours, formatOrderCutoff } from '@/lib/shop-delivery'
import { readGuestBasket, removeGuestBasket, sameBasket, saveGuestBasket, type BasketDraft } from '@/lib/guest-basket'
import { SHOP_STAGING } from '@/lib/shop-environment'
import { buildWhatsAppLink, buildWhatsAppShareLink } from '@/lib/whatsapp'
import { TELEGRAM_ORDER_URL } from '@/lib/telegram'
import RecurringBasketCard from '@/components/RecurringBasketCard.vue'
import CheckoutHarvest from '@/components/CheckoutHarvest.vue'
import CropSuggestionForm from '@/components/CropSuggestionForm.vue'
import OrderDeliveryConfirmation from '@/components/OrderDeliveryConfirmation.vue'
import HarvestWaitlists from '@/components/HarvestWaitlists.vue'
import ShopHeroArt from '@/components/ShopHeroArt.vue'
import { productImage } from '@/lib/farm'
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
const deliveryAreas = ref<ShopDeliveryArea[]>([])
const creditRate = ref<ShopCatalog['creditRate']>()
const previewAreaId = ref('')
const checkoutPilot = ref<ShopCatalog['checkoutPilot']>()
const checkoutQuote = ref<ShopCheckoutQuote | null>(null)
const reviewedOrder = ref<ShopCheckoutOrderInput | null>(null)
const pendingCheckoutKey = ref('')
const pendingOrderId = ref('')
const checkoutAttemptStorageSlot = ref('')
const checkoutCanRetry = ref(false)
const checkoutRecoveryMessage = ref('')
const pendingPaymentLink = ref('')
const paymentMethods = ref<ShopCatalog['paymentMethods']>()
const useTransfer = ref(false)
const pendingTransfer = ref<ShopCheckoutOrder['transfer']>()
const pendingOrderReference = ref('')
const checkoutDialog = ref<HTMLFormElement | null>(null)
const harvestCrops = ref<string[] | null>(null)
const paymentHandoff = new AbortController()
let checkoutTrigger: HTMLElement | null = null
const refreshingCatalog = ref(false)
const activeTab = ref<Tab>('shop')
const authMode = ref<AuthMode>('register')
const account = ref<ShopAccount | null>(null)
watch(account, (value) => {
  applyShopIndexing(window.location.pathname, Boolean(window.location.search), Boolean(value))
}, { immediate: true, flush: 'post' })
const products = ref<ShopProduct[]>([])
const availabilityMonths = ref<ShopCatalog['availabilityMonths']>()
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
const cartTarget = inject<string | null>('shopCartTarget', null)
const cartButton = ref<HTMLButtonElement | null>(null)
const cartDrawer = ref<HTMLDialogElement | null>(null)
const cartOpen = ref(false)
const familyBasketActive = ref(false)
let familyBasketIncluded = new Map<string, number>()
const guestBasket = ref(readGuestBasket())
const savedAccountBasket = ref<ShopDraftBasket | null>(null)
const restoringBasket = ref(false)
const basketRestoreError = ref(false)
const basketSyncError = ref(false)
const basketAvailabilityNotice = ref(false)
const guestBasketNeedsReview = computed(() =>
  Boolean(account.value && guestBasket.value && basketAvailabilityNotice.value),
)
const basketNeedsChoice = computed(() =>
  restoringBasket.value || basketRestoreError.value || Boolean(savedAccountBasket.value) || guestBasketNeedsReview.value,
)
const showCheckout = ref(false)
const needsVerification = ref(false)
const authForm = reactive({ name: '', email: '', phone: '', password: '' })
const checkoutForm = reactive({
  address: '',
  phone: '',
  deliveryAreaId: '',
  deliverySlotId: '',
  deliveryDate: '',
  recurrenceFrequency: '' as '' | 'weekly' | 'fortnightly' | 'monthly',
  recurringOrderId: '',
  recurringOrderUpdatedAt: '',
  useCredits: false,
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
const canTransfer = computed(() => paymentMethods.value?.bankTransfer && cartLines.value.length > 0 &&
  cartLines.value.every(({ product }) => product.priceKobo > 0 && product.currency === 'NGN'))
const bankOnly = computed(() => checkoutPilot.value?.enabled && !paymentMethods.value?.paystack)
const cartCount = computed(() => cartLines.value.reduce((sum, line) => sum + line.quantity, 0))
const cartCountLabel = computed(() => `${cartCount.value} ${cartCount.value === 1 ? 'item' : 'items'}`)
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
const cartStockShort = computed(() =>
  cartLines.value.some(({ product, quantity }) => quantity > quantityLimit(product)),
)
const cartNeedsReview = computed(() =>
  basketNeedsChoice.value || basketSyncError.value || basketAvailabilityNotice.value || familyBasketNeedsReview.value || cartStockShort.value,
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
const previewArea = computed(() => deliveryAreas.value.find((area) => area.id === previewAreaId.value))
const checkoutArea = computed(() => checkoutPilot.value?.areas.find((area) => area.id === checkoutForm.deliveryAreaId))

function servesArea(slot: ShopDeliverySlot, area?: ShopDeliveryArea) {
  return !area?.deliverySlotIds || area.deliverySlotIds.includes(slot.id)
}

const previewSlots = computed(() => scheduledDeliverySlots.value.filter((slot) =>
  previewArea.value ? servesArea(slot, previewArea.value)
    : !deliveryAreas.value.length || deliveryAreas.value.some((area) => servesArea(slot, area)),
))
const checkoutDeliverySlots = computed(() => {
  const slots = deliveryTimeZone.value ? scheduledDeliverySlots.value : deliverySlots.value
  return slots.filter((slot) => servesArea(slot, checkoutPilot.value?.enabled ? checkoutArea.value : previewArea.value))
})

function choosePreviewArea(id: string) {
  previewAreaId.value = id
  if (checkoutPilot.value?.enabled) {
    checkoutForm.deliveryAreaId = checkoutPilot.value.areas.some((area) => area.id === id) ? id : ''
  }
  prepareDeliverySelection()
}

function changeCheckoutArea() {
  previewAreaId.value = checkoutForm.deliveryAreaId
  prepareDeliverySelection()
}
const checkoutDeliverySlot = computed(() =>
  checkoutDeliverySlots.value.find((slot) => slot.id === checkoutForm.deliverySlotId),
)
const checkoutWindowMissing = computed(() =>
  Boolean((checkoutPilot.value?.enabled || (deliveryTimeZone.value && deliverySlots.value.length)) && !checkoutDeliverySlot.value),
)
const checkoutAreaMissing = computed(() => checkoutPilot.value?.enabled && !checkoutPilot.value.areas.length)
const deliveryFeeEstimateKobo = computed(() => {
  const estimate = checkoutArea.value?.estimatedDeliveryFeeKobo
  return typeof estimate === 'number' && Number.isSafeInteger(estimate) && estimate >= 0 ? estimate : null
})
const nextScheduledDelivery = computed(() => previewSlots.value[0])
const hasPendingCheckout = computed(() => Boolean(pendingCheckoutKey.value || pendingOrderId.value))
const checkoutNeedsRecovery = computed(() =>
  Boolean(pendingOrderId.value || (pendingCheckoutKey.value && (!checkoutCanRetry.value || !checkoutPilot.value?.enabled))),
)
const checkoutQuoteExpired = computed(() =>
  Boolean(checkoutQuote.value && Date.parse(checkoutQuote.value.expiresAt) <= deliveryClock.value),
)
const checkoutCreditRedemptionEnabled = computed(() => {
  const rate = credits.value?.redemption?.koboPerCredit
  return Boolean(checkoutPilot.value?.enabled && typeof rate === 'number' && Number.isSafeInteger(rate) && rate > 0)
})
const checkoutCreditsAvailable = computed(() =>
  checkoutCreditRedemptionEnabled.value && (credits.value?.balance ?? 0) > 0,
)
const checkoutMoney = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' })

function formatCheckoutMoney(kobo: number) {
  return checkoutMoney.format(kobo / 100)
}

let linkPollTimer: ReturnType<typeof setInterval> | null = null
let basketSyncTimer: ReturnType<typeof setTimeout> | null = null
let basketWrite: Promise<void> | null = null
let basketSyncGeneration = 0
let basketDirty = false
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

function basketPayload(): BasketDraft {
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
  const generation = basketSyncGeneration
  while (basketWrite) await basketWrite
  if (
    generation !== basketSyncGeneration || !account.value || basketNeedsChoice.value ||
    familyBasketNeedsReview.value || !products.value.length
  ) return
  const currentAccount = account.value
  const draft = guestBasket.value
  const basket = basketPayload()
  basketDirty = false
  const write = persistBasket()
  basketWrite = write
  await write
  if (basketWrite === write) basketWrite = null

  async function persistBasket() {
    try {
      await shopApi.saveBasket(basket)
      if (account.value !== currentAccount) return
      basketSyncError.value = false
      if (guestBasket.value === draft) forgetGuestBasket()
    } catch {
      if (account.value === currentAccount) {
        basketDirty = true
        basketSyncError.value = true
      }
    }
  }
}

async function flushBasketSync() {
  stopBasketSync()
  basketSyncGeneration += 1
  await basketWrite
  if (basketDirty) await syncBasket()
}

function forgetGuestBasket() {
  if (guestBasket.value) removeGuestBasket(guestBasket.value)
  guestBasket.value = null
}

function scheduleBasketSync() {
  if (!account.value || guestBasket.value) {
    const basket = basketPayload()
    if (basket.items.length) guestBasket.value = saveGuestBasket(basket)
    else forgetGuestBasket()
  }
  if (!account.value || basketNeedsChoice.value) return
  basketDirty = true
  stopBasketSync()
  basketSyncTimer = setTimeout(() => void syncBasket(), 300)
}

async function restoreAccountBasket() {
  const currentAccount = account.value
  if (!currentAccount || restoringBasket.value || catalogWarning.value) return
  restoringBasket.value = true
  basketRestoreError.value = false
  try {
    const { basket } = await shopApi.basket()
    if (account.value !== currentAccount) return
    const draft = guestBasket.value
    if (!draft) {
      hydrateBasket(basket)
    } else if (sameBasket(draft, basket)) {
      hydrateBasket(basket)
      forgetGuestBasket()
    } else if (basket.items.length) {
      savedAccountBasket.value = basket
    }
  } catch {
    if (account.value === currentAccount) basketRestoreError.value = true
  } finally {
    if (account.value === currentAccount) restoringBasket.value = false
  }
  if (account.value === currentAccount && guestBasket.value && cartCount.value && !basketNeedsChoice.value) {
    await syncBasket()
  }
}

function useSavedAccountBasket() {
  if (!savedAccountBasket.value) return
  hydrateBasket(savedAccountBasket.value)
  savedAccountBasket.value = null
  forgetGuestBasket()
}

async function useGuestBasket() {
  if (!cartCount.value && savedAccountBasket.value) return
  savedAccountBasket.value = null
  basketAvailabilityNotice.value = false
  if (!cartCount.value) {
    clearBasket(false)
    forgetGuestBasket()
    return
  }
  await syncBasket()
}

function hydrateBasket(basket: BasketDraft) {
  for (const key of Object.keys(cart)) delete cart[key]
  const activeIds = new Set(products.value.map((product) => product.id))
  for (const item of basket.items) {
    if (activeIds.has(item.productId)) cart[item.productId] = item.quantity
  }
  familyBasketActive.value = basket.familyBasketActive && basket.items.length > 0
  familyBasketIncluded = familyBasketActive.value ? includedQuantities() : new Map()
  basketAvailabilityNotice.value = basket.items.some((item) => !activeIds.has(item.productId))
}

function minimumQuantity(productId: string) {
  if (!familyBasketActive.value) return 0
  return products.value.find((product) => product.id === productId)?.familyBasketQuantity ?? 0
}

function availabilityLabel(product: ShopProduct) {
  const count = product.availableQuantity
  if (count === undefined) return ''
  if (!count) return 'Out of stock'
  const unit = count > 1 && /^(bag|crate|litre|liter|piece|unit)$/i.test(product.unit)
    ? product.unit + 's' : product.unit
  return `${count.toLocaleString('en-NG')} ${unit} available`
}

function quantityLimit(product: ShopProduct) {
  return Math.min(100, product.availableQuantity ?? 100)
}

function setQuantity(productId: string, quantity: number) {
  if (basketNeedsChoice.value) return
  const product = products.value.find((candidate) => candidate.id === productId)
  if (!product || (quantity > (cart[productId] ?? 0) && quantity > quantityLimit(product))) return
  cart[productId] = Math.max(minimumQuantity(productId), Math.min(100, quantity))
  const included = familyBasketIncluded.get(productId)
  if (included !== undefined) familyBasketIncluded.set(productId, Math.min(included, cart[productId]))
  scheduleBasketSync()
}

function setCartQuantity(productId: string, quantity: number) {
  setQuantity(productId, quantity)
  if (!cart[productId]) void nextTick(() => document.getElementById('shop-cart-title')?.focus())
}

function openCart() {
  if (!cartDrawer.value || cartDrawer.value.open || showCheckout.value) return
  cartDrawer.value.showModal()
  cartOpen.value = true
  void nextTick(() => document.getElementById('shop-cart-title')?.focus())
}

function closeCart(restoreFocus = true) {
  cartDrawer.value?.close()
  cartOpen.value = false
  if (restoreFocus) cartButton.value?.focus({ preventScroll: true })
}

function checkoutFromCart() {
  closeCart(false)
  beginCheckout(cartButton.value)
}

function buildFamilyBasket() {
  if (!familyBasketProducts.value.length || basketNeedsChoice.value) return
  familyBasketActive.value = true
  for (const product of familyBasketProducts.value) {
    const selected = cart[product.id] ?? 0
    const added = Math.max(0, product.familyBasketQuantity - selected)
    cart[product.id] = selected + added
    if (added) familyBasketIncluded.set(product.id, (familyBasketIncluded.get(product.id) ?? 0) + added)
  }
  scheduleBasketSync()
}

function includedQuantities() {
  // Saved carts store combined quantities, so the catalogue is the fallback for restored baskets.
  return new Map(products.value.flatMap((product) => {
    const included = Math.min(cart[product.id] ?? 0, product.familyBasketQuantity)
    return included > 0 ? [[product.id, included] as const] : []
  }))
}

function removeFamilyBasket() {
  if (!familyBasketActive.value || basketNeedsChoice.value) return
  for (const [productId, included] of familyBasketIncluded) {
    cart[productId] = Math.max(0, (cart[productId] ?? 0) - included)
  }
  editCheckout()
  keepIndividualProducts()
  void nextTick(() => document.getElementById('shop-cart-title')?.focus())
}

function keepIndividualProducts() {
  if (basketNeedsChoice.value) return
  familyBasketIncluded.clear()
  familyBasketActive.value = false
  checkoutForm.recurringOrderId = ''
  checkoutForm.recurringOrderUpdatedAt = ''
  checkoutForm.recurrenceFrequency = ''
  scheduleBasketSync()
}

function clearBasket(sync = true) {
  for (const key of Object.keys(cart)) delete cart[key]
  familyBasketIncluded.clear()
  familyBasketActive.value = false
  checkoutForm.recurringOrderId = ''
  checkoutForm.recurringOrderUpdatedAt = ''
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

function deliveryWindowText(slot: ShopDeliverySlot) {
  return `${formatDeliveryHours(slot)}${deliveryTimeZone.value ? ' WAT' : ''} · ${slot.label}`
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
  availabilityMonths.value = catalog.availabilityMonths
  products.value = catalog.products ?? []
  deliverySlots.value = catalog.deliverySlots ?? []
  deliveryTimeZone.value = catalog.deliveryTimeZone === 'Africa/Lagos' ? catalog.deliveryTimeZone : undefined
  familyBasketAvailable.value = catalog.familyBasketAvailable
  checkoutPilot.value = catalog.checkoutPilot
  paymentMethods.value = catalog.paymentMethods
  deliveryAreas.value = catalog.deliveryAreas ?? []
  creditRate.value = catalog.creditRate
  if (!previewArea.value) previewAreaId.value = ''
  if (!checkoutPilot.value?.areas.some((area) => area.id === checkoutForm.deliveryAreaId)) {
    checkoutForm.deliveryAreaId = ''
  }
  deliveryClock.value = Date.now()
}

async function refreshCatalog() {
  refreshingCatalog.value = true
  try {
    const catalogueWasUnavailable = Boolean(catalogWarning.value)
    setCatalog(await shopApi.catalog())
    catalogWarning.value = ''
    if (catalogueWasUnavailable) {
      if (guestBasket.value) hydrateBasket(guestBasket.value)
      await restoreAccountBasket()
    }
    clearMessages()
    editCheckout()
    prepareDeliverySelection()
    if ((familyBasketNeedsReview.value || cartStockShort.value) && showCheckout.value) {
      showCheckout.value = false
      activeTab.value = 'shop'
      openCart()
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
  document.getElementById('shop-account')?.scrollIntoView({ block: 'center' })
}

async function viewProducts() {
  activeTab.value = 'shop'
  await nextTick()
  const target = document.getElementById(familyBasketProducts.value.length ? 'family-basket' : 'shop-products-heading')
  target?.focus({ preventScroll: true })
  target?.scrollIntoView?.({ block: 'start' })
}

async function openSignIn() {
  setAuthMode('login')
  await nextTick()
  document.getElementById('shop-account-heading')?.focus()
}

async function refreshChannels() {
  const currentAccount = account.value
  if (!currentAccount) return
  const me = await shopApi.me()
  if (account.value === currentAccount) channels.value = me.channels
}

async function loadAccountData() {
  const currentAccount = account.value
  if (!currentAccount) return
  const [orderData, me, creditData, recurringData] = await Promise.all([
    shopApi.orders(),
    shopApi.me(),
    shopApi.credits(),
    shopApi.recurringOrders().catch(() => null),
  ])
  if (account.value !== currentAccount) return
  orders.value = orderData.orders
  channels.value = me.channels
  credits.value = creditData.credits
  recurringOrders.value = recurringData?.recurringOrders ?? []
  if (!recurringData) sessionWarning.value = 'We could not load your saved baskets. Refresh to try again.'
}

async function loadSignedInShop() {
  await Promise.all([
    restoreCheckoutAttempt(),
    restoreAccountBasket(),
    loadAccountData().catch(() => {
      sessionWarning.value = 'We could not refresh your orders or chat links. Your signed-in account is still available.'
    }),
  ])
  if (new URLSearchParams(window.location.search).get('checkout') === 'return') activeTab.value = 'orders'
}

async function restoreCheckoutAttempt() {
  const currentAccount = account.value
  if (!currentAccount) return
  try {
    const slot = await checkoutAttemptSlot(currentAccount.id)
    if (account.value !== currentAccount || checkoutAttemptStorageSlot.value === slot) return
    checkoutAttemptStorageSlot.value = slot
    pendingCheckoutKey.value = readCheckoutAttempt(slot)
    pendingOrderId.value = readCheckoutOrder(slot)
    checkoutCanRetry.value = false
  } catch {
    if (account.value === currentAccount) checkoutAttemptStorageSlot.value = ''
  }
}

async function submitAuth() {
  if (loading.value || busy.value) return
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
      await loadSignedInShop()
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
  if (loading.value || busy.value) return
  clearMessages()
  busy.value = true
  try {
    await flushBasketSync()
    await shopApi.logout()
    account.value = null
    resetAccountState()
  } finally {
    busy.value = false
  }
}

function resetAccountState() {
  orders.value = []
  recurringOrders.value = []
  credits.value = null
  channels.value = []
  linkCode.value = ''
  linkExpiry.value = ''
  showLinkForm.value = false
  stopLinkPoll()
  stopBasketSync()
  basketSyncGeneration += 1
  basketDirty = false
  clearBasket(false)
  checkoutForm.address = ''
  checkoutForm.phone = ''
  useTransfer.value = false
  previewAreaId.value = ''
  checkoutForm.deliveryAreaId = ''
  checkoutForm.deliverySlotId = ''
  checkoutForm.deliveryDate = ''
  checkoutForm.useCredits = false
  showCheckout.value = false
  closeCart(false)
  editCheckout()
  checkoutAttemptStorageSlot.value = ''
  pendingCheckoutKey.value = ''
  pendingOrderId.value = ''
  checkoutRecoveryMessage.value = ''
  checkoutCanRetry.value = false
  pendingTransfer.value = undefined
  pendingPaymentLink.value = ''
  pendingOrderReference.value = ''
  savedAccountBasket.value = null
  restoringBasket.value = false
  basketRestoreError.value = false
  basketSyncError.value = false
  basketAvailabilityNotice.value = false
  if (guestBasket.value && !catalogWarning.value) hydrateBasket(guestBasket.value)
  activeTab.value = 'shop'
}

function beginCheckout(returnFocus?: HTMLElement | null) {
  clearMessages()
  if (!cartCount.value || cartStockShort.value || familyBasketNeedsReview.value || basketNeedsChoice.value || checkoutNeedsRecovery.value) return
  if (!account.value) {
    authMode.value = 'login'
    authError.value = 'Sign in or create an account to check out and track your order.'
    authNotice.value = ''
    void nextTick(() => {
      document.getElementById('shop-account-heading')?.focus({ preventScroll: true })
      scrollToAccount()
    })
    return
  }
  checkoutForm.phone = checkoutForm.phone || account.value.phone || ''
  editCheckout()
  prepareDeliverySelection()
  openCheckout(returnFocus)
}

function reorder(order: ShopOrder) {
  if (basketNeedsChoice.value || checkoutNeedsRecovery.value) return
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
  if (cartStockShort.value) openCart()
  else beginCheckout()
}

async function confirmDelivery(id: string) {
  const currentAccount = account.value
  if (!currentAccount) throw new Error('Sign in to confirm your delivery.')
  const { deliveryVerification } = await shopApi.confirmDelivery(id)
  if (account.value !== currentAccount) return
  orders.value = orders.value.map((order) => order.id === id ? { ...order, deliveryVerification } : order)
}

function applyRecurringChange(plan: ShopRecurringOrder) {
  recurringOrders.value = recurringOrders.value.map((row) => row.id === plan.id ? plan : row)
    .sort((a, b) => Date.parse(a.nextCheckoutAt) - Date.parse(b.nextCheckoutAt))
  detachReviewedPlan(plan.id)
}

function detachReviewedPlan(id: string) {
  if (!id || checkoutForm.recurringOrderId !== id) return
  editCheckout()
  checkoutForm.recurringOrderId = ''
  checkoutForm.recurringOrderUpdatedAt = ''
  checkoutForm.recurrenceFrequency = ''
  notice.value = 'Your open cart is now a one-time basket. Choose Review & checkout to use the updated schedule.'
}

function reviewRecurring(plan: ShopRecurringOrder) {
  if (basketNeedsChoice.value || checkoutNeedsRecovery.value) return
  clearMessages()
  editCheckout()
  clearBasket(false)
  for (const item of plan.items) {
    if (products.value.some((product) => product.id === item.productId)) {
      cart[item.productId] = item.quantity
    }
  }
  familyBasketActive.value = plan.familyBasketActive === true
  familyBasketIncluded = familyBasketActive.value ? includedQuantities() : new Map()
  checkoutForm.address = plan.address
  checkoutForm.phone = plan.phone || account.value?.phone || ''
  checkoutForm.recurrenceFrequency = plan.frequency
  checkoutForm.recurringOrderId = plan.id
  checkoutForm.recurringOrderUpdatedAt = plan.updatedAt ?? ''
  selectDeliverySlot(plan.deliverySlotId ?? '')
  if (plan.deliveryDate && checkoutForm.deliverySlotId === plan.deliverySlotId) {
    checkoutForm.deliveryDate = plan.deliveryDate
  } else if (!plan.deliverySlotId) {
    prepareDeliverySelection()
  }
  scheduleBasketSync()
  activeTab.value = 'shop'
  if (familyBasketNeedsReview.value || cartStockShort.value) openCart()
  else openCheckout()
}

async function stopRecurring(plan: ShopRecurringOrder) {
  clearMessages()
  busy.value = true
  try {
    await shopApi.cancelRecurringOrder(plan.id)
    detachReviewedPlan(plan.id)
    notice.value = 'Recurring basket stopped. Existing orders are unchanged.'
    recurringOrders.value = recurringOrders.value.filter((row) => row.id !== plan.id)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to stop the recurring basket.'
  } finally {
    busy.value = false
  }
}

function editCheckout() {
  checkoutQuote.value = null
  reviewedOrder.value = null
}

function backToDeliveryDetails() {
  editCheckout()
  void nextTick(() => checkoutDialog.value?.querySelector('textarea')?.focus())
}

function openCheckout(returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null) {
  checkoutTrigger = returnFocus
  checkoutForm.useCredits = false
  showCheckout.value = true
  void nextTick(() => document.getElementById('checkout-review-title')?.focus())
}

function closeCheckout() {
  if (busy.value) return
  showCheckout.value = false
  editCheckout()
  void nextTick(() => checkoutTrigger?.focus())
}

function checkoutKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeCheckout()
  }
  if (event.key !== 'Tab' || !checkoutDialog.value) return
  const focusable = Array.from(checkoutDialog.value.querySelectorAll<HTMLElement>(
    'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)',
  ))
  if (!focusable.length) {
    event.preventDefault()
    return
  }
  const target = event.shiftKey ? focusable.at(-1) : focusable[0]
  const current = document.activeElement as HTMLElement | null
  if (!current || !focusable.includes(current) || current === (event.shiftKey ? focusable[0] : focusable.at(-1))) {
    event.preventDefault()
    target?.focus()
  }
}

function checkoutDetails(): ShopCheckoutOrderInput {
  return {
    ...basketPayload(),
    ...(canTransfer.value && (useTransfer.value || bankOnly.value) ? { paymentMethod: 'bank_transfer' as const } : {}),
    address: checkoutForm.address.trim(),
    phone: checkoutForm.phone.trim() || undefined,
    deliveryAreaId: checkoutForm.deliveryAreaId || undefined,
    deliverySlotId: checkoutForm.deliverySlotId || undefined,
    deliveryDate: checkoutForm.deliveryDate || undefined,
    recurrenceFrequency: checkoutForm.recurrenceFrequency || undefined,
    recurringOrderId: checkoutForm.recurringOrderId || undefined,
    recurringOrderUpdatedAt: checkoutForm.recurringOrderUpdatedAt || undefined,
    ...(checkoutCreditsAvailable.value && checkoutForm.useCredits ? { useCredits: true } : {}),
  }
}

function checkoutDetailsAreAvailable() {
  if (!cartCount.value || cartStockShort.value || familyBasketNeedsReview.value || basketNeedsChoice.value) {
    checkoutError.value = 'Review your basket before placing the order.'
    return false
  }
  const address = checkoutForm.address.trim()
  const phone = checkoutForm.phone.trim()
  if (address.length < 5 || address.length > 500) {
    checkoutError.value = 'Enter a delivery address between 5 and 500 characters.'
    return false
  }
  if (phone && (phone.length < 7 || phone.length > 30)) {
    checkoutError.value = 'Enter a delivery phone number between 7 and 30 characters, or leave it blank.'
    return false
  }
  deliveryClock.value = Date.now()
  if (checkoutWindowMissing.value || (
    checkoutDeliverySlot.value?.nextDeliveryDate &&
    checkoutForm.deliveryDate < checkoutDeliverySlot.value.nextDeliveryDate
  )) {
    checkoutError.value = 'That delivery window is unavailable. Check the delivery windows and choose again.'
    checkoutNeedsRefresh.value = true
    return false
  }
  if (checkoutPilot.value?.enabled && !checkoutForm.deliveryAreaId) {
    checkoutError.value = 'Choose your delivery area to see the delivery fee.'
    return false
  }
  return true
}

function isUsableQuote(quote: ShopCheckoutQuote | undefined, details: ShopCheckoutOrderInput): quote is ShopCheckoutQuote {
  if (!quote || !Array.isArray(quote.items) || quote.items.length !== details.items.length) return false
  const quantities = new Map(details.items.map((item) => [item.productId, item.quantity]))
  let subtotal = 0
  for (const line of quote.items) {
    if (
      !line || quantities.get(line.productId) !== line.quantity ||
      typeof line.name !== 'string' || typeof line.unit !== 'string' ||
      !Number.isSafeInteger(line.unitPriceKobo) || line.unitPriceKobo <= 0 ||
      !Number.isSafeInteger(line.lineTotalKobo) || line.lineTotalKobo !== line.unitPriceKobo * line.quantity
    ) return false
    quantities.delete(line.productId)
    subtotal += line.lineTotalKobo
  }
  const credit = quote.creditApplied
  if (credit != null && (
    !details.useCredits || !Number.isSafeInteger(credit.credits) || credit.credits <= 0 ||
    !Number.isSafeInteger(credit.koboPerCredit) || credit.koboPerCredit <= 0 ||
    !Number.isSafeInteger(credit.kobo) || credit.kobo > subtotal || credit.kobo !== credit.credits * credit.koboPerCredit
  )) return false
  const gross = quote.subtotalKobo + quote.deliveryFeeKobo
  return Boolean(
    typeof quote.version === 'string' && quote.version &&
    Date.parse(quote.expiresAt) > Date.now() &&
    quote.currency === 'NGN' &&
    quantities.size === 0 && Number.isSafeInteger(subtotal) && subtotal > 0 && quote.subtotalKobo === subtotal &&
    Number.isSafeInteger(quote.deliveryFeeKobo) && quote.deliveryFeeKobo >= 0 &&
    Number.isSafeInteger(gross) && Number.isSafeInteger(quote.totalKobo) && quote.totalKobo > 0 &&
    quote.totalKobo === gross - (credit?.kobo ?? 0) &&
    quote.deliveryAreaId === details.deliveryAreaId &&
    quote.deliverySlotId === details.deliverySlotId &&
    quote.deliveryDate === details.deliveryDate &&
    typeof quote.deliveryStartTime === 'string' && typeof quote.deliveryEndTime === 'string'
  )
}

async function showQuote(quote: ShopCheckoutQuote, details: ShopCheckoutOrderInput) {
  checkoutQuote.value = quote
  reviewedOrder.value = details
  await nextTick()
  document.getElementById('checkout-review-title')?.focus()
}

async function requestCheckoutQuote() {
  const currentAccount = account.value
  if (!currentAccount || loading.value || busy.value || checkoutNeedsRecovery.value) return
  clearMessages()
  if (!checkoutDetailsAreAvailable()) return
  const details = checkoutDetails()
  const { items, familyBasketActive, deliveryAreaId, deliverySlotId, deliveryDate, recurringOrderId, useCredits } = details
  if (!deliveryAreaId || !deliverySlotId || !deliveryDate) {
    checkoutError.value = 'Choose your delivery area, window and date before requesting a total.'
    return
  }
  busy.value = true
  editCheckout()
  try {
    const { quote } = await shopApi.quoteCheckout({
      items, familyBasketActive, deliveryAreaId, deliverySlotId, deliveryDate, recurringOrderId,
      ...(useCredits ? { useCredits } : {}),
    })
    if (account.value !== currentAccount) return
    if (!isUsableQuote(quote, details)) throw new Error('We could not verify the quote. Check the total again.')
    await showQuote(quote, details)
  } catch (err) {
    if (account.value === currentAccount) showCheckoutProblem(err)
  } finally {
    busy.value = false
  }
}

function showCheckoutProblem(err: unknown) {
  if (err instanceof ShopApiError && err.code === 'credits_unavailable') checkoutForm.useCredits = false
  checkoutError.value = err instanceof Error ? err.message : 'Unable to check this order.'
  checkoutNeedsRefresh.value = err instanceof ShopApiError && checkoutAvailabilityCodes.has(err.code ?? '')
}

const checkoutAvailabilityCodes = new Set([
  'family_basket_changed', 'family_basket_unavailable', 'delivery_area_unavailable',
  'delivery_window_changed', 'delivery_window_full', 'stock_unavailable', 'checkout_unavailable',
  'checkout_quote_required', 'payment_unavailable',
])

function completeBasketAfterOrder(details: ShopCheckoutOrderInput) {
  if (!sameBasket(details, basketPayload())) return
  clearBasket(false)
  forgetGuestBasket()
  basketDirty = false
  basketSyncError.value = false
}

async function showRecordedOrder(result: ShopCheckoutOrder) {
  showCheckout.value = false
  editCheckout()
  notice.value = `Order ${result.reference} has been received.`
  activeTab.value = 'orders'
  await loadAccountData().catch(() => {
    sessionWarning.value = 'Your order was received. Refresh the page if it does not appear in My orders.'
  })
}

async function acceptReviewedQuote() {
  const currentAccount = account.value
  if (!currentAccount || loading.value || busy.value || checkoutNeedsRecovery.value) return
  clearMessages()
  checkoutRecoveryMessage.value = ''
  const quote = checkoutQuote.value
  const details = reviewedOrder.value
  if (!quote || !details) return
  if (!isUsableQuote(quote, details)) {
    editCheckout()
    checkoutError.value = 'That quote expired. Check the current total before ordering.'
    return
  }
  busy.value = true
  try {
    await flushBasketSync()
    await restoreCheckoutAttempt()
    if (account.value !== currentAccount) return
    const slot = checkoutAttemptStorageSlot.value
    if (!slot) {
      checkoutError.value = 'Your browser could not save this checkout. Keep browser storage available, then try again.'
      return
    }
    const previouslyPending = pendingCheckoutKey.value
    let claim: Awaited<ReturnType<typeof getOrCreateCheckoutAttempt>>
    try {
      claim = await getOrCreateCheckoutAttempt(slot, previouslyPending)
    } catch {
      checkoutError.value = 'Your browser could not save this checkout. Keep browser storage available, then try again.'
      return
    }
    if (account.value !== currentAccount) return
    const { key, existing, orderId } = claim
    if (orderId) {
      pendingOrderId.value = orderId
      checkoutError.value = 'Check the previous checkout before placing an order.'
      return
    }
    pendingCheckoutKey.value = key
    checkoutCanRetry.value = false
    // A checkout started in another tab may already have produced an order.
    if (existing && key !== previouslyPending) {
      checkoutError.value = 'Check the previous checkout before placing an order.'
      return
    }
    const result = await shopApi.placeOrder({ ...details, quoteVersion: quote.version, idempotencyKey: key })
    if (account.value !== currentAccount) return
    await handlePilotOrder(result, key, details, result.payment?.amountKobo === quote.totalKobo, quote.totalKobo)
  } catch (err) {
    if (account.value !== currentAccount) return
    if (err instanceof ShopApiError && err.code === 'checkout_already_pending' && err.orderId) {
      recoverRecordedOrder(err.orderId, err.reference ?? '')
      showCheckout.value = false
      checkoutRecoveryMessage.value = 'An order is already waiting for payment. Check that order to continue.'
    } else if (err instanceof ShopApiError && (err.code === 'recurring_order_changed' || err.code === 'recurring_order_unavailable')) {
      checkoutCanRetry.value = true
      showCheckout.value = false
      detachReviewedPlan(details.recurringOrderId ?? '')
      activeTab.value = 'orders'
      error.value = err.message
      await loadAccountData().catch(() => {
        sessionWarning.value = 'Refresh My orders to see the latest saved baskets.'
      })
    } else if (err instanceof ShopApiError && (
      checkoutAvailabilityCodes.has(err.code ?? '') || err.code === 'checkout_quote_changed' || err.code === 'credits_unavailable' ||
      err.status === 400 || err.status === 401 || err.status === 403
    )) {
      // OS rejected the current details. Reuse the key even if an earlier request
      // is still in flight, and require a second deliberate acceptance.
      checkoutCanRetry.value = true
      showCheckoutProblem(err)
      if (err.code === 'checkout_quote_changed' && isUsableQuote(err.quote, details)) {
        await showQuote(err.quote, details)
      } else {
        editCheckout()
      }
    } else {
      checkoutError.value = 'We could not confirm this checkout. Check its status before trying again.'
    }
  } finally {
    busy.value = false
  }
}

function recoverRecordedOrder(orderId: string, reference: string) {
  rememberCheckoutOrder(checkoutAttemptStorageSlot.value, pendingCheckoutKey.value, orderId)
  pendingOrderId.value = orderId
  pendingCheckoutKey.value = ''
  pendingOrderReference.value = reference
  pendingTransfer.value = undefined
  pendingPaymentLink.value = ''
  checkoutCanRetry.value = false
  editCheckout()
}

async function checkRecordedOrder(order: ShopOrder) {
  if (busy.value || loading.value) return
  recoverRecordedOrder(order.id, order.reference)
  await checkPendingCheckout()
}

async function checkPendingCheckout() {
  if (!hasPendingCheckout.value || busy.value || loading.value) return
  const currentAccount = account.value
  const key = pendingCheckoutKey.value
  const orderId = pendingOrderId.value
  busy.value = true
  checkoutError.value = ''
  checkoutRecoveryMessage.value = ''
  pendingTransfer.value = undefined
  pendingPaymentLink.value = ''
  checkoutCanRetry.value = false
  try {
    const attempt = orderId ? { orderId } : { idempotencyKey: key }
    const result = await shopApi.resumeCheckout(attempt)
    if (account.value !== currentAccount) return
    await handlePilotOrder(result, key, reviewedOrder.value, false)
  } catch (err) {
    if (account.value !== currentAccount) return
    if (!orderId && err instanceof ShopApiError && err.code === 'checkout_not_found') {
      checkoutCanRetry.value = true
      checkoutRecoveryMessage.value = checkoutPilot.value?.enabled
        ? 'There is no confirmed order for this checkout yet. You can review and retry using the same checkout.'
        : 'There is no confirmed order for this checkout yet. You can retry using the same checkout when ordering reopens.'
    } else if (err instanceof ShopApiError && err.status === 401) {
      sessionWarning.value = 'Sign in again to check your order.'
      checkoutRecoveryMessage.value = 'Sign in again to check the status of this checkout.'
    } else {
      checkoutRecoveryMessage.value = 'We could not confirm your checkout yet. Check its status again before ordering.'
    }
  } finally {
    busy.value = false
  }
}

async function openPaystack(url: string, items: ShopCheckoutOrderInput['items']) {
  const { signal } = paymentHandoff
  if (signal.aborted) return
  if (document.visibilityState !== 'hidden' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    harvestCrops.value = items.slice(0, 3).map(({ productId }) =>
      products.value.find((product) => product.id === productId)?.name ?? '',
    )
    try {
      // Payment must still open if CSS animation events are unavailable.
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(finish, 2000)
        function finish() {
          window.clearTimeout(timer)
          signal.removeEventListener('abort', finish)
          resolve()
        }
        signal.addEventListener('abort', finish, { once: true })
      })
    } finally {
      harvestCrops.value = null
    }
  }
  if (!signal.aborted) window.location.assign(url)
}

async function handlePilotOrder(
  result: ShopCheckoutOrder,
  key: string,
  details: ShopCheckoutOrderInput | null,
  openPayment: boolean,
  reviewedTotal?: number,
) {
  if (!result.orderId || !result.reference || !result.paymentState) {
    throw new Error('Unable to confirm the order result.')
  }
  if (details) completeBasketAfterOrder(details)
  showCheckout.value = false
  editCheckout()
  checkoutCanRetry.value = false
  pendingOrderReference.value = result.reference
  if (result.paymentState === 'paid' || result.paymentState === 'not_required' || result.paymentState === 'cancelled') {
    clearCheckoutAttempt(checkoutAttemptStorageSlot.value, key, result.orderId)
    pendingCheckoutKey.value = ''
    pendingOrderId.value = ''
    pendingOrderReference.value = ''
    pendingTransfer.value = undefined
    pendingPaymentLink.value = ''
    await showRecordedOrder(result)
    if (result.paymentState === 'cancelled') notice.value = `Order ${result.reference} was cancelled.`
    return
  }
  if (result.transfer && result.paymentState === 'pending') {
    if (result.transfer.narration !== result.orderId.replaceAll('-', '').toUpperCase() ||
      (reviewedTotal !== undefined && (details?.paymentMethod !== 'bank_transfer' || reviewedTotal !== result.transfer.amountKobo))) {
      checkoutRecoveryMessage.value = 'We could not verify the transfer details. Do not send money. Contact the farm with your order reference.'
      return
    }
    pendingTransfer.value = result.transfer
    pendingPaymentLink.value = ''
    checkoutRecoveryMessage.value = 'Order ' + result.reference + ' is awaiting bank confirmation.'
    return
  }
  if (details?.paymentMethod === 'bank_transfer') {
    checkoutRecoveryMessage.value = 'Bank details are unavailable. Check your order before sending money.'
    return
  }
  const url = result.payment?.authorizationUrl
  if (result.paymentState === 'ready' && url && isAllowedPaystackCheckoutUrl(url)) {
    pendingPaymentLink.value = url
    checkoutRecoveryMessage.value = `Order ${result.reference} is ready for payment.`
    if (openPayment && details) await openPaystack(url, details.items)
  } else {
    checkoutRecoveryMessage.value = `Order ${result.reference} was received. Check again to continue payment.`
  }
}

async function placeLegacyOrder() {
  if (loading.value || busy.value || hasPendingCheckout.value) return
  clearMessages()
  if (!checkoutDetailsAreAvailable()) return
  busy.value = true
  const details = checkoutDetails()
  try {
    await flushBasketSync()
    const result = await shopApi.placeOrder(details)
    completeBasketAfterOrder(details)
    await showRecordedOrder(result)
    if (details.recurringOrderId && result.recurrenceSaved === false) {
      notice.value += ' Your schedule changed elsewhere. Check your saved basket in My orders.'
    }
    const payment = result.payment
    if (
      details.paymentMethod !== 'bank_transfer' && result.orderId && result.reference &&
      (result.paymentState === undefined || result.paymentState === 'ready') &&
      payment && Number.isSafeInteger(payment.amountKobo) && payment.amountKobo > 0 &&
      isAllowedPaystackCheckoutUrl(payment.authorizationUrl)
    ) {
      await openPaystack(payment.authorizationUrl, details.items)
    }
  } catch (err) {
    showCheckoutProblem(err)
  } finally {
    busy.value = false
  }
}

function submitCheckout() {
  if (checkoutQuote.value) return acceptReviewedQuote()
  return checkoutPilot.value?.enabled ? requestCheckoutQuote() : placeLegacyOrder()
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
  const linkPendingMessage = SHOP_STAGING
    ? 'Send the link command to your staging Telegram bot, then check again.'
    : 'Not linked yet. Send the link message in Telegram or WhatsApp, then check again.'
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
        notice.value = linkPendingMessage
      }
    } else {
      notice.value = linkPendingMessage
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
  paymentHandoff.abort()
  stopLinkPoll()
  stopBasketSync()
  if (deliveryClockTimer) clearInterval(deliveryClockTimer)
})

async function loadShop() {
  if (busy.value || restoringBasket.value) return
  const catalogueWasUnavailable = Boolean(catalogWarning.value)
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
    if (guestBasket.value && (!account.value || catalogueWasUnavailable)) hydrateBasket(guestBasket.value)
  } else {
    products.value = []
    deliverySlots.value = []
    deliveryAreas.value = []
    previewAreaId.value = ''
    checkoutPilot.value = undefined
    creditRate.value = undefined
    deliveryTimeZone.value = undefined
    familyBasketAvailable.value = undefined
    availabilityMonths.value = undefined
    catalogWarning.value = 'Live checkout is unavailable right now. You can still join a product waitlist.'
  }
  if (sessionResult.status === 'fulfilled') {
    const nextAccount = sessionResult.value.account
    if (nextAccount?.id !== account.value?.id) {
      account.value = nextAccount
      resetAccountState()
      checkoutForm.phone = nextAccount?.phone ?? ''
      if (nextAccount) await loadSignedInShop()
    } else if (nextAccount) {
      if (basketRestoreError.value || catalogueWasUnavailable) await restoreAccountBasket()
      await loadAccountData().catch(() => {
        sessionWarning.value = 'We could not refresh your orders or chat links. Your signed-in account is still available.'
      })
    }
  } else {
    sessionWarning.value = 'Account services are temporarily unavailable. You can still browse product forecasts and try again shortly.'
  }
  loading.value = false
  if (!account.value && window.location.hash === '#shop-account') await openSignIn()
}

onMounted(loadShop)

const fieldClass = 'shop-field'
const cardClass = 'shop-panel'
</script>

<template>
  <div>
    <CheckoutHarvest :crops="harvestCrops" />
    <section class="shop-intro" aria-labelledby="shop-title">
      <div>
        <h1 id="shop-title" class="farm-title">Trovara <em class="text-leaf">Shop</em></h1>
        <p v-if="familyBasketProducts.length" class="shop-intro-copy">
          Start with the Trovara Family Basket or pick just what you need for the week.
        </p>
        <p v-else-if="!loading && products.length" class="shop-intro-copy">
          Pick what you’d like from the farm. You can change quantities in your cart.
        </p>
        <p v-else-if="!loading" class="shop-intro-copy">
          We grow plantain, coconut and oil palm in Ogun State. Join a waitlist and we’ll let you know when you can order.
        </p>
        <div v-if="!loading && activeTab === 'shop' && (deliveryAreas.length || (products.length && deliveryTimeZone))" class="mt-4 max-w-lg text-sm leading-6 text-note">
          <label v-if="deliveryAreas.length" class="mb-2 block font-bold text-ink">
            Check your delivery area
            <select :value="previewAreaId" :class="fieldClass" @change="choosePreviewArea(($event.target as HTMLSelectElement).value)">
              <option value="">All delivery areas</option>
              <option v-for="area in deliveryAreas" :key="area.id" :value="area.id">
                {{ area.location && area.state ? `${area.location}, ${area.state}` : area.label }}
                {{ area.estimatedDeliveryFeeKobo != null ? ` · ${formatCheckoutMoney(area.estimatedDeliveryFeeKobo)}` : '' }}
              </option>
            </select>
          </label>
          <div aria-live="polite">
            <p v-if="previewArea?.estimatedDeliveryFeeKobo != null" class="mb-1">
              Estimated delivery fee <strong class="text-ink">{{ formatCheckoutMoney(previewArea.estimatedDeliveryFeeKobo) }}</strong>
            </p>
            <template v-if="nextScheduledDelivery">
              <p>
                <span class="font-bold text-ink">Next scheduled delivery</span>
                <span class="block lg:ml-2 lg:inline">
                  {{ formatDeliveryDate(nextScheduledDelivery.nextDeliveryDate) }} · {{ formatDeliveryHours(nextScheduledDelivery) }} WAT
                </span>
              </p>
              <p v-if="deliveryAreas.length" class="text-xs">Order by {{ formatOrderCutoff(nextScheduledDelivery.nextOrderCutoffAt) }} WAT</p>
              <details v-if="previewSlots.length > 1" class="mt-1">
                <summary class="cursor-pointer font-semibold text-leaf">More delivery windows</summary>
                <ul class="mt-2 space-y-1">
                  <li v-for="slot in previewSlots.slice(1)" :key="slot.id">
                    {{ formatDeliveryDate(slot.nextDeliveryDate) }} · {{ formatDeliveryHours(slot) }} WAT
                    <span v-if="deliveryAreas.length" class="block text-xs">Order by {{ formatOrderCutoff(slot.nextOrderCutoffAt) }} WAT</span>
                  </li>
                </ul>
              </details>
              <p v-if="checkoutPilot?.enabled" class="mt-1">Check availability for your delivery area at checkout.</p>
            </template>
            <template v-else>
              <p>No delivery dates are available right now.</p>
              <button v-if="deliverySlots.length" type="button" class="min-h-11 font-bold text-leaf underline" :disabled="refreshingCatalog" @click="refreshCatalog">
                {{ refreshingCatalog ? 'Checking…' : 'Check delivery windows' }}
              </button>
            </template>
          </div>
        </div>
        <p v-if="creditRate && !loading && activeTab === 'shop'" class="mt-3 text-sm text-note">
          <strong class="text-leaf">1 Trovara Credit = {{ formatCheckoutMoney(creditRate.koboPerCredit) }}</strong>
          {{ creditRate.redeemable ? 'on eligible products at checkout.' : '· Redemption is currently unavailable.' }}
        </p>
        <div class="mt-6 flex min-h-11 flex-wrap gap-3">
          <button
            v-if="!loading && products.length"
            type="button"
            class="primary"
            @click="viewProducts"
          >
            {{ familyBasketProducts.length ? 'View the Family Basket' : 'Browse available products' }}
          </button>
          <a v-else-if="!loading" href="#shop-products" class="primary" @click.prevent="viewProducts">
            View products &amp; waitlists
          </a>
          <button
            v-if="!loading && !account"
            type="button"
            class="min-h-11 px-3 text-sm font-semibold underline hover:text-leaf"
            @click="openSignIn"
          >
            Sign in
          </button>
          <button
            v-else-if="latestOrder && products.length"
            type="button"
            class="rounded-sm border border-field px-5 py-3 text-sm font-semibold text-ink hover:bg-muted"
            @click="reorder(latestOrder)"
          >
            Buy again
          </button>
        </div>
      </div>
      <ShopHeroArt class="hero-art" />
    </section>

    <section v-if="hasPendingCheckout && !showCheckout" aria-labelledby="pending-checkout-title" class="mb-6 rounded-sm border border-rule bg-muted px-5 py-4 text-sm text-ink">
      <h2 id="pending-checkout-title" class="font-semibold">{{ pendingTransfer ? 'Bank transfer' : pendingOrderReference ? 'Continue payment' : 'Previous checkout' }}</h2>
      <p class="mt-1 leading-6 text-note" role="status">
        {{ checkoutRecoveryMessage || 'Check the status of your previous checkout before placing another order.' }}
      </p>
      <BankTransfer v-if="pendingTransfer" :transfer="pendingTransfer" />
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <a v-if="pendingPaymentLink" :href="pendingPaymentLink" class="inline-flex min-h-11 items-center rounded-sm bg-action px-4 font-bold text-white">Continue to Paystack</a>
        <button type="button" class="min-h-11 rounded-sm border border-field px-4 font-bold" :disabled="busy || loading" @click="checkPendingCheckout">
          {{ busy ? 'Checking…' : pendingOrderReference ? 'Check payment status' : 'Check order status' }}
        </button>
      </div>
    </section>

    <div
      v-if="catalogWarning || sessionWarning"
      class="mb-6 rounded-sm border border-rule bg-muted px-5 py-4 text-sm text-ink"
      role="status"
    >
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p class="font-semibold">We couldn’t load everything.</p>
          <p class="mt-1 leading-6 text-note">{{ [catalogWarning, sessionWarning].filter(Boolean).join(' ') }}</p>
        </div>
        <button type="button" class="min-h-11 shrink-0 rounded-sm border border-field px-4 py-2 font-bold" :disabled="loading || busy || restoringBasket" @click="loadShop">
          {{ loading ? 'Checking…' : 'Check again' }}
        </button>
      </div>
    </div>

    <div
      v-if="error || notice"
      class="mb-6 flex flex-col gap-3 rounded-sm border px-5 py-4 text-sm font-semibold sm:flex-row sm:items-center sm:justify-between"
      :class="error ? 'border-error/35 bg-error/10 text-error' : 'border-leaf/30 bg-muted text-leaf'"
      role="status"
    >
      <span>{{ error || notice }}</span>
      <button
        v-if="error"
        type="button"
        class="min-h-11 shrink-0 rounded-sm border border-current px-4 py-2 font-bold"
        :disabled="loading"
        @click="loadShop"
      >
        {{ loading ? 'Checking…' : 'Try again' }}
      </button>
    </div>

    <div class="shop-sections" :class="{ 'has-counts': !!credits || orders.length > 0 || hasLinkedChannels }" role="group" aria-label="Account sections">
      <button v-for="tab in (['shop', 'credits', 'orders', 'connect'] as Tab[])" :key="tab" type="button" :aria-pressed="activeTab === tab" @click="activeTab = tab">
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
              : 'Shop'
        }}
      </button>
    </div>

    <div v-if="loading" class="grid min-h-64 place-items-center text-note" role="status">Loading the shop…</div>

    <div v-else-if="activeTab === 'shop'">
      <section id="shop-products">
        <header class="shop-section-heading mb-7">
          <h2 id="shop-products-heading" class="farm-title text-4xl md:text-5xl" tabindex="-1">{{ products.length ? 'Shop products' : 'Harvest catalogue' }}</h2>
          <p v-if="!products.length">
            {{ catalogWarning ? 'The live catalogue is temporarily unavailable' : 'No products are on sale right now' }}
          </p>
        </header>
        <p v-if="familyBasketAvailable === false && products.some((product) => product.familyBasketQuantity > 0)" class="mb-5 text-note">
          The full Family Basket is unavailable right now. You can still choose individual products in stock.
        </p>
        <article
          v-if="familyBasketProducts.length"
          class="mb-6 border-y border-rule py-6"
        >
          <div class="flex flex-wrap items-start justify-between gap-5">
            <div>
              <h3 id="family-basket" class="farm-title text-3xl" tabindex="-1">Trovara Family Basket</h3>
              <p class="mt-2 max-w-2xl text-sm leading-6 text-note">
                These items stay in the basket. You can add more of each or choose extras below.
              </p>
              <p class="mt-3 text-sm text-note">
                <span v-for="(product, index) in familyBasketProducts" :key="product.id">
                  {{ product.familyBasketQuantity }} {{ product.unit }} {{ product.name }}<span v-if="index < familyBasketProducts.length - 1"> · </span>
                </span>
              </p>
            </div>
            <div class="text-left sm:text-right">
              <p class="text-2xl font-semibold text-leaf">{{ formatShopPrice(familyBasketPriceKobo) }}</p>
              <button type="button" class="mt-3 rounded-sm bg-action px-5 py-3 text-sm font-bold text-white disabled:opacity-50" :disabled="basketNeedsChoice" @click="buildFamilyBasket">
                {{ familyBasketActive ? 'Family Basket added' : 'Build my Family Basket' }}
              </button>
            </div>
          </div>
        </article>
        <div v-if="products.length" class="grid gap-x-9 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          <article v-for="product in products" :key="product.id" class="flex min-w-0 flex-col border-b border-rule pb-7">
            <div class="grid h-48 place-items-center py-4">
              <img v-if="productImage(product.name)" :src="productImage(product.name)!" alt="" class="h-40 w-full object-contain drop-shadow-sm" loading="lazy" />
              <img v-else src="/brand/trovara-monogram-tile-v1.svg" alt="" width="80" height="80" />
            </div>
            <div class="flex flex-1 flex-col">
              <div class="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-note">
                <span>{{ product.provenance === 'trovara_sourced' ? 'Trovara Sourced' : 'Trovara grown · Traceable' }}</span>
                <span>{{ product.sku }}</span>
              </div>
              <h3 class="farm-title mt-3 text-3xl">{{ product.name }}</h3>
              <p class="mt-2 font-semibold tabular-nums">
                {{ formatShopPrice(product.priceKobo, product.currency) }}
                <span class="text-sm font-normal text-note">per {{ product.unit }}</span>
              </p>
              <p v-if="product.availableQuantity != null" class="mt-1 text-sm font-medium" :class="product.availableQuantity ? 'text-leaf' : 'text-note'">
                {{ availabilityLabel(product) }}
              </p>
              <p v-if="product.description" class="mt-2 text-sm leading-6 text-note">{{ product.description }}</p>
              <p v-if="familyBasketActive && product.familyBasketQuantity > 0" class="mt-3 text-xs font-semibold text-leaf">
                {{ product.familyBasketQuantity }} {{ product.unit }} included in your Family Basket and cannot be removed.
              </p>
              <div class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 pt-5">
                <button
                  type="button"
                  class="min-h-11 rounded-sm bg-action px-4 py-2 text-sm font-bold text-white hover:bg-action-hover disabled:opacity-50"
                  :aria-label="`Add to cart: ${product.name}`"
                  :disabled="basketNeedsChoice || (cart[product.id] ?? 0) >= quantityLimit(product)"
                  @click="setQuantity(product.id, (cart[product.id] ?? 0) + 1)"
                >Add to cart</button>
                <span v-if="cart[product.id]" class="text-sm font-semibold text-leaf">
                  {{ cart[product.id] }} {{ product.unit }} in cart
                </span>
              </div>
            </div>
          </article>
        </div>
        <HarvestWaitlists :months="availabilityMonths" :upcoming-only="products.length > 0" />
      </section>
      <CropSuggestionForm :account-email="account?.email" />
    </div>

    <section v-else-if="activeTab === 'credits'" class="mx-auto max-w-4xl">
      <header class="shop-section-heading">
        <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Trovara Credits</p>
        <h2 class="mt-2 farm-title text-3xl sm:text-4xl text-ink">Your rewards</h2>
        <p>For eligible Trovara Farm products only · Promotional credits, not cash</p>
      </header>

      <p v-if="creditRate" class="mt-3 text-sm font-bold text-leaf">
        1 Trovara Credit = {{ formatCheckoutMoney(creditRate.koboPerCredit) }}
        <span v-if="!creditRate.redeemable">· Redemption is currently unavailable.</span>
      </p>
      <div v-if="!account" :class="cardClass" class="mt-6 text-center">
        <p class="text-lg font-semibold text-ink">Sign in to view your Trovara Credits</p>
        <p class="mt-2 text-sm leading-6 text-note">Check your balance or copy your referral link.</p>
        <button type="button" class="mt-5 rounded-sm bg-action px-5 py-3 text-sm font-bold text-white" @click="setAuthMode('login'); scrollToAccount()">Sign in</button>
      </div>

      <template v-else-if="credits">
        <div class="mt-6 grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <article class="credit-balance-card overflow-hidden rounded-sm border border-[#889058]/40 bg-[#143b29] p-6 shadow-sm sm:p-8">
            <div class="flex items-start justify-between gap-5">
              <div class="@container min-w-0 flex-1">
                <p class="text-xs font-semibold uppercase tracking-wider text-[#c3dca8]">Available balance</p>
                <p class="credit-balance-on-dark mt-4 farm-title text-[clamp(1.5rem,19cqi,3rem)]">{{ credits.balance.toLocaleString('en-NG') }}</p>
                <p class="credit-balance-on-dark mt-2 text-sm font-bold">Trovara Credits available now</p>
              </div>
              <img src="/brand/trovara-credits-symbol.svg" alt="" class="size-12 shrink-0 sm:size-16" />
            </div>
            <div class="mt-6 rounded-sm border border-white/15 bg-black/15 p-4">
              <p class="credit-balance-on-dark text-sm font-semibold">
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
            <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Invite someone</p>
            <h3 class="mt-2 text-xl font-semibold text-ink">Earn {{ credits.referralCredits.toLocaleString('en-NG') }} more Trovara Credits</h3>
            <p class="mt-3 text-sm leading-6 text-note">
              Share your link. Your reward stays pending until your referred friend makes their first eligible Trovara Farm purchase and its {{ credits.referralRefundWindowDays }}-day refund period ends without a refund.
            </p>
            <div v-if="credits.referralPendingCount > 0" class="mt-4 rounded-sm border border-rule bg-muted p-4">
              <p class="text-sm font-semibold text-ink">
                {{ (credits.referralPendingCount * credits.referralCredits).toLocaleString('en-NG') }} Trovara Credits pending
              </p>
              <p class="mt-1 text-xs leading-5 text-note">
                From {{ credits.referralPendingCount }} {{ credits.referralPendingCount === 1 ? 'referred friend' : 'referred friends' }}. This is a promotional-credit amount, not cash.
              </p>
            </div>
            <div class="mt-5 rounded-sm bg-paper p-4">
              <p class="break-all text-sm font-semibold text-leaf">{{ credits.referralUrl }}</p>
            </div>
            <div class="mt-4 flex flex-wrap gap-3">
              <button type="button" class="min-h-11 rounded-sm bg-action px-5 text-sm font-bold text-white" @click="copyReferralLink">Copy referral link</button>
              <a v-if="!SHOP_STAGING" :href="buildWhatsAppShareLink(`Complete Trovara Farm's food survey with my link: ${credits.referralUrl}`)" target="_blank" rel="noopener" class="inline-flex min-h-11 items-center rounded-sm border border-field px-5 text-sm font-bold text-ink">Share on WhatsApp</a>
            </div>
          </article>
        </div>

        <article :class="cardClass" class="mt-5">
          <h3 class="text-xl font-semibold text-ink">How referrals work</h3>
          <div class="mt-4 grid gap-3 md:grid-cols-3">
            <div class="rounded-sm bg-paper p-4 text-sm leading-6 text-note">
              <span class="font-semibold text-leaf">1. Refer</span>
              <p class="mt-1">Your friend completes the Trovara Farm survey using your personal link and activates their account.</p>
            </div>
            <div class="rounded-sm bg-paper p-4 text-sm leading-6 text-note">
              <span class="font-semibold text-leaf">2. First purchase</span>
              <p class="mt-1">They buy an eligible product sold by Trovara Farm. Your {{ credits.referralCredits.toLocaleString('en-NG') }}-credit reward remains pending.</p>
            </div>
            <div class="rounded-sm bg-paper p-4 text-sm leading-6 text-note">
              <span class="font-semibold text-leaf">3. Reward activates</span>
              <p class="mt-1">After the {{ credits.referralRefundWindowDays }}-day refund period passes without a refund, the credits move into your available balance.</p>
            </div>
          </div>
          <p class="mt-4 text-xs leading-5 text-note">
            Trovara Credits can only be used to buy eligible products sold by Trovara Farm. They cannot be withdrawn, transferred, or exchanged for cash.
          </p>
        </article>

        <div class="mt-8 grid grid-cols-2 gap-6 border-y border-rule py-6 lg:grid-cols-4">
          <div>
            <p class="text-sm font-medium text-note">Referred surveys</p>
            <p class="mt-2 farm-title text-4xl text-ink">{{ credits.referralCount }}</p>
          </div>
          <div>
            <p class="text-sm font-medium text-note">Rewards pending</p>
            <p class="mt-2 farm-title text-4xl text-leaf">{{ (credits.referralPendingCount * credits.referralCredits).toLocaleString('en-NG') }}</p>
            <p class="mt-1 text-xs text-note">Trovara Credits · {{ credits.referralPendingCount }} {{ credits.referralPendingCount === 1 ? 'referral' : 'referrals' }}</p>
          </div>
          <div>
            <p class="text-sm font-medium text-note">Rewards activated</p>
            <p class="mt-2 farm-title text-4xl text-leaf">{{ (credits.referralActivatedCount * credits.referralCredits).toLocaleString('en-NG') }}</p>
            <p class="mt-1 text-xs text-note">Trovara Credits · {{ credits.referralActivatedCount }} {{ credits.referralActivatedCount === 1 ? 'referral' : 'referrals' }}</p>
          </div>
          <div>
            <p class="text-sm font-medium text-note">Welcome award</p>
            <p class="mt-2 text-2xl font-semibold" :class="credits.welcomeCreditAwarded ? 'text-leaf' : 'text-note'">
              {{ credits.welcomeCreditAwarded ? 'Awarded' : 'Not awarded' }}
            </p>
            <p class="mt-1 text-xs text-note">{{ credits.welcomeCredits.toLocaleString('en-NG') }} Trovara Credits</p>
          </div>
        </div>

        <div class="mt-6">
          <p class="text-sm font-medium text-note">Your referral code</p>
          <p class="mt-2 break-all text-xl font-semibold text-leaf">{{ credits.referralCode }}</p>
        </div>

        <article :class="cardClass" class="mt-5">
          <h3 class="text-xl font-semibold text-ink">Trovara Credits activity</h3>
          <div v-if="credits.transactions.length" class="mt-4 divide-y divide-rule">
            <div v-for="entry in credits.transactions" :key="entry.id" class="flex items-center justify-between gap-4 py-4">
              <div>
                <p class="font-bold text-ink">{{ entry.description }}</p>
                <p class="mt-1 text-xs text-note">{{ new Date(entry.createdAt).toLocaleDateString('en-NG') }}</p>
              </div>
              <p class="shrink-0 text-lg font-semibold" :class="entry.amount > 0 ? 'text-leaf' : 'text-error'">
                {{ entry.amount > 0 ? '+' : '' }}{{ entry.amount.toLocaleString('en-NG') }}
              </p>
            </div>
          </div>
          <p v-else class="mt-4 text-sm text-note">No Trovara Credits activity yet.</p>
        </article>
      </template>
    </section>

    <section v-else-if="activeTab === 'orders'" class="mx-auto max-w-4xl">
      <h2 class="farm-title text-3xl sm:text-4xl text-ink">Your orders</h2>
      <div v-if="!account" :class="cardClass" class="mt-6 text-note">Sign in below to see orders placed on the website, WhatsApp, or Telegram.</div>
      <div v-else>
        <article v-if="recurringOrders.length" :class="cardClass" class="mt-6">
          <h3 class="text-xl font-semibold text-ink">Upcoming basket checkouts</h3>
          <p class="mt-2 text-sm leading-6 text-note">
            Review and pay for each order yourself. Changing a saved basket won’t affect orders already placed.
          </p>
          <div class="mt-4 space-y-3">
            <RecurringBasketCard
              v-for="plan in recurringOrders"
              :key="plan.id"
              :plan="plan"
              :products="products"
              :slots="scheduledDeliverySlots"
              :now="deliveryClock"
              :busy="busy"
              :review-blocked="basketNeedsChoice || checkoutNeedsRecovery"
              :family-available="familyBasketAvailable !== false"
              @review="reviewRecurring(plan)"
              @stop="stopRecurring(plan)"
              @saved="applyRecurringChange"
            />
          </div>
        </article>
      <div v-if="orders.length" class="mt-6 space-y-4">
        <article v-for="order in orders" :key="order.id" :class="cardClass">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p class="text-xs font-semibold uppercase tracking-wider text-leaf">{{ order.reference }}</p>
              <h3 class="mt-1 text-xl font-semibold capitalize text-ink">{{ order.status.replace('_', ' ') }}</h3>
              <p class="mt-1 text-xs text-note">Ordered {{ new Date(order.createdAt).toLocaleDateString('en-NG') }} via {{ order.source }}</p>
              <p v-if="order.deliveryDate" class="mt-1 text-xs font-semibold text-leaf">
                Delivery {{ new Date(`${order.deliveryDate}T12:00:00`).toLocaleDateString('en-NG') }}<template v-if="order.deliveryLabel"> · {{ order.deliveryLabel }}</template>
              </p>
              <p v-if="order.deliveryAreaLabel" class="mt-1 text-xs text-note">{{ order.deliveryAreaLabel }}</p>
            </div>
            <span class="text-sm font-semibold capitalize text-leaf">{{ order.paymentStatus.replace('_', ' ') }}</span>
          </div>
          <ul class="mt-5 space-y-2 border-t border-rule pt-4 text-sm">
            <li v-for="(item, index) in order.items" :key="item.orderItemId ?? index" class="flex justify-between gap-4">
              <span>
                {{ item.productName }}
                <small v-if="item.provenance === 'trovara_sourced'" class="ml-2 font-semibold text-leaf">Trovara Sourced</small>
              </span>
              <span class="text-note">{{ item.quantity }} {{ item.unit }}</span>
            </li>
          </ul>
          <dl v-if="order.checkoutTotalKobo != null" class="mt-4 space-y-2 border-t border-rule pt-4 text-sm">
            <div v-if="order.deliveryFeeKobo != null" class="flex justify-between gap-4">
              <dt>Delivery fee</dt>
              <dd>{{ formatCheckoutMoney(order.deliveryFeeKobo) }}</dd>
            </div>
            <div v-if="order.shopCreditDiscountKobo && order.shopCreditDiscountKobo > 0" class="flex justify-between gap-4">
              <dt>Trovara Credits</dt>
              <dd>−{{ formatCheckoutMoney(order.shopCreditDiscountKobo) }}</dd>
            </div>
            <div class="flex justify-between gap-4 font-bold">
              <dt>Order total</dt>
              <dd>{{ formatCheckoutMoney(order.checkoutTotalKobo) }}</dd>
            </div>
          </dl>
          <a
            v-if="order.traceabilityUrl"
            :href="order.traceabilityUrl"
            target="_blank"
            rel="noopener"
            class="mt-5 inline-flex items-center gap-2 rounded-sm border border-leaf px-4 py-3 text-sm font-bold text-leaf"
          >
            Open traceability record for Trovara-grown items →
          </a>
          <p v-else-if="order.items.every((item) => item.provenance === 'trovara_sourced')" class="mt-5 text-xs text-note">
            This order contains Trovara Sourced products from trusted farmers, so it does not have Trovara farm-lot traceability.
          </p>
          <p v-else class="mt-5 text-xs text-note">Your traceability link will appear here when the Trovara-grown lot is verified.</p>
          <BankTransfer v-if="order.transfer && order.paymentStatus === 'unpaid' && ['pending', 'confirmed'].includes(order.status) && pendingTransfer?.narration !== order.transfer.narration" :transfer="order.transfer" />
          <div class="mt-4 flex flex-wrap gap-3">
            <button
              v-if="order.checkoutTotalKobo != null && order.paymentStatus === 'unpaid' && ['pending', 'confirmed'].includes(order.status)"
              type="button"
              class="rounded-sm bg-action px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
              :disabled="busy || loading"
              @click="checkRecordedOrder(order)"
            >Check payment</button>
            <button type="button" class="rounded-sm border border-field px-4 py-3 text-sm font-bold text-ink disabled:opacity-50" :disabled="basketNeedsChoice || checkoutNeedsRecovery" @click="reorder(order)">Order again</button>
          </div>
          <OrderDeliveryConfirmation :order="order" :confirm="confirmDelivery" />
        </article>
      </div>
      <div v-else :class="cardClass" class="mt-6 text-center text-note">No orders yet. Your first order will appear here.</div>
      </div>
    </section>

    <section v-else class="mx-auto max-w-3xl">
      <h2 v-if="SHOP_STAGING" class="farm-title text-3xl sm:text-4xl text-ink">
        {{ telegramLinked ? 'Staging Telegram linked' : 'Connect staging Telegram' }}
      </h2>
      <h2 v-else class="farm-title text-3xl sm:text-4xl text-ink">
        {{ telegramLinked && whatsappLinked
          ? 'Telegram and WhatsApp linked'
          : telegramLinked
            ? 'Telegram linked'
            : whatsappLinked
              ? 'WhatsApp linked'
              : 'Connect Telegram or WhatsApp' }}
      </h2>
      <p class="mt-3 leading-7 text-note">
        <template v-if="SHOP_STAGING">Open a private chat with your dedicated staging Telegram bot. Then create a code and send</template>
        <template v-else>Website orders only appear in chat after you link. Create a code, open the Trovara customer bot on Telegram or WhatsApp, and send</template>
        <code class="rounded-sm bg-muted px-1.5 py-0.5 text-sm font-semibold text-ink">link YOURCODE</code>.
      </p>
      <div v-if="account" :class="cardClass" class="mt-6">
        <div v-if="hasLinkedChannels" class="rounded-sm border border-leaf/30 bg-muted p-5" role="status">
          <p class="text-lg font-semibold text-ink">
            <template v-if="telegramLinked && whatsappLinked">Telegram and WhatsApp are linked to this shop account.</template>
            <template v-else-if="telegramLinked">Telegram is linked to this shop account.</template>
            <template v-else-if="whatsappLinked">WhatsApp is linked to this shop account.</template>
            <template v-else>A chat channel is linked to this shop account.</template>
          </p>
        </div>
        <div v-if="!hasLinkedChannels || showLinkForm || linkCode" class="mt-6">
          <button v-if="!linkCode" type="button" class="rounded-sm bg-action px-5 py-3 text-sm font-bold text-white" :disabled="busy" @click="createLinkCode">
            {{ busy ? 'Creating…' : 'Create a secure link code' }}
          </button>
          <div v-else class="rounded-sm bg-paper p-6">
            <p class="text-xs font-bold uppercase tracking-wider text-note">
              {{ SHOP_STAGING ? 'Send this exact message to your staging Telegram bot' : 'Send this exact message to the Trovara customer bot' }}
            </p>
            <div class="mt-3 flex flex-wrap items-center justify-between gap-4">
              <code class="text-xl font-semibold text-leaf">link {{ linkCode }}</code>
              <button type="button" class="rounded-sm bg-muted px-4 py-2 text-sm font-bold" @click="copyLinkCommand">Copy</button>
            </div>
            <p class="mt-3 text-xs text-note">Expires {{ new Date(linkExpiry).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }} and works once.</p>
            <div class="mt-5 flex flex-wrap gap-3">
              <a v-if="TELEGRAM_ORDER_URL" :href="TELEGRAM_ORDER_URL" target="_blank" rel="noopener" class="rounded-sm bg-action px-4 py-3 text-sm font-bold text-white">Open Telegram</a>
              <a v-if="!SHOP_STAGING" :href="buildWhatsAppLink(`link ${linkCode}`)" target="_blank" rel="noopener" class="rounded-sm bg-action px-4 py-3 text-sm font-bold text-white">Open WhatsApp</a>
              <button type="button" class="rounded-sm bg-muted px-4 py-3 text-sm font-bold" :disabled="busy" @click="checkLinkStatus">
                {{ busy ? 'Checking…' : "I've sent it. Check status" }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div v-else :class="cardClass" class="mt-6 text-note">Create an account or sign in below before linking a chat.</div>
    </section>

    <section id="shop-account" class="mx-auto mt-16 max-w-3xl">
      <div
        v-if="authError || authNotice"
        class="mb-6 rounded-sm border px-5 py-4 text-sm font-semibold"
        :class="authError ? 'border-error/35 bg-error/10 text-error' : 'border-leaf/30 bg-muted text-leaf'"
        role="alert"
      >
        {{ authError || authNotice }}
      </div>
      <template v-if="account">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Signed in</p>
            <h2 class="mt-1 farm-title text-3xl sm:text-4xl text-ink">{{ account.name }}</h2>
            <p class="mt-1 text-sm text-note">{{ account.email }}</p>
          </div>
          <button type="button" class="rounded-sm border border-field px-4 py-3 text-sm font-bold" :disabled="busy || loading" @click="logout">Sign out</button>
        </div>
      </template>
      <template v-else-if="authMode === 'forgot'">
        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-leaf">Reset password</p>
            <h2 class="mt-1 farm-title text-3xl sm:text-4xl text-ink">Forgot your password?</h2>
          </div>
          <button type="button" class="min-h-11 text-sm font-bold text-leaf" @click="setAuthMode('login')">Back to sign in</button>
        </div>
        <form class="mt-6 grid gap-4" @submit.prevent="submitForgotPassword">
          <label class="text-sm font-bold text-ink">Email<input v-model="authForm.email" required type="email" autocomplete="email" :class="fieldClass" /></label>
          <button type="submit" class="rounded-sm bg-action py-3 text-sm font-bold text-white" :disabled="busy">{{ busy ? 'Sending…' : 'Send reset link' }}</button>
        </form>
      </template>
      <template v-else>
        <h2 id="shop-account-heading" class="mt-1 farm-title text-3xl sm:text-4xl text-ink" tabindex="-1">{{ authMode === 'login' ? 'Sign in to Trovara Shop' : 'Create your account' }}</h2>
        <div v-if="needsVerification" class="mt-5 rounded-sm border border-leaf/30 bg-muted p-5">
          <p class="text-sm font-bold text-leaf">Email verification required</p>
          <p class="mt-2 text-sm leading-6 text-note">Check your inbox for a verification link. If you didn't receive it, enter your email and we'll send it again.</p>
          <button type="button" class="mt-4 rounded-sm bg-action px-4 py-2 text-sm font-bold text-white" :disabled="busy || !authForm.email" @click="resendVerification">
            {{ busy ? 'Sending…' : 'Resend verification' }}
          </button>
        </div>
        <form class="mt-6 grid gap-4 sm:grid-cols-2" @submit.prevent="submitAuth">
          <label v-if="authMode === 'register'" class="text-sm font-bold text-ink">Name<input v-model="authForm.name" required minlength="2" autocomplete="name" :class="fieldClass" /></label>
          <label class="text-sm font-bold text-ink">Email<input v-model="authForm.email" required type="email" autocomplete="email" :class="fieldClass" /></label>
          <label v-if="authMode === 'register'" class="text-sm font-bold text-ink">Phone <span class="font-normal text-note">(optional)</span><input v-model="authForm.phone" type="tel" autocomplete="tel" :class="fieldClass" /></label>
          <label class="text-sm font-bold text-ink">Password<input v-model="authForm.password" required type="password" minlength="8" :autocomplete="authMode === 'register' ? 'new-password' : 'current-password'" :class="fieldClass" /></label>
          <button type="submit" class="rounded-sm bg-action py-3 text-sm font-bold text-white sm:col-span-2" :disabled="busy || loading">
            {{ busy ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account' }}
          </button>
        </form>
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" class="font-bold text-leaf hover:underline" @click="setAuthMode('forgot')">Forgot password?</button>
          <p class="text-note">
            <button type="button" class="font-semibold text-leaf hover:underline" @click="setAuthMode(authMode === 'login' ? 'register' : 'login')">
              {{ authMode === 'login' ? 'Create an account' : 'I have an account' }}
            </button>
          </p>
        </div>
      </template>
    </section>

    <Teleport :to="cartTarget || 'body'" :disabled="!cartTarget">
      <button
        v-if="!loading && (products.length || cartNeedsReview)"
        ref="cartButton"
        type="button"
        class="inline-flex min-h-11 items-center gap-1.5 rounded-sm bg-action px-2.5 text-sm font-semibold text-white hover:bg-action-hover max-[360px]:px-1.5 sm:gap-2 sm:px-4"
        aria-controls="shop-cart"
        aria-haspopup="dialog"
        :aria-expanded="cartOpen"
        :aria-label="`${cartNeedsReview ? 'Review cart' : 'Cart'}, ${cartCountLabel}`"
        @click="openCart"
      >
        <svg class="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 3h3l2.4 12h12l2-8H6" />
          <circle cx="9" cy="20" r="1" />
          <circle cx="18" cy="20" r="1" />
        </svg>
        <span class="hidden md:inline">{{ cartNeedsReview ? 'Review cart' : 'Cart' }}</span>
        <span v-if="cartNeedsReview" aria-hidden="true" class="md:hidden">!</span>
        <span v-else class="tabular-nums" aria-hidden="true">{{ cartCount }}</span>
      </button>
    </Teleport>
    <p v-if="!cartOpen" class="sr-only" role="status">Cart: {{ cartCountLabel }}</p>

    <dialog
      id="shop-cart"
      ref="cartDrawer"
      aria-labelledby="shop-cart-title"
      class="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-hidden border-l border-rule bg-surface text-ink shadow-lg backdrop:bg-black/60"
      @cancel.prevent="closeCart()"
      @click.self="closeCart()"
    >
      <div v-if="cartOpen" class="flex h-full min-h-0 flex-col">
        <header class="flex shrink-0 items-center justify-between gap-4 border-b border-rule px-5 py-4">
          <div>
            <h2 id="shop-cart-title" tabindex="-1" class="farm-title text-3xl">Your cart</h2>
            <p class="mt-1 text-sm text-note" role="status">{{ cartCountLabel }}</p>
          </div>
          <button type="button" class="grid size-11 place-items-center rounded-sm border border-field text-xl hover:bg-muted" aria-label="Close cart" @click="closeCart()">×</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          <div v-if="familyBasketActive" class="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-rule pb-2">
            <p class="text-sm font-bold">Family Basket</p>
            <button
              type="button"
              class="min-h-11 px-1 text-sm font-semibold text-note underline hover:text-ink disabled:opacity-40"
              :disabled="basketNeedsChoice"
              @click="removeFamilyBasket"
            >Remove Family Basket</button>
          </div>
          <ul v-if="cartLines.length" aria-label="Cart items" class="divide-y divide-rule">
            <li v-for="line in cartLines" :key="line.product.id" class="py-4 text-sm">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h3 class="font-bold">{{ line.product.name }}</h3>
                  <p class="mt-1 text-note">{{ formatShopPrice(line.product.priceKobo, line.product.currency) }} per {{ line.product.unit }}</p>
                  <p v-if="line.quantity > quantityLimit(line.product)" class="mt-1 text-sm font-bold text-error">
                    {{ availabilityLabel(line.product) }}
                  </p>
                </div>
                <p class="shrink-0 font-bold">{{ formatShopPrice(line.product.priceKobo * line.quantity, line.product.currency) }}</p>
              </div>
              <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div class="inline-flex items-center rounded-sm border border-field">
                  <button
                    type="button"
                    class="size-11 text-xl hover:bg-muted disabled:opacity-40"
                    :aria-label="`Decrease ${line.product.name} quantity`"
                    :disabled="basketNeedsChoice || line.quantity <= minimumQuantity(line.product.id)"
                    @click="setCartQuantity(line.product.id, line.quantity - 1)"
                  >−</button>
                  <span class="min-w-20 px-1 text-center font-semibold tabular-nums">{{ line.quantity }} {{ line.product.unit }}</span>
                  <button
                    type="button"
                    class="size-11 text-xl hover:bg-muted disabled:opacity-40"
                    :aria-label="`Increase ${line.product.name} quantity`"
                    :disabled="basketNeedsChoice || line.quantity >= quantityLimit(line.product)"
                    @click="setCartQuantity(line.product.id, line.quantity + 1)"
                  >+</button>
                </div>
                <span v-if="minimumQuantity(line.product.id)" class="text-xs text-note">Standard Family Basket item</span>
                <button
                  v-else
                  type="button"
                  class="min-h-11 px-2 text-sm font-semibold text-note underline hover:text-ink disabled:opacity-40"
                  :aria-label="`Remove ${line.product.name} from cart`"
                  :disabled="basketNeedsChoice"
                  @click="setCartQuantity(line.product.id, 0)"
                >Remove</button>
              </div>
            </li>
          </ul>
          <p v-else class="my-4 rounded-sm bg-paper p-5 text-sm leading-6 text-note">Your cart is empty.</p>
          <p v-if="account && hasLinkedChannels && cartLines.length && !basketNeedsChoice && !basketSyncError" class="mt-3 text-xs leading-5 text-note">
            {{ SHOP_STAGING ? 'Your linked staging Telegram bot can use the basket saved to your account.' : 'Your linked WhatsApp or Telegram bot can use the basket saved to your account.' }}
          </p>
          <p v-if="basketAvailabilityNotice" role="status" class="mt-3 text-sm leading-5 text-note">
            Some items from your basket are currently unavailable. Review the items shown before checkout.
          </p>
          <div v-if="basketNeedsChoice || basketSyncError" class="mt-4 rounded-sm border border-field p-4 text-sm leading-6">
            <p v-if="restoringBasket" role="status">Checking your saved basket…</p>
            <template v-else-if="savedAccountBasket">
              <p>You have a different basket saved to your account ({{ savedAccountBasket.items.reduce((total, item) => total + item.quantity, 0) }} items). Choose which basket to continue with.</p>
              <div class="mt-2 flex flex-wrap gap-x-4">
                <button type="button" class="min-h-11 font-bold text-leaf underline disabled:opacity-50" :disabled="!cartCount" @click="useGuestBasket">Use this device’s basket</button>
                <button type="button" class="min-h-11 font-bold text-leaf underline" @click="useSavedAccountBasket">Use saved account basket</button>
              </div>
            </template>
            <template v-else-if="basketRestoreError">
              <p role="alert">We couldn’t check your saved account basket.</p>
              <button type="button" class="min-h-11 font-bold text-leaf underline" @click="restoreAccountBasket">Try again</button>
            </template>
            <template v-else-if="guestBasketNeedsReview">
              <button type="button" class="min-h-11 font-bold text-leaf underline" @click="useGuestBasket">
                {{ cartCount ? 'Keep available items' : 'Start a new basket' }}
              </button>
            </template>
            <template v-else>
              <p role="alert">We couldn’t save your basket to your account.</p>
              <button type="button" class="min-h-11 font-bold text-leaf underline" :disabled="familyBasketNeedsReview" @click="syncBasket">Retry saving basket</button>
            </template>
          </div>
          <div v-if="familyBasketNeedsReview && !basketNeedsChoice" id="family-basket-review" tabindex="-1" class="mt-5 rounded-sm border border-rule bg-muted p-4 text-sm leading-6">
            <template v-if="familyBasketProducts.length">
              <p>The standard Family Basket contents have changed. Check the new quantities before checkout.</p>
              <button type="button" class="mt-2 min-h-11 font-bold text-leaf underline" @click="buildFamilyBasket">Update Family Basket</button>
            </template>
            <template v-else>
              <p>The Family Basket is temporarily unavailable. You can keep the individual products still available in your basket.</p>
              <button type="button" class="mt-2 min-h-11 font-bold text-leaf underline" @click="keepIndividualProducts">Keep individual products</button>
            </template>
          </div>
          <div v-if="!SHOP_STAGING" class="mt-5 border-t border-rule pt-4 pb-2">
            <p class="text-xs font-bold text-note">Questions about your order?</p>
            <div class="mt-2 grid gap-2" :class="TELEGRAM_ORDER_URL ? 'grid-cols-2' : 'grid-cols-1'">
              <a :href="buildWhatsAppLink(products.length ? 'Hi Trovara Farm, I would like help with products currently in the farm shop.' : 'Hi Trovara Farm, I would like waitlist updates and to prepare a shop account before harvest checkout opens.')" target="_blank" rel="noopener" class="rounded-sm border border-field px-3 py-3 text-center text-sm font-semibold hover:bg-muted">WhatsApp</a>
              <a v-if="TELEGRAM_ORDER_URL" :href="TELEGRAM_ORDER_URL" target="_blank" rel="noopener" class="rounded-sm border border-field px-3 py-3 text-center text-sm font-semibold hover:bg-muted">Telegram</a>
            </div>
          </div>
        </div>
        <footer class="shrink-0 border-t border-rule px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div class="flex items-baseline justify-between gap-4">
            <span class="font-bold">Subtotal</span>
            <strong class="text-xl text-leaf">{{ cartTotalKobo > 0 ? formatCheckoutMoney(cartTotalKobo) : formatShopPrice(cartTotalKobo) }}</strong>
          </div>
          <p v-if="cartStockShort" role="alert" class="mt-2 text-sm text-error">Stock has changed. Reduce or remove items above the available quantity before checkout.</p>
          <p v-else-if="cartCount" class="mt-1 text-xs text-note">Delivery calculated at checkout.</p>
          <button type="button" class="mt-4 min-h-11 w-full rounded-sm bg-action px-4 text-sm font-bold text-white hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50" :disabled="!cartCount || cartStockShort || familyBasketNeedsReview || basketNeedsChoice || checkoutNeedsRecovery" @click="checkoutFromCart">Continue to checkout</button>
        </footer>
      </div>
    </dialog>

    <div v-if="showCheckout" role="dialog" aria-modal="true" aria-labelledby="checkout-review-title" class="fixed inset-0 z-80 grid place-items-center overflow-y-auto bg-black/70 p-4" @click.self="closeCheckout" @keydown="checkoutKeydown">
      <form ref="checkoutDialog" class="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-sm border border-rule bg-surface p-5 shadow-lg sm:p-8" @submit.prevent="submitCheckout">
        <div class="flex items-start justify-between gap-4">
          <h2 id="checkout-review-title" tabindex="-1" class="mt-1 farm-title text-3xl sm:text-4xl text-ink">{{ checkoutNeedsRecovery ? 'Check previous checkout' : checkoutQuote ? 'Review your order' : 'Complete your order' }}</h2>
          <button type="button" class="grid h-11 w-11 shrink-0 place-items-center rounded-sm border border-field disabled:opacity-50" aria-label="Close checkout" :disabled="busy" @click="closeCheckout">×</button>
        </div>
        <p v-if="checkoutNeedsRecovery" role="status" class="mt-4 text-sm leading-6 text-note">
          {{ checkoutRecoveryMessage || 'Check the order status before trying to place this checkout again.' }}
        </p>
        <template v-else-if="checkoutQuote && reviewedOrder">
          <div class="mt-5 rounded-sm border border-field p-4 text-sm leading-6">
            <p class="font-bold text-ink">{{ checkoutQuote.deliveryAreaLabel }} · {{ checkoutQuote.deliverySlotLabel }}</p>
            <p>{{ formatDeliveryDate(checkoutQuote.deliveryDate) }} · {{ checkoutQuote.deliveryStartTime.slice(0, 5) }}–{{ checkoutQuote.deliveryEndTime.slice(0, 5) }} WAT</p>
            <p class="break-words text-note">{{ reviewedOrder.address }}</p>
          </div>
          <ul class="mt-5 divide-y divide-rule text-sm" aria-label="Basket items">
            <li v-for="line in checkoutQuote.items" :key="line.productId" class="flex justify-between gap-4 py-2">
              <span>
                <span class="font-bold text-ink">{{ line.name }}</span>
                <span class="block text-note">{{ line.quantity }} {{ line.unit }} × {{ formatCheckoutMoney(line.unitPriceKobo) }}</span>
              </span>
              <span>{{ formatCheckoutMoney(line.lineTotalKobo) }}</span>
            </li>
          </ul>
          <dl class="mt-4 space-y-2 border-t border-rule pt-4 text-sm">
            <div class="flex justify-between gap-4"><dt>Products</dt><dd>{{ formatCheckoutMoney(checkoutQuote.subtotalKobo) }}</dd></div>
            <div class="flex justify-between gap-4"><dt>Delivery fee</dt><dd>{{ formatCheckoutMoney(checkoutQuote.deliveryFeeKobo) }}</dd></div>
            <div v-if="checkoutQuote.creditApplied" class="flex justify-between gap-4">
              <dt>Trovara Credits applied ({{ checkoutQuote.creditApplied.credits.toLocaleString('en-NG') }})</dt>
              <dd class="shrink-0">−{{ formatCheckoutMoney(checkoutQuote.creditApplied.kobo) }}</dd>
            </div>
            <div v-if="reviewedOrder.paymentMethod === 'bank_transfer'" class="flex flex-wrap justify-between gap-2"><dt>Payment</dt><dd>Bank transfer</dd></div>
            <div class="flex justify-between gap-4 text-base font-semibold text-leaf"><dt>Total to pay</dt><dd>{{ formatCheckoutMoney(checkoutQuote.totalKobo) }}</dd></div>
          </dl>
          <p v-if="reviewedOrder.useCredits && !checkoutQuote.creditApplied" class="mt-3 text-sm text-note">No Trovara Credits could be applied to this order.</p>
          <p v-if="reviewedOrder.recurrenceFrequency" class="mt-4 text-sm leading-6 text-note">Your {{ reviewedOrder.recurrenceFrequency }} basket will use these items and this delivery schedule.</p>
          <button type="button" class="mt-4 min-h-11 font-bold text-leaf underline disabled:opacity-50" :disabled="busy" @click="backToDeliveryDetails">Edit delivery details</button>
        </template>
        <fieldset v-else class="min-w-0" :disabled="busy || loading || refreshingCatalog">
        <label class="mt-6 block text-sm font-bold text-ink">Delivery address<textarea v-model="checkoutForm.address" autocomplete="street-address" required minlength="5" maxlength="500" rows="4" :class="fieldClass" class="py-3" /></label>
        <label class="mt-4 block text-sm font-bold text-ink">Delivery phone <span class="font-normal text-note">(optional)</span><input v-model="checkoutForm.phone" autocomplete="tel" type="tel" minlength="7" maxlength="30" :class="fieldClass" /></label>
        <div v-if="checkoutPilot?.enabled" class="mt-4">
          <label class="block text-sm font-bold text-ink">
            Delivery area
            <select v-model="checkoutForm.deliveryAreaId" required @change="changeCheckoutArea" :class="fieldClass">
              <option value="" disabled>Choose your delivery area</option>
              <option v-for="area in checkoutPilot.areas" :key="area.id" :value="area.id">
                {{ area.location && area.state ? `${area.location}, ${area.state}` : area.label }}
              </option>
            </select>
          </label>
          <div role="status">
            <p v-if="deliveryFeeEstimateKobo !== null" class="mt-2 text-sm text-note">
              Estimated delivery fee <strong class="text-ink">{{ formatCheckoutMoney(deliveryFeeEstimateKobo) }}</strong>
            </p>
          </div>
        </div>
        <div v-if="checkoutDeliverySlots.length" class="mt-4 grid min-w-0 grid-cols-1 gap-4">
          <label class="block text-sm font-bold text-ink">
            Delivery window
            <!-- A native picker keeps keyboard and mobile controls. Its visible value can wrap. -->
            <span class="delivery-picker shop-field">
              <span aria-hidden="true">
                <template v-if="checkoutDeliverySlot">{{ deliveryWindowText(checkoutDeliverySlot) }}</template>
                <template v-else>Select a delivery window</template>
              </span>
              <select
                v-model="checkoutForm.deliverySlotId"
                required
                @change="selectDeliverySlot(checkoutForm.deliverySlotId)"
              >
                <option value="" disabled>Select a delivery window</option>
                <option v-for="slot in checkoutDeliverySlots" :key="slot.id" :value="slot.id">
                  {{ deliveryWindowText(slot) }}
                </option>
              </select>
            </span>
          </label>
          <label class="block text-sm font-bold text-ink">
            Delivery date
            <input v-model="checkoutForm.deliveryDate" required type="date" :step="checkoutDeliverySlot?.nextDeliveryDate ? 7 : undefined" :min="checkoutDeliverySlot?.nextDeliveryDate ?? undefined" :class="fieldClass" />
          </label>
        </div>
        <p v-if="checkoutAreaMissing && !checkoutError" class="mt-4 text-sm leading-6 text-note">
          Online checkout is temporarily unavailable. Check availability and try again.
        </p>
        <p v-else-if="checkoutArea && !checkoutDeliverySlots.length && !checkoutError" class="mt-4 text-sm leading-6 text-note">
          No delivery windows are open for this area. Choose another area or check again later.
        </p>
        <p v-else-if="checkoutWindowMissing && !checkoutError" class="mt-4 text-sm leading-6 text-note">
          Check the current delivery windows and choose a date before placing your order.
        </p>
        <p v-if="checkoutForm.recurringOrderId" class="mt-4 font-bold text-ink">
          Your {{ checkoutForm.recurrenceFrequency }} basket
        </p>
        <label v-else class="mt-4 block text-sm font-bold text-ink">
          Repeat this basket <span class="font-normal text-note">(optional)</span>
          <select v-model="checkoutForm.recurrenceFrequency" :class="fieldClass">
            <option value="">One-time order</option>
            <option value="weekly">Every week</option>
            <option value="fortnightly">Every 2 weeks</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
        <p v-if="checkoutForm.recurrenceFrequency" class="mt-3 rounded-sm border border-rule bg-muted p-4 text-xs leading-5 text-note">
          Manage repeats in My orders. You review and pay each time. Stock and delivery availability are checked at checkout.
        </p>
        <div v-if="checkoutCreditRedemptionEnabled" class="mt-4 rounded-sm border border-rule p-4 text-sm">
          <label v-if="checkoutCreditsAvailable" class="flex items-start gap-3 font-bold text-ink">
            <input v-model="checkoutForm.useCredits" type="checkbox" aria-describedby="checkout-credits-help" class="mt-1 accent-action" />
            Use Trovara Credits for this order
          </label>
          <p v-if="checkoutCreditsAvailable" id="checkout-credits-help" class="mt-2 text-note">
            {{ credits?.balance.toLocaleString('en-NG') }} available.
            <span v-if="credits?.redemption">1 Trovara Credit = {{ formatCheckoutMoney(credits.redemption.koboPerCredit) }}.</span>
            Review the discount and total before you pay.
          </p>
          <p v-else class="text-note">You have no Trovara Credits available for this order.</p>
        </div>
        <fieldset v-if="canTransfer" class="mt-5 min-w-0 text-sm">
          <legend class="font-semibold">How would you like to pay?</legend>
          <label v-if="!bankOnly" class="flex min-h-11 items-center gap-3">
            <input v-model="useTransfer" type="radio" name="payment-method" :value="false" />
            {{ paymentMethods?.paystack ? 'Paystack checkout' : 'Pay on delivery' }}
          </label>
          <label class="flex min-h-11 items-center gap-3">
            <input v-if="!bankOnly" v-model="useTransfer" type="radio" name="payment-method" :value="true" />
            Bank transfer
          </label>
          <p v-if="bankOnly || useTransfer" class="text-note">We’ll show the bank details and order ID after you place the order.</p>
        </fieldset>
        <div v-if="!checkoutPilot?.enabled" class="mt-6 flex items-center justify-between border-t border-rule pt-5">
          <span class="font-bold">Estimated total</span>
          <strong class="text-xl text-leaf">{{ formatShopPrice(cartTotalKobo) }}</strong>
        </div>
        </fieldset>
        <p v-if="checkoutError" role="alert" class="mt-4 rounded-sm border border-error/35 bg-error/10 p-4 text-sm leading-6 text-error">{{ checkoutError }}</p>
        <button v-if="!checkoutNeedsRecovery && (checkoutNeedsRefresh || (!checkoutQuote && (checkoutWindowMissing || checkoutAreaMissing)))" type="button" class="mt-2 min-h-11 font-bold text-leaf underline" :disabled="busy || refreshingCatalog" @click="refreshCatalog">
          {{ refreshingCatalog ? 'Checking…' : 'Check availability' }}
        </button>
        <button v-if="checkoutNeedsRecovery" type="button" class="mt-5 w-full rounded-sm bg-action py-3 text-sm font-bold text-white disabled:opacity-50" :disabled="busy" @click="checkPendingCheckout">
          {{ busy ? 'Checking…' : 'Check order status' }}
        </button>
        <button v-else-if="checkoutQuoteExpired" type="button" class="mt-5 w-full rounded-sm bg-action py-3 text-sm font-bold text-white disabled:opacity-50" :disabled="busy" @click="requestCheckoutQuote">Quote expired · Check current total</button>
        <button v-else type="submit" class="mt-5 w-full rounded-sm bg-action py-3 text-sm font-bold text-white disabled:opacity-50" :disabled="busy || loading || refreshingCatalog || (!checkoutQuote && (checkoutWindowMissing || checkoutAreaMissing)) || familyBasketNeedsReview || basketNeedsChoice">
          {{ busy ? 'Checking…' : checkoutQuote ? reviewedOrder?.paymentMethod === 'bank_transfer' ? 'Place order and see bank details' : 'Place order and pay' : checkoutPilot?.enabled ? 'Review order total' : 'Review payment & place order' }}
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
:global(html:has(#shop-cart[open])) {
  overflow: hidden;
}

.delivery-picker {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .75rem;
  padding-block: .65rem;
}
.delivery-picker::after {
  content: '';
  width: .5rem;
  height: .5rem;
  flex: none;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: translateY(-2px) rotate(45deg);
}
.delivery-picker select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.delivery-picker:focus-within { outline: 2px solid var(--tv-leaf); outline-offset: 3px; }

.shop-intro {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.06fr);
  gap: 2rem;
  padding: clamp(3rem, 5vw, 5rem) 0;
}
.shop-intro h1 { font-size: clamp(3.75rem, 6.7vw, 6.2rem); letter-spacing: -.055em; }
.shop-intro-copy { max-width: 27em; font-size: 1.15rem; line-height: 1.6; margin-top: .75rem; color: var(--tv-note); text-wrap: balance; }
.shop-section-heading h2 + p {
  margin-top: .75rem;
  max-width: 42rem;
  color: var(--tv-note);
  font-size: .9375rem;
  line-height: 1.5;
  text-wrap: balance;
}
.shop-sections {
  display: flex;
  flex-wrap: wrap;
  gap: 0 clamp(1.25rem, 4vw, 3.25rem);
  margin-bottom: clamp(2rem, 4vw, 3.5rem);
  border-block: 1px solid var(--tv-rule);
}
.shop-sections button {
  min-height: 3.75rem;
  font-size: .95rem;
  font-weight: 550;
  color: var(--tv-note);
}
.shop-sections button:hover { color: var(--tv-leaf); }
.shop-sections [aria-pressed="true"] { color: var(--tv-ink); box-shadow: inset 0 -2px var(--tv-leaf); }
#shop-account { padding-top: 2.5rem; border-top: 1px solid var(--tv-rule); }
@media (max-width: 820px) {
  .shop-intro { grid-template-columns: minmax(0, 1fr); padding: 2rem 0; gap: 1.5rem; }
  .shop-intro h1 { font-size: clamp(2.85rem, 13vw, 4.5rem); }
  .shop-intro-copy { font-size: 1rem; }
  .hero-art { width: min(94%, 24rem); margin: auto; }
}
@media (max-width: 540px) {
  .shop-sections { justify-content: space-between; gap: 0 .45rem; }
  .shop-sections button { min-height: 3.25rem; font-size: .8rem; }
  .shop-sections.has-counts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0 1rem; }
}
@media (max-width: 360px) {
  .shop-sections { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0 1rem; }
  .shop-intro .primary { padding-inline: .8rem; }
}
</style>
