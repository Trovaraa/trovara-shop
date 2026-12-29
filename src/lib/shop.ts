/**
 * Shop API on the Accounts host is same-origin `/shop`
 * (Vite/nginx proxy → trovara-api).
 */
const SHOP_API_BASE = (import.meta.env.VITE_SHOP_API_URL || '/shop').replace(/\/+$/, '')

export type ShopAccount = {
  id: string
  email: string
  name: string
  phone: string | null
}

export type ShopProduct = {
  availableQuantity?: number
  id: string
  sku: string
  name: string
  unit: string
  priceKobo: number
  currency: string
  description: string | null
  category: string
  provenance: 'trovara_grown' | 'trovara_sourced'
  familyBasketQuantity: number
}

export type ShopDeliverySlot = {
  id: string
  label: string
  dayOfWeek: number
  startTime: string
  endTime: string
  cutoffHours: number
  nextDeliveryDate?: string | null
  nextOrderCutoffAt?: string | null
  active?: boolean
  sortOrder?: number
}

export type ShopDeliveryArea = {
  deliverySlotIds?: string[]
  id: string
  label: string
  state?: string | null
  location?: string | null
  estimatedDeliveryFeeKobo?: number
}

export type ShopTransfer = {
  bank: string
  accountName: string
  accountNumber: string
  narration: string
  amountKobo: number
}

export type ShopCatalog = {
  availabilityMonths?: Record<string, string>
  paymentMethods?: { bankTransfer: boolean; paystack: boolean }
  deliveryAreas?: ShopDeliveryArea[]
  creditRate?: { koboPerCredit: number; redeemable: boolean }
  products: ShopProduct[]
  deliverySlots: ShopDeliverySlot[]
  deliveryTimeZone?: 'Africa/Lagos'
  familyBasketAvailable?: boolean
  checkoutPilot?: { enabled: boolean; areas: ShopDeliveryArea[] }
  farm: { name: string }
}

export type CheckoutQuoteInput = {
  items: { productId: string; quantity: number }[]
  familyBasketActive: boolean
  deliveryAreaId: string
  deliverySlotId: string
  deliveryDate: string
  recurringOrderId?: string
  useCredits?: boolean
}

export type ShopCheckoutQuote = {
  version: string
  expiresAt: string
  items: {
    productId: string
    name: string
    unit: string
    quantity: number
    unitPriceKobo: number
    lineTotalKobo: number
  }[]
  subtotalKobo: number
  deliveryFeeKobo: number
  creditApplied?: { credits: number; kobo: number; koboPerCredit: number } | null
  totalKobo: number
  currency: 'NGN'
  deliveryAreaId: string
  deliveryAreaLabel: string
  deliverySlotId: string
  deliverySlotLabel: string
  deliveryDate: string
  deliveryStartTime: string
  deliveryEndTime: string
}

export type ShopCheckoutOrderInput = Omit<CheckoutQuoteInput, 'deliveryAreaId' | 'deliverySlotId' | 'deliveryDate'> & {
  address: string
  phone?: string
  deliveryAreaId?: string
  deliverySlotId?: string
  deliveryDate?: string
  recurringOrderUpdatedAt?: string
  recurrenceFrequency?: 'weekly' | 'fortnightly' | 'monthly'
  paymentMethod?: 'bank_transfer' | 'paystack'
  quoteVersion?: string
  idempotencyKey?: string
}

export type ShopCheckoutOrder = {
  transfer?: ShopTransfer
  recurrenceSaved?: boolean
  orderId?: string
  reference: string
  paymentState?: 'ready' | 'pending' | 'paid' | 'not_required' | 'cancelled'
  payment?: { authorizationUrl: string; amountKobo: number }
}

export type ShopRecurringOrder = {
  id: string
  frequency: 'weekly' | 'fortnightly' | 'monthly'
  items: { productId: string; quantity: number }[]
  familyBasketActive?: boolean
  deliverySlotId: string | null
  deliveryLabel: string | null
  deliveryDayOfWeek: number | null
  deliveryStartTime: string | null
  deliveryEndTime: string | null
  address: string
  phone: string | null
  nextCheckoutAt: string
  updatedAt?: string
  deliveryDate?: string | null
  deliverySlotActive?: boolean
  orderCutoffAt?: string
  skipTo?: string
  active: boolean
  createdAt?: string
}

export type RecurringChange =
  | { action: 'skip' }
  | { action: 'edit'; items: ShopRecurringOrder['items'] }
  | { action: 'reschedule'; deliverySlotId: string; deliveryDate: string }

export type ShopDraftBasket = {
  items: { productId: string; quantity: number }[]
  familyBasketActive: boolean
  updatedAt: string | null
}

export type ShopDeliveryReport = {
  recordedAt: string
  items: { orderItemId: string; quantity: number }[]
}

export type ShopDeliveryVerification = {
  dispatch: ShopDeliveryReport | null
  customer: ShopDeliveryReport | null
}

export type ShopOrder = {
  transfer?: ShopTransfer
  id: string
  reference: string
  status: string
  paymentStatus: string
  totalAmount: number
  deliveryFeeKobo?: number | null
  shopCreditDiscountKobo?: number | null
  checkoutTotalKobo?: number | null
  deliveryAreaLabel?: string | null
  currency: string
  source: string
  createdAt: string
  lotCode: string | null
  traceabilityUrl: string | null
  deliveryDate: string | null
  deliverySlotId: string | null
  deliveryLabel: string | null
  deliveryStartTime: string | null
  deliveryEndTime: string | null
  deliveryVerification?: ShopDeliveryVerification
  items: {
    orderItemId?: string
    productId: string | null
    productName: string
    quantity: number
    unit: string
    provenance: 'trovara_grown' | 'trovara_sourced' | null
  }[]
}

export type ShopCredits = {
  balance: number
  redemption?: { koboPerCredit: number }
  referralCode: string
  referralUrl: string
  referralCount: number
  referralPendingCount: number
  referralActivatedCount: number
  welcomeCredits: number
  welcomeCreditAwarded: boolean
  referralCredits: number
  referralRefundWindowDays: number
  transactions: {
    id: string
    amount: number
    eventType: string
    description: string
    createdAt: string
  }[]
}

export type CreditInvitation = {
  name: string
  email: string
  expiresAt: string
}

let csrfToken = ''

export class ShopApiError extends Error {
  status: number
  needsVerification: boolean
  needsSignIn: boolean
  code?: string
  quote?: ShopCheckoutQuote
  orderId?: string
  reference?: string

  constructor(
    message: string, status: number, needsVerification = false, needsSignIn = false,
    code?: string, quote?: ShopCheckoutQuote, orderId?: string, reference?: string,
  ) {
    super(message)
    this.name = 'ShopApiError'
    this.status = status
    this.needsVerification = needsVerification
    this.needsSignIn = needsSignIn
    this.code = code
    this.quote = quote
    this.orderId = orderId
    this.reference = reference
  }
}

function shopCsrfToken(path: string) {
  const url = new URL(`${SHOP_API_BASE}${path}`, window.location.href)
  if (url.origin === window.location.origin) {
    const cookie = document.cookie.split(';').map((entry) => entry.trim())
      .find((entry) => entry.startsWith('trovara_shop_csrf='))
    const value = cookie?.slice('trovara_shop_csrf='.length)
    if (value) return value
  }
  return csrfToken
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (!['GET', 'HEAD'].includes(method)) {
    const token = shopCsrfToken(path)
    if (token) headers.set('X-CSRF-Token', token)
  }
  let response: Response
  try {
    response = await fetch(`${SHOP_API_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  } catch {
    throw new ShopApiError(
      'The connection to account services was interrupted. Check your connection and try again.',
      0,
    )
  }
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string
    code?: string
    quote?: ShopCheckoutQuote
    orderId?: string
    reference?: string
    csrfToken?: string
    needsVerification?: boolean
    needsSignIn?: boolean
  }
  if (data.csrfToken) csrfToken = data.csrfToken
  if (!response.ok) {
    const rawError = data.error
    const message =
      typeof rawError === 'string' && rawError.trim()
        ? rawError
        : 'Something went wrong. Please try again.'
    throw new ShopApiError(
      message,
      response.status,
      data.needsVerification === true,
      data.needsSignIn === true,
      typeof data.code === 'string' ? data.code : undefined,
      data.quote,
      typeof data.orderId === 'string' ? data.orderId : undefined,
      typeof data.reference === 'string' ? data.reference : undefined,
    )
  }
  return data
}

export const shopApi = {
  session: () => request<{ csrfToken: string; account: ShopAccount | null }>('/session'),
  catalog: () => request<ShopCatalog>('/catalog', { cache: 'no-store' }),
  suggestCrop: (body: { crop: string; email?: string }) =>
    request<{ ok: boolean }>('/crop-suggestions', { method: 'POST', body: JSON.stringify(body) }),
  register: (body: { name: string; email: string; phone?: string; password: string }) =>
    request<{ message: string }>('/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ account: ShopAccount; csrfToken: string; needsVerification?: boolean }>('/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => request<{ ok: boolean }>('/logout', { method: 'POST' }),
  me: () => request<{ account: ShopAccount; channels: { channel: string; name: string | null }[] }>('/me'),
  orders: () => request<{ orders: ShopOrder[] }>('/orders'),
  confirmDelivery: (id: string) =>
    request<{ deliveryVerification: ShopDeliveryVerification }>(`/orders/${encodeURIComponent(id)}/delivery-receipt`, {
      method: 'POST',
      body: JSON.stringify({ confirmed: true }),
    }),
  recurringOrders: () => request<{ recurringOrders: ShopRecurringOrder[] }>('/recurring-orders', { cache: 'no-store' }),
  updateRecurringOrder: (plan: ShopRecurringOrder, change: RecurringChange) =>
    request<{ plan: ShopRecurringOrder }>(`/recurring-orders/${encodeURIComponent(plan.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...change, updatedAt: plan.updatedAt, nextCheckoutAt: plan.nextCheckoutAt }),
    }),
  basket: () => request<{ basket: ShopDraftBasket }>('/basket'),
  saveBasket: (body: Pick<ShopDraftBasket, 'items' | 'familyBasketActive'>) =>
    request<{ basket: ShopDraftBasket }>('/basket', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  cancelRecurringOrder: (id: string) =>
    request<{ ok: boolean }>(`/recurring-orders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  linkCode: () =>
    request<{ code: string; expiresAt: string; instruction: string }>('/link-code', { method: 'POST' }),
  quoteCheckout: (body: CheckoutQuoteInput) =>
    request<{ quote: ShopCheckoutQuote }>('/checkout/quote', { method: 'POST', body: JSON.stringify(body) }),
  placeOrder: (body: ShopCheckoutOrderInput) =>
    request<ShopCheckoutOrder>('/orders', { method: 'POST', body: JSON.stringify(body) }),
  resumeCheckout: (attempt: { idempotencyKey: string } | { orderId: string }) =>
    request<ShopCheckoutOrder>('/orders/resume', {
      method: 'POST',
      body: JSON.stringify(attempt),
    }),
  forgotPassword: (body: { email: string }) =>
    request<{ message: string }>('/forgot-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resetPassword: (body: { token: string; newPassword: string }) =>
    request<{ message: string }>('/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  verifyEmail: (body: { token: string }) =>
    request<{ message: string }>('/verify-email', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resendVerification: (body: { email: string }) =>
    request<{ message: string }>('/resend-verification', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  creditInvitation: (token: string) =>
    request<{ invitation: CreditInvitation }>(
      `/credits/invitation?token=${encodeURIComponent(token)}`,
    ),
  claimCredits: (body: { token: string; password: string }) =>
    request<{ account: ShopAccount; csrfToken: string; credits: ShopCredits }>(
      '/credits/claim',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  credits: () => request<{ credits: ShopCredits }>('/credits'),
}

export function isAllowedPaystackCheckoutUrl(value: string | undefined): boolean {
  if (!value) return false
  try {
    const parsed = new URL(value)
    // Keep aligned with the OS API: only the documented hosted checkout origin.
    return parsed.origin === 'https://checkout.paystack.com' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function formatShopPrice(priceKobo: number, currency = 'NGN'): string {
  if (priceKobo <= 0) return 'Price on request'
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(
    priceKobo / 100,
  )
}
