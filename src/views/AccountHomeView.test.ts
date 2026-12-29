import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shopApi, ShopApiError, isAllowedPaystackCheckoutUrl, type ShopCheckoutQuote, type ShopDeliveryArea, type ShopOrder, type ShopRecurringOrder } from '@/lib/shop'
import { FARM_PRODUCTS_URL } from '@/lib/farm'
import { readGuestBasket } from '@/lib/guest-basket'
import { checkoutAttemptSlot, readCheckoutAttempt, readCheckoutOrder } from '@/lib/checkout-attempt'
import AccountHomeView from './AccountHomeView.vue'

vi.mock('@/lib/shop', () => {
  class ShopApiError extends Error {
    constructor(
      message: string,
      readonly status = 0,
      readonly needsVerification = false,
      readonly needsSignIn = false,
      readonly code?: string,
      readonly quote?: ShopCheckoutQuote,
      readonly orderId?: string,
      readonly reference?: string,
    ) {
      super(message)
    }
  }

  return {
    ShopApiError,
    formatShopPrice: () => 'Price on request',
    isAllowedPaystackCheckoutUrl: vi.fn(() => false),
    shopApi: {
      session: vi.fn().mockResolvedValue({
        csrfToken: 'test-csrf',
        account: {
          id: 'account-1',
          email: 'legacy@example.com',
          name: 'Legacy customer',
          phone: null,
        },
      }),
      catalog: vi.fn().mockResolvedValue({
        farm: { name: 'Trovara Farm' },
        deliverySlots: [
          {
            id: 'slot-1',
            label: 'Saturday morning',
            dayOfWeek: 6,
            startTime: '09:00',
            endTime: '12:00',
            cutoffHours: 24,
          },
        ],
        products: [
          {
            id: 'plantain-1',
            sku: 'PLT-001',
            name: 'Plantain',
            unit: 'kg',
            priceKobo: 250_000,
            currency: 'NGN',
            description: 'Fresh from Trovara Farm.',
            category: 'Fresh from Trovara',
            provenance: 'trovara_grown',
            familyBasketQuantity: 2,
          },
          {
            id: 'tomato-1',
            sku: 'TOM-001',
            name: 'Tomatoes',
            unit: 'kg',
            priceKobo: 180_000,
            currency: 'NGN',
            description: 'Supplied by a trusted farmer.',
            category: 'Trovara Sourced',
            provenance: 'trovara_sourced',
            familyBasketQuantity: 1,
          },
        ],
      }),
      orders: vi.fn().mockResolvedValue({ orders: [] }),
      recurringOrders: vi.fn().mockResolvedValue({ recurringOrders: [] }),
      updateRecurringOrder: vi.fn(),
      cancelRecurringOrder: vi.fn(),
      suggestCrop: vi.fn(),
      confirmDelivery: vi.fn(),
      login: vi.fn(),
      logout: vi.fn().mockResolvedValue({}),
      placeOrder: vi.fn().mockResolvedValue({ reference: 'TEST-ORDER' }),
      quoteCheckout: vi.fn(),
      resumeCheckout: vi.fn(),
      me: vi.fn().mockResolvedValue({ account: {}, channels: [] }),
      linkCode: vi.fn().mockResolvedValue({
        code: 'ABC123',
        expiresAt: '2099-01-01T12:00:00.000Z',
      }),
      basket: vi.fn().mockResolvedValue({
        basket: { items: [], familyBasketActive: false, updatedAt: null },
      }),
      saveBasket: vi.fn().mockResolvedValue({
        basket: { items: [], familyBasketActive: false, updatedAt: null },
      }),
      credits: vi.fn().mockResolvedValue({
        credits: {
          balance: 0,
          referralCode: 'TRVTEST',
          referralUrl: 'https://trovara.farm/survey?ref=TRVTEST',
          referralCount: 1,
          referralPendingCount: 1,
          referralActivatedCount: 0,
          welcomeCredits: 2_000,
          welcomeCreditAwarded: false,
          referralCredits: 1_000,
          referralRefundWindowDays: 2,
          transactions: [],
        },
      }),
    },
  }
})

async function mountShop(attachTo?: HTMLElement) {
  const view = mount(AccountHomeView, { attachTo })
  await vi.waitFor(() => expect(view.text()).not.toContain('Loading the shop'))
  await flushPromises()
  return view
}

async function openCart(view: ReturnType<typeof mount>) {
  const trigger = view.get('button[aria-controls="shop-cart"]')
  if (trigger.attributes('aria-expanded') !== 'true') await trigger.trigger('click')
  return view.get<HTMLDialogElement>('#shop-cart')
}

async function closeCart(view: ReturnType<typeof mount>) {
  await view.get('#shop-cart [aria-label="Close cart"]').trigger('click')
}

async function startCheckout(view: ReturnType<typeof mount>) {
  const cart = await openCart(view)
  await cart.findAll('button').find((button) => button.text() === 'Continue to checkout')!.trigger('click')
}

describe('crop suggestions', () => {
  it('lets a guest submit a crop from the empty catalogue and shows confirmation', async () => {
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'guest-csrf', account: null })
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({ farm: { name: 'Trovara Farm' }, deliverySlots: [], products: [] })
    vi.mocked(shopApi.suggestCrop).mockReset().mockResolvedValueOnce({ ok: true })
    const view = await mountShop()
    try {
      const form = view.get('form[aria-labelledby="crop-suggestion-title"]')
      expect(form.find('input[type="checkbox"]').exists()).toBe(false)
      await form.get('input:not([type])').setValue('  Green   okra  ')
      await form.get('input[type="email"]').setValue('guest@example.com')
      await form.trigger('submit')
      await flushPromises()
      expect(shopApi.suggestCrop).toHaveBeenCalledExactlyOnceWith({ crop: 'Green okra', email: 'guest@example.com' })
      expect(form.get('[role="status"]').text()).toBe('Thanks. Your crop suggestion was received.')
      expect(form.get<HTMLInputElement>('input[type="email"]').element.value).toBe('')
    } finally {
      view.unmount()
    }
  })

  it('prefills the signed-in email, sends only the crop, and preserves it when submission fails', async () => {
    vi.mocked(shopApi.suggestCrop).mockReset().mockRejectedValueOnce(new ShopApiError('Please try again in a minute.', 429))
    const view = await mountShop()
    try {
      const form = view.get('form[aria-labelledby="crop-suggestion-title"]')
      const email = form.get<HTMLInputElement>('input[type="email"]')
      expect(email.element.value).toBe('legacy@example.com')
      expect(email.element.readOnly).toBe(true)
      const crop = form.get<HTMLInputElement>('input:not([type])')
      await crop.setValue('Okra')
      await form.trigger('submit')
      await flushPromises()
      expect(shopApi.suggestCrop).toHaveBeenCalledExactlyOnceWith({ crop: 'Okra' })
      expect(form.get('[role="alert"]').text()).toBe('Please try again in a minute.')
      expect(crop.element.value).toBe('Okra')
    } finally {
      view.unmount()
    }
  })
})

describe('Shop cart', () => {
  it('updates the header cart and restores focus there when the drawer closes', async () => {
    localStorage.clear()
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'guest-csrf', account: null })
    const header = document.createElement('header')
    header.id = 'header-cart'
    document.body.append(header)
    const view = mount(AccountHomeView, {
      attachTo: document.body,
      global: { provide: { shopCartTarget: '#header-cart' } },
    })
    try {
      await vi.waitFor(() => expect(header.querySelector('button')).not.toBeNull())
      const trigger = header.querySelector('button')!
      expect(trigger.getAttribute('aria-label')).toBe('Cart, 0 items')
      await view.get('[aria-label="Add to cart: Plantain"]').trigger('click')
      expect(trigger.getAttribute('aria-label')).toBe('Cart, 1 item')
      trigger.click()
      await flushPromises()
      expect(view.get<HTMLDialogElement>('#shop-cart').element.open).toBe(true)
      await closeCart(view)
      expect(document.activeElement).toBe(trigger)
    } finally {
      view.unmount()
      header.remove()
      localStorage.clear()
    }
  })

  it('removes a Family Basket and clears its guest draft so it stays removed after reload', async () => {
    localStorage.clear()
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'guest-csrf', account: null })
    const view = await mountShop(document.body)
    try {
      await view.findAll('button').find((button) => button.text() === 'Build my Family Basket')!.trigger('click')
      expect(readGuestBasket()?.familyBasketActive).toBe(true)
      const cart = await openCart(view)
      await cart.findAll('button').find((button) => button.text() === 'Remove Family Basket')!.trigger('click')
      expect(cart.text()).toContain('Your cart is empty.')
      expect(cart.findAll('button').find((button) => button.text() === 'Continue to checkout')?.attributes()).toHaveProperty('disabled')
      expect(document.activeElement).toBe(cart.get('#shop-cart-title').element)
      expect(readGuestBasket()).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('keeps independently selected quantities of the same product and saves them as an ordinary cart', async () => {
    vi.mocked(shopApi.saveBasket).mockClear()
    const view = await mountShop(document.body)
    try {
      await view.get('[aria-label="Add to cart: Plantain"]').trigger('click')
      await view.findAll('button').find((button) => button.text() === 'Build my Family Basket')!.trigger('click')
      const cart = await openCart(view)
      await cart.get('[aria-label="Increase Plantain quantity"]').trigger('click')
      await cart.findAll('button').find((button) => button.text() === 'Remove Family Basket')!.trigger('click')
      expect(cart.get('[aria-label="Cart items"]').text()).toContain('2 kg')
      expect(cart.get('[aria-label="Cart items"]').text()).not.toContain('Tomatoes')
      expect(cart.find('[aria-label="Remove Plantain from cart"]').exists()).toBe(true)
      await vi.waitFor(() => expect(shopApi.saveBasket).toHaveBeenLastCalledWith({
        items: [{ productId: 'plantain-1', quantity: 2 }],
        familyBasketActive: false,
      }))
    } finally {
      view.unmount()
    }
  })

  it('removes the known Family Basket quantities from an older saved cart and keeps extras', async () => {
    vi.mocked(shopApi.basket).mockResolvedValueOnce({
      basket: {
        items: [{ productId: 'plantain-1', quantity: 3 }, { productId: 'tomato-1', quantity: 1 }],
        familyBasketActive: true,
        updatedAt: '2026-11-30T12:00:00Z',
      },
    })
    const view = await mountShop(document.body)
    try {
      const cart = await openCart(view)
      await cart.findAll('button').find((button) => button.text() === 'Remove Family Basket')!.trigger('click')
      expect(cart.get('[aria-label="Cart items"]').text()).toContain('1 kg')
      expect(cart.get('[aria-label="Cart items"]').text()).not.toContain('Tomatoes')
    } finally {
      view.unmount()
    }
  })

  it('increments each add, supports quantity changes and restores focus when closed', async () => {
    const view = await mountShop(document.body)
    try {
      const trigger = view.get<HTMLButtonElement>('button[aria-controls="shop-cart"]')
      const addPlantain = view.get('[aria-label="Add to cart: Plantain"]')
      expect(trigger.attributes('aria-label')).toBe('Cart, 0 items')
      await addPlantain.trigger('click')
      expect(trigger.attributes('aria-label')).toBe('Cart, 1 item')
      await addPlantain.trigger('click')
      expect(trigger.attributes('aria-label')).toBe('Cart, 2 items')
      expect(view.text()).toContain('2 kg in cart')
      expect(view.get<HTMLDialogElement>('#shop-cart').element.open).toBe(false)

      trigger.element.focus()
      const cart = await openCart(view)
      expect(cart.element.open).toBe(true)
      expect(document.activeElement).toBe(cart.get('#shop-cart-title').element)
      expect(cart.text()).toContain('Plantain')
      expect(cart.text()).toContain('₦5,000.00')

      await cart.get('[aria-label="Increase Plantain quantity"]').trigger('click')
      expect(trigger.attributes('aria-label')).toBe('Cart, 3 items')
      expect(cart.text()).toContain('₦7,500.00')
      await cart.get('[aria-label="Decrease Plantain quantity"]').trigger('click')
      expect(cart.text()).toContain('2 kg')
      await cart.get('[aria-label="Remove Plantain from cart"]').trigger('click')
      expect(trigger.attributes('aria-label')).toBe('Cart, 0 items')
      expect(cart.text()).toContain('Your cart is empty.')

      await cart.trigger('cancel')
      expect(cart.element.open).toBe(false)
      expect(document.activeElement).toBe(trigger.element)
    } finally {
      view.unmount()
    }
  })

  it('keeps the Family Basket minimum and returns focus to the cart after checkout closes', async () => {
    const view = await mountShop(document.body)
    try {
      await view.findAll('button').find((button) => button.text() === 'Build my Family Basket')!.trigger('click')
      const cart = await openCart(view)
      const decrease = cart.get<HTMLButtonElement>('[aria-label="Decrease Plantain quantity"]')
      expect(decrease.element.disabled).toBe(true)
      expect(cart.find('[aria-label="Remove Plantain from cart"]').exists()).toBe(false)
      await cart.get('[aria-label="Increase Plantain quantity"]').trigger('click')
      expect(decrease.element.disabled).toBe(false)
      await decrease.trigger('click')
      expect(decrease.element.disabled).toBe(true)

      await startCheckout(view)
      expect(cart.element.open).toBe(false)
      expect(document.activeElement).toBe(view.get('#checkout-review-title').element)
      await view.get('[aria-label="Close checkout"]').trigger('click')
      expect(document.activeElement).toBe(view.get('button[aria-controls="shop-cart"]').element)
    } finally {
      view.unmount()
    }
  })
})

describe('reviewed pilot checkout', () => {
  const accountId = 'account-1'
  const items = [{ productId: 'plantain-1', quantity: 2 }, { productId: 'tomato-1', quantity: 1 }]
  const quote: ShopCheckoutQuote = {
    version: 'opaque-review-1',
    expiresAt: '2099-05-15T08:00:00Z',
    items: [
      { ...items[0], name: 'Plantain', unit: 'kg', unitPriceKobo: 250_000, lineTotalKobo: 500_000 },
      { ...items[1], name: 'Tomatoes', unit: 'kg', unitPriceKobo: 180_000, lineTotalKobo: 180_000 },
    ],
    subtotalKobo: 680_000,
    deliveryFeeKobo: 100_025,
    totalKobo: 780_025,
    currency: 'NGN',
    deliveryAreaId: 'pilot-area',
    deliveryAreaLabel: 'Pilot delivery area',
    deliverySlotId: 'slot-1',
    deliverySlotLabel: 'Saturday morning',
    deliveryDate: '2099-05-16',
    deliveryStartTime: '09:00',
    deliveryEndTime: '12:00',
  }
  const result = { reference: 'PILOT-ORDER', orderId: '00000000-0000-4000-8000-000000000001' }
  const button = (view: ReturnType<typeof mount>, label: string) =>
    view.findAll('button').find((candidate) => candidate.text() === label)!

  async function openPilot(areas: ShopDeliveryArea[] = [{ id: quote.deliveryAreaId, label: quote.deliveryAreaLabel }]) {
    const catalog = await shopApi.catalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...catalog,
      deliveryTimeZone: 'Africa/Lagos',
      checkoutPilot: { enabled: true, areas },
      deliverySlots: [{
        ...catalog.deliverySlots[0],
        nextDeliveryDate: quote.deliveryDate,
        nextOrderCutoffAt: quote.expiresAt,
      }],
    })
    return mountShop(document.body)
  }

  async function submitDialog(view: ReturnType<typeof mount>) {
    await view.get('[role="dialog"] form').trigger('submit')
    await flushPromises()
  }

  async function enterDeliveryDetails(view: ReturnType<typeof mount>) {
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    await view.get('textarea').setValue('Synthetic household delivery address')
    await view.get('fieldset select').setValue(quote.deliveryAreaId)
  }

  async function review(view: ReturnType<typeof mount>) {
    await enterDeliveryDetails(view)
    await submitDialog(view)
    expect(view.get('#checkout-review-title').text()).toBe('Review your order')
  }

  beforeEach(() => {
    localStorage.clear()
    vi.mocked(shopApi.placeOrder).mockClear()
    vi.mocked(shopApi.resumeCheckout).mockClear()
    vi.mocked(shopApi.quoteCheckout).mockReset().mockResolvedValue({ quote })
  })

  afterEach(() => {
    localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('shows the location, state and estimated fee while using the final quote for checkout', async () => {
    const view = await openPilot([
      { id: 'legacy-area', label: 'Legacy delivery area' },
      { id: 'yaba', label: 'Yaba', state: 'Lagos', location: 'Yaba', estimatedDeliveryFeeKobo: 0 },
      { id: quote.deliveryAreaId, label: 'Ikeja', state: 'Lagos', location: 'Ikeja', estimatedDeliveryFeeKobo: 95_025 },
    ])
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    await view.get('textarea').setValue('Synthetic household delivery address')

    const areas = view.get('fieldset select')
    expect(areas.findAll('option').map((option) => option.text())).toEqual([
      'Choose your delivery area', 'Legacy delivery area', 'Yaba, Lagos', 'Ikeja, Lagos',
    ])
    const dialog = view.get('[role="dialog"]')
    await areas.setValue('legacy-area')
    expect(dialog.text()).not.toContain('Estimated delivery fee')
    await areas.setValue('yaba')
    expect(dialog.get('[role="status"]').text()).toBe('Estimated delivery fee ₦0.00')
    await areas.setValue(quote.deliveryAreaId)
    expect(dialog.get('[role="status"]').text()).toBe('Estimated delivery fee ₦950.25')
    expect(shopApi.quoteCheckout).not.toHaveBeenCalled()

    await submitDialog(view)
    expect(shopApi.quoteCheckout).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ deliveryAreaId: quote.deliveryAreaId }))
    expect(dialog.text()).toContain('Delivery fee₦1,000.25')
    expect(dialog.text()).toContain('Total to pay₦7,800.25')
    expect(dialog.text()).not.toContain('Estimated delivery fee')
    expect(shopApi.placeOrder).not.toHaveBeenCalled()
    view.unmount()
  })

  it('shows exact fee and total before placing anything, then requires a new acceptance if the fee changes', async () => {
    const replacement = { ...quote, version: 'opaque-review-2', deliveryFeeKobo: 110_075, totalKobo: 790_075 }
    vi.mocked(shopApi.placeOrder)
      .mockRejectedValueOnce(new ShopApiError('Your delivery fee changed.', 409, false, false, 'checkout_quote_changed', replacement))
      .mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    await review(view)
    expect(document.activeElement).toBe(view.get('#checkout-review-title').element)
    expect(view.get('[role="dialog"]').text()).toContain('7,800.25')
    expect(view.get('[role="dialog"]').text()).toContain('1,000.25')
    expect(view.get('[role="dialog"]').text()).toContain('09:00–12:00 WAT')
    expect(shopApi.placeOrder).not.toHaveBeenCalled()

    await submitDialog(view)
    await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe('Your delivery fee changed.'))
    expect(view.get('[role="dialog"]').text()).toContain('7,900.75')
    expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    await submitDialog(view)
    await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER has been received'))
    const [first, second] = vi.mocked(shopApi.placeOrder).mock.calls.map(([body]) => body)
    expect(first.quoteVersion).toBe(quote.version)
    expect(second.quoteVersion).toBe(replacement.version)
    expect(second.idempotencyKey).toBe(first.idempotencyKey)
    expect(first.idempotencyKey).toMatch(/^[a-f\d-]{36}$/)
    view.unmount()
  })

  const creditQuote: ShopCheckoutQuote = {
    ...quote,
    version: 'opaque-credit-review',
    creditApplied: { credits: 1_000, kobo: 101_000, koboPerCredit: 101 },
    totalKobo: 679_025,
  }

  async function setCheckoutCreditBalance(balance: number) {
    const { credits } = await shopApi.credits()
    vi.mocked(shopApi.credits).mockResolvedValueOnce({ credits: { ...credits, balance, redemption: { koboPerCredit: 101 } } })
  }

  it('requires opt-in and accepts exactly the reviewed discount and cash total', async () => {
    await setCheckoutCreditBalance(2_000)
    vi.mocked(shopApi.quoteCheckout).mockResolvedValueOnce({ quote: creditQuote })
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    try {
      await enterDeliveryDetails(view)
      const optIn = view.get<HTMLInputElement>('input[aria-describedby="checkout-credits-help"]')
      expect(optIn.element.checked).toBe(false)
      await optIn.setValue(true)
      await submitDialog(view)
      const dialog = view.get('[role="dialog"]')
      expect(dialog.text()).toContain('Trovara Credits applied (1,000)−₦1,010.00')
      expect(dialog.text()).toContain('Total to pay₦6,790.25')
      expect(shopApi.quoteCheckout).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ useCredits: true }))
      expect(shopApi.placeOrder).not.toHaveBeenCalled()
      await submitDialog(view)
      await vi.waitFor(() => expect(shopApi.placeOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        useCredits: true,
        quoteVersion: creditQuote.version,
        idempotencyKey: expect.stringMatching(/^[a-f\d-]{36}$/),
      })))
      await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER has been received'))
    } finally {
      view.unmount()
    }
  })

  it.each([
    { title: 'an unsolicited discount', optedIn: false, offeredQuote: creditQuote },
    { title: 'an inconsistent cash total', optedIn: true, offeredQuote: { ...creditQuote, totalKobo: creditQuote.totalKobo - 1 } },
  ])('refuses to review $title', async ({ optedIn, offeredQuote }) => {
    await setCheckoutCreditBalance(2_000)
    vi.mocked(shopApi.quoteCheckout).mockResolvedValueOnce({ quote: offeredQuote })
    const view = await openPilot()
    try {
      await enterDeliveryDetails(view)
      if (optedIn) await view.get('input[aria-describedby="checkout-credits-help"]').setValue(true)
      await submitDialog(view)
      expect(view.get('[role="dialog"] [role="alert"]').text()).toContain('We could not verify the quote.')
      expect(shopApi.placeOrder).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('requires a new review if the balance disappears after a quote', async () => {
    await setCheckoutCreditBalance(2_000)
    vi.mocked(shopApi.quoteCheckout).mockResolvedValueOnce({ quote: creditQuote })
    vi.mocked(shopApi.placeOrder).mockRejectedValueOnce(new ShopApiError(
      'Review your order without credits.', 409, false, false, 'credits_unavailable',
    ))
    const view = await openPilot()
    try {
      await enterDeliveryDetails(view)
      await view.get('input[aria-describedby="checkout-credits-help"]').setValue(true)
      await submitDialog(view)
      await submitDialog(view)
      await vi.waitFor(() => expect(view.text()).toContain('Review your order without credits.'))
      expect(view.get<HTMLInputElement>('input[aria-describedby="checkout-credits-help"]').element.checked).toBe(false)
      await submitDialog(view)
      expect(view.get('[role="dialog"]').text()).toContain('Total to pay₦7,800.25')
      expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    } finally { view.unmount() }
  })

  it('returns to My orders when another tab edits the scheduled basket before payment', async () => {
    const saved: ShopRecurringOrder = {
      id: 'my-plan', frequency: 'weekly', active: true, familyBasketActive: true, items,
      deliverySlotId: quote.deliverySlotId, deliveryLabel: 'Saturday morning', deliverySlotActive: true,
      deliveryStartTime: '09:00', deliveryEndTime: '12:00', deliveryDayOfWeek: 6,
      address: 'Synthetic address', phone: null, deliveryDate: quote.deliveryDate,
      nextCheckoutAt: '2099-05-16T08:00:00Z', orderCutoffAt: quote.expiresAt,
      updatedAt: '2099-05-10T00:00:00Z', skipTo: '2099-05-23T08:00:00Z',
    }
    vi.mocked(shopApi.recurringOrders).mockResolvedValueOnce({ recurringOrders: [saved] })
      .mockResolvedValueOnce({ recurringOrders: [{ ...saved, nextCheckoutAt: saved.skipTo!, deliveryDate: '2099-05-23' }] })
    vi.mocked(shopApi.placeOrder).mockRejectedValueOnce(new ShopApiError(
      'Review the updated basket in My orders.', 409, false, false, 'recurring_order_changed',
    ))
    const view = await openPilot()
    try {
      await button(view, 'My orders').trigger('click')
      await button(view, 'Review & checkout').trigger('click')
      await view.get('fieldset select').setValue(quote.deliveryAreaId)
      await submitDialog(view)
      await submitDialog(view)
      await vi.waitFor(() => expect(view.text()).toContain('Review the updated basket in My orders.'))
      expect(view.text()).toContain('23 May 2099')
      expect(view.find('[role="dialog"]').exists()).toBe(false)
      expect(shopApi.placeOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        recurringOrderId: saved.id, recurringOrderUpdatedAt: saved.updatedAt,
      }))
    } finally { view.unmount() }
  })

  it('shows the no-credit state and leaves the quote request unchanged when the balance is zero', async () => {
    await setCheckoutCreditBalance(0)
    const view = await openPilot()
    try {
      await enterDeliveryDetails(view)
      expect(view.find('input[aria-describedby="checkout-credits-help"]').exists()).toBe(false)
      expect(view.get('[role="dialog"]').text()).toContain('You have no Trovara Credits available for this order.')
      await submitDialog(view)
      expect(vi.mocked(shopApi.quoteCheckout).mock.calls[0]?.[0]).not.toHaveProperty('useCredits')
      expect(view.get('#checkout-review-title').text()).toBe('Review your order')
    } finally {
      view.unmount()
    }
  })

  it('recovers the same committed order after a lost response and reload without persisting checkout details', async () => {
    vi.mocked(shopApi.placeOrder).mockRejectedValueOnce(new Error('Connection lost'))
    vi.mocked(shopApi.resumeCheckout).mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    await review(view)
    await submitDialog(view)
    await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toContain('Check its status'))
    const key = vi.mocked(shopApi.placeOrder).mock.calls[0][0].idempotencyKey
    const slot = await checkoutAttemptSlot(accountId)
    expect(readCheckoutAttempt(slot)).toBe(key)
    expect(localStorage.length).toBe(1)
    expect(localStorage.getItem(slot)).toBe(key)
    view.unmount()

    const reloaded = await openPilot()
    await vi.waitFor(() => expect(reloaded.text()).toContain('Previous checkout'))
    await button(reloaded, 'Check order status').trigger('click')
    await vi.waitFor(() => expect(reloaded.text()).toContain('Order PILOT-ORDER has been received'))
    expect(shopApi.resumeCheckout).toHaveBeenCalledExactlyOnceWith({ idempotencyKey: key })
    expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    expect(readCheckoutAttempt(slot)).toBe('')
    reloaded.unmount()
  })

  it('retries with the same key after a reload when no committed order is found yet', async () => {
    vi.mocked(shopApi.placeOrder)
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    vi.mocked(shopApi.resumeCheckout).mockRejectedValueOnce(
      new ShopApiError('Checkout not found', 404, false, false, 'checkout_not_found'),
    )
    const original = await openPilot()
    await review(original)
    await submitDialog(original)
    await vi.waitFor(() => expect(original.text()).toContain('Check its status'))
    original.unmount()

    const reloaded = await openPilot()
    await vi.waitFor(() => expect(reloaded.text()).toContain('Previous checkout'))
    await button(reloaded, 'Check order status').trigger('click')
    await vi.waitFor(() => expect(reloaded.text()).toContain('using the same checkout'))
    await review(reloaded)
    await submitDialog(reloaded)
    await vi.waitFor(() => expect(reloaded.text()).toContain('Order PILOT-ORDER has been received'))
    expect(vi.mocked(shopApi.placeOrder).mock.calls.map(([body]) => body.idempotencyKey))
      .toEqual([expect.any(String), vi.mocked(shopApi.placeOrder).mock.calls[0][0].idempotencyKey])
    reloaded.unmount()
  })

  it('uses the full order ID as narration and removes payment details once paid', async () => {
    const catalog = await shopApi.catalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({ ...catalog, paymentMethods: { bankTransfer: true, paystack: true } })
    const transfer = { bank: 'Example Bank', accountName: 'Test Farm', accountNumber: '0000000000',
      narration: result.orderId.replaceAll('-', ''), amountKobo: quote.totalKobo }
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({ ...result, transfer, paymentState: 'pending' })
    vi.mocked(shopApi.resumeCheckout).mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    await enterDeliveryDetails(view)
    await view.findAll('input[name="payment-method"]')[1].setValue()
    await submitDialog(view)
    expect(view.text()).toContain('Place order and see bank details')
    await submitDialog(view)
    await vi.waitFor(() => expect(view.text()).toContain(transfer.narration))
    expect(view.text()).toContain('₦7,800.25')
    expect(view.text()).not.toContain('Continue to Paystack')
    expect(shopApi.placeOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ paymentMethod: 'bank_transfer' }))
    await button(view, 'Check payment status').trigger('click')
    await vi.waitFor(() => expect(view.text()).not.toContain(transfer.narration))
    view.unmount()
  })

  it('withholds transfer instructions that differ from the accepted total', async () => {
    const catalog = await shopApi.catalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({ ...catalog, paymentMethods: { bankTransfer: true, paystack: false } })
    const transfer = { bank: 'Example Bank', accountName: 'Test Farm', accountNumber: '0000000123',
      narration: result.orderId.replaceAll('-', ''), amountKobo: quote.totalKobo + 1 }
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({ ...result, transfer, paymentState: 'pending' })
    const view = await openPilot()
    try {
      await review(view)
      await submitDialog(view)
      await vi.waitFor(() => expect(view.text()).toContain('Do not send money'))
      expect(view.text()).not.toContain(transfer.accountNumber)
      expect(shopApi.placeOrder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ paymentMethod: 'bank_transfer' }))
    } finally {
      view.unmount()
    }
  })

  it('continues payment for the recorded order using the original key', async () => {
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({ ...result, paymentState: 'pending' })
    const hosted = 'https://checkout.paystack.com/synthetic-test-checkout'
    vi.mocked(isAllowedPaystackCheckoutUrl).mockImplementationOnce((url) => url === hosted)
    vi.mocked(shopApi.resumeCheckout)
      .mockResolvedValueOnce({ ...result, paymentState: 'ready', payment: { authorizationUrl: hosted, amountKobo: quote.totalKobo } })
      .mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    await review(view)
    await submitDialog(view)
    await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER was received'))
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    await button(view, 'Check payment status').trigger('click')
    await vi.waitFor(() => expect(view.get('a[href="https://checkout.paystack.com/synthetic-test-checkout"]').text()).toBe('Continue to Paystack'))
    expect(shopApi.resumeCheckout).toHaveBeenCalledExactlyOnceWith({ idempotencyKey: vi.mocked(shopApi.placeOrder).mock.calls[0][0].idempotencyKey })
    await button(view, 'Check payment status').trigger('click')
    await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER has been received'))
    expect(view.text()).not.toContain('Continue to Paystack')
    expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('harvests the accepted basket briefly before continuing to the verified payment page', async () => {
    const hosted = 'https://checkout.paystack.com/synthetic-harvest-checkout'
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList)
    vi.mocked(isAllowedPaystackCheckoutUrl).mockImplementationOnce((url) => url === hosted)
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({
      ...result, paymentState: 'ready', payment: { authorizationUrl: hosted, amountKobo: quote.totalKobo },
    })
    const view = await openPilot()
    try {
      await review(view)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      await submitDialog(view)
      // Web Crypto and the checkout promise can finish after the timer queue.
      // Start timing only when the handoff is visible.
      await vi.waitFor(() => expect(document.querySelector('.harvest-backdrop')).not.toBeNull())
      const harvest = document.querySelector('.harvest-backdrop')
      expect(harvest?.textContent).toContain('Opening Paystack for payment…')
      expect(harvest?.querySelectorAll('.plant')).toHaveLength(2)
      expect(harvest?.querySelector('img')?.getAttribute('src')).toBe('/images/products/story-green.webp')
      expect(assign).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1000)
      expect(document.querySelector('.harvest-backdrop')).not.toBeNull()
      expect(assign).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1000)
      expect(assign).toHaveBeenCalledExactlyOnceWith(hosted)
      expect(document.querySelector('.harvest-backdrop')).toBeNull()
      expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
      vi.useRealTimers()
      assign.mockRestore()
      media.mockRestore()
    }
  })

  it.each([
    { label: 'skips the animation for reduced motion', reduce: true, amount: quote.totalKobo, opens: true },
    { label: 'does not advance automatically for a different amount', reduce: false, amount: quote.totalKobo + 1, opens: false },
    { label: 'does not animate or open an unapproved payment URL', reduce: false, amount: quote.totalKobo, opens: false, invalidUrl: true },
  ])('$label', async ({ reduce, amount, opens, invalidUrl }) => {
    const hosted = 'https://checkout.paystack.com/synthetic-harvest-checkout'
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: reduce } as MediaQueryList)
    vi.mocked(isAllowedPaystackCheckoutUrl).mockImplementationOnce((url) => url === hosted)
    vi.mocked(shopApi.placeOrder).mockResolvedValueOnce({
      ...result, paymentState: 'ready', payment: {
        authorizationUrl: invalidUrl ? 'https://checkout.example.invalid' : hosted,
        amountKobo: amount,
      },
    })
    const view = await openPilot()
    try {
      await review(view)
      await submitDialog(view)
      await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER'))
      expect(document.querySelector('.harvest-backdrop')).toBeNull()
      if (opens) expect(assign).toHaveBeenCalledExactlyOnceWith(hosted)
      else expect(assign).not.toHaveBeenCalled()
    } finally {
      view.unmount()
      assign.mockRestore()
      media.mockRestore()
    }
  })

  it('can edit delivery details and returns focus to the editable address', async () => {
    const view = await openPilot()
    await review(view)
    await button(view, 'Edit delivery details').trigger('click')
    expect(document.activeElement).toBe(view.get('textarea').element)
    expect(view.get('textarea').element.value).toBe('Synthetic household delivery address')
    expect(shopApi.placeOrder).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps invalid delivery details in the edit form before quoting availability', async () => {
    const view = await openPilot()
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    await view.get('textarea').setValue('Synthetic household delivery address')
    await view.get('input[type="tel"]').setValue('123')
    await view.get('fieldset select').setValue(quote.deliveryAreaId)
    await submitDialog(view)
    expect(view.get('[role="alert"]').text()).toContain('Enter a delivery phone number')
    expect(shopApi.quoteCheckout).not.toHaveBeenCalled()
    expect(shopApi.placeOrder).not.toHaveBeenCalled()
    view.unmount()
  })

  it('recovers the prior unpaid order after another checkout has already created it', async () => {
    vi.mocked(shopApi.placeOrder).mockRejectedValueOnce(new ShopApiError(
      'This account already has an order waiting for payment.', 409, false, false,
      'checkout_already_pending', undefined, result.orderId, result.reference,
    ))
    vi.mocked(shopApi.resumeCheckout).mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    const view = await openPilot()
    await review(view)
    await submitDialog(view)
    await vi.waitFor(() => expect(view.text()).toContain('An order is already waiting for payment'))
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    expect(shopApi.resumeCheckout).not.toHaveBeenCalled()
    const slot = await checkoutAttemptSlot(accountId)
    expect(readCheckoutAttempt(slot)).toBe('')
    expect(readCheckoutOrder(slot)).toBe(result.orderId)
    view.unmount()

    const reloaded = await openPilot()
    await vi.waitFor(() => expect(reloaded.text()).toContain('Previous checkout'))
    await button(reloaded, 'Check order status').trigger('click')
    await vi.waitFor(() => expect(reloaded.text()).toContain('Order PILOT-ORDER has been received'))
    expect(shopApi.resumeCheckout).toHaveBeenCalledExactlyOnceWith({ orderId: result.orderId })
    expect(shopApi.placeOrder).toHaveBeenCalledTimes(1)
    expect(readCheckoutOrder(slot)).toBe('')
    reloaded.unmount()
  })

  it('recovers payment from My orders after a checkout return without browser storage', async () => {
    const order: ShopOrder = {
      id: result.orderId,
      reference: result.reference,
      status: 'pending',
      paymentStatus: 'unpaid',
      totalAmount: 7_800,
      currency: 'NGN',
      source: 'web',
      createdAt: '2099-05-12T09:00:00Z',
      lotCode: null,
      traceabilityUrl: null,
      deliveryDate: quote.deliveryDate,
      deliverySlotId: quote.deliverySlotId,
      deliveryLabel: quote.deliverySlotLabel,
      deliveryStartTime: quote.deliveryStartTime,
      deliveryEndTime: quote.deliveryEndTime,
      deliveryFeeKobo: quote.deliveryFeeKobo,
      checkoutTotalKobo: quote.totalKobo,
      deliveryAreaLabel: quote.deliveryAreaLabel,
      items: [{ productId: 'plantain-1', productName: 'Plantain', quantity: 2, unit: 'kg', provenance: 'trovara_grown' }],
    }
    vi.mocked(shopApi.orders).mockResolvedValueOnce({ orders: [order] })
    vi.mocked(shopApi.resumeCheckout).mockResolvedValueOnce({ ...result, paymentState: 'paid' })
    window.history.replaceState({}, '', '/?checkout=return&reference=not-payment-evidence')
    const view = await openPilot()
    await vi.waitFor(() => expect(view.text()).toContain(order.reference))
    expect(view.text()).toContain('7,800.25')
    expect(view.text()).toContain('unpaid')
    expect(shopApi.resumeCheckout).not.toHaveBeenCalled()
    await button(view, 'Check payment').trigger('click')
    await vi.waitFor(() => expect(view.text()).toContain('Order PILOT-ORDER has been received'))
    expect(shopApi.resumeCheckout).toHaveBeenCalledExactlyOnceWith({ orderId: order.id })
    expect(shopApi.placeOrder).not.toHaveBeenCalled()
    view.unmount()
  })
})

describe('Order delivery confirmation', () => {
  const dispatched: ShopOrder = {
    id: 'delivery-order',
    reference: 'DELIVERY-ORDER',
    status: 'dispatched',
    paymentStatus: 'paid',
    totalAmount: 7_800,
    currency: 'NGN',
    source: 'web',
    createdAt: '2099-05-12T09:00:00Z',
    lotCode: null,
    traceabilityUrl: null,
    deliveryDate: null,
    deliverySlotId: null,
    deliveryLabel: null,
    deliveryStartTime: null,
    deliveryEndTime: null,
    deliveryVerification: { dispatch: null, customer: null },
    items: [
      { orderItemId: 'line-1', productId: 'plantain-1', productName: 'Plantain', quantity: 2, unit: 'kg', provenance: 'trovara_grown' },
      { orderItemId: 'line-2', productId: 'tomato-1', productName: 'Tomatoes', quantity: 1, unit: 'kg', provenance: 'trovara_sourced' },
    ],
  }

  async function openOrders(orders: ShopOrder[], attachTo?: HTMLElement) {
    vi.mocked(shopApi.orders).mockResolvedValueOnce({ orders })
    const view = await mountShop(attachTo)
    await view.findAll('button').find((button) => button.text().startsWith('My orders'))!.trigger('click')
    return view
  }

  beforeEach(() => vi.mocked(shopApi.confirmDelivery).mockReset())

  it('confirms just the selected order with a single Yes and allows retry after an error', async () => {
    const customer = {
      recordedAt: '2099-05-12T12:00:00.000Z',
      items: [
        { orderItemId: 'line-1', quantity: 2 },
        { orderItemId: 'line-2', quantity: 1 },
      ],
    }
    vi.mocked(shopApi.confirmDelivery).mockRejectedValueOnce(new Error('Connection lost. Try again.'))
      .mockResolvedValueOnce({ deliveryVerification: { dispatch: null, customer } })
    const other = { ...dispatched, id: 'another-order', reference: 'ANOTHER-ORDER' }
    const view = await openOrders([other, dispatched], document.body)
    const [first, selected] = view.findAll('article')
    expect(selected.get('h4').text()).toBe('Have these items arrived?')
    expect(selected.find('input[type="number"]').exists()).toBe(false)
    const confirm = selected.get('section button')
    expect(confirm.text()).toBe('Yes')
    await confirm.trigger('click')
    await flushPromises()
    expect(selected.get('[role="alert"]').text()).toBe('Connection lost. Try again.')
    await confirm.trigger('click')
    await flushPromises()
    expect(shopApi.confirmDelivery).toHaveBeenNthCalledWith(1, dispatched.id)
    expect(shopApi.confirmDelivery).toHaveBeenNthCalledWith(2, dispatched.id)
    expect(shopApi.confirmDelivery).toHaveBeenCalledTimes(2)
    expect(selected.get('h3').text()).toBe('dispatched')
    expect(selected.get('time').attributes('datetime')).toBe(customer.recordedAt)
    expect(selected.get('h4').text()).toBe('Delivery confirmed')
    expect(document.activeElement).toBe(selected.get('h4').element)
    expect(selected.find('section button').exists()).toBe(false)
    expect(first.get('section button').text()).toBe('Yes')
    view.unmount()
  })

  it('offers confirmation only for eligible orders with items and delivery verification support', async () => {
    const view = await openOrders([
      { ...dispatched, id: 'pending', status: 'pending' },
      { ...dispatched, id: 'old-api', deliveryVerification: undefined },
      { ...dispatched, id: 'no-items', items: [] },
      { ...dispatched, id: 'delivered', status: 'delivered' },
    ])
    const confirmations = view.findAll('button').filter((button) => button.text() === 'Yes')
    expect(confirmations).toHaveLength(1)
    expect(confirmations[0].element.closest('article')?.querySelector('h3')?.textContent).toBe('delivered')
    expect(shopApi.confirmDelivery).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps a previously reported short delivery visible without treating it as fully confirmed', async () => {
    const customer = {
      recordedAt: '2099-05-12T12:00:00.000Z',
      items: [{ orderItemId: 'line-1', quantity: 0 }, { orderItemId: 'line-2', quantity: 1 }],
    }
    const view = await openOrders([{ ...dispatched, deliveryVerification: { dispatch: null, customer } }])
    expect(view.get('h4').text()).toBe('Delivery report recorded')
    expect(view.text()).toContain('0 kg received')
    expect(view.find('article section button').exists()).toBe(false)
    view.unmount()
  })
})

describe('Shop landing', () => {
  it('lets a guest view the standard basket before adding it and sign in inside Shop', async () => {
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    const wrapper = await mountShop(document.body)

    const findButton = (label: string) => wrapper.findAll('button').find((button) => button.text() === label)!
    await findButton('My orders').trigger('click')
    await findButton('View the Family Basket').trigger('click')
    await flushPromises()

    expect(wrapper.get('#family-basket').text()).toBe('Trovara Family Basket')
    expect(document.activeElement).toBe(wrapper.get('#family-basket').element)
    expect(wrapper.text()).toContain('0 items')

    await findButton('Sign in').trigger('click')
    await flushPromises()
    expect(wrapper.get('#shop-account-heading').text()).toBe('Sign in to Trovara Shop')
    expect(document.activeElement).toBe(wrapper.get('#shop-account-heading').element)
    wrapper.unmount()
  })

  it('offers product forecasts and waitlists when the public shop has no saleable products', async () => {
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      farm: { name: 'Trovara Farm' }, deliverySlots: [], products: [],
      availabilityMonths: { plantain: '2098-06', 'palm-oil': '2099-01', coconut: 'bad-date' },
    })
    const wrapper = await mountShop()

    expect(wrapper.get('#month-plantain').text()).toBe('Expected June 2098')
    expect(wrapper.get('#month-palm-oil').text()).toBe('Expected January 2099')
    expect(wrapper.get('#month-coconut').text()).toBe('Date to be confirmed')
    expect(wrapper.get('#month-eggs').text()).toBe('Date to be confirmed')
    expect(wrapper.get('#shop-products-heading + p').text()).toBe('No products are on sale right now')
    expect(wrapper.text()).not.toContain('View the Family Basket')
    const browse = wrapper.get('section a')
    expect(browse.text()).toBe('View products & waitlists')
    expect(browse.attributes('href')).toBe('#shop-products')
    expect(wrapper.findAll('[aria-label="Harvest waitlists"] a').map(link => link.attributes('href'))).toEqual(
      ['plantain', 'coconut', 'eggs', 'palm-oil', 'poultry'].map(id => `${FARM_PRODUCTS_URL}/${id}/#waitlist`),
    )
    expect(wrapper.find('button[aria-controls="shop-cart"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label^="Add to cart"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps waitlists available during a catalogue outage without claiming the farm has no stock', async () => {
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    vi.mocked(shopApi.catalog).mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountShop()
    expect(wrapper.get('#shop-products-heading + p').text()).toBe('The live catalogue is temporarily unavailable')
    expect(wrapper.text()).not.toContain('No products are on sale')
    expect(wrapper.findAll('[aria-label="Harvest waitlists"] a')).toHaveLength(5)
    expect(wrapper.get('#month-plantain').text()).toBe('Date to be confirmed')
    expect(wrapper.find('[aria-label^="Add to cart"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('makes a legacy account zero balance and missing welcome award explicit', async () => {
    const wrapper = await mountShop()

    const creditsTab = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Trovara Credits'))
    expect(creditsTab).toBeDefined()
    await creditsTab!.trigger('click')

    expect(wrapper.get('.shop-section-heading h2 + p').text()).toContain('For eligible Trovara Farm products only')
    expect(wrapper.text()).toContain('Trovara Credits available now')
    expect(wrapper.text()).toContain('Welcome credits not awarded')
    expect(wrapper.text()).toContain(
      'This account has not received the 2,000 welcome-credit award.',
    )
    expect(wrapper.text()).toContain('Not awarded')
    expect(wrapper.find('.credit-balance-on-dark').exists()).toBe(true)
    expect(wrapper.text()).toContain('1,000 Trovara Credits pending')
    expect(wrapper.text()).toContain('Trovara Credits · 1 referral')
  })

  it('builds a configurable Family Basket and labels sourced food clearly', async () => {
    const { account } = await shopApi.session()
    vi.mocked(shopApi.me).mockResolvedValueOnce({ account: account!, channels: [{ channel: 'telegram', name: null }] })
    const wrapper = await mountShop()

    expect(wrapper.text()).toContain('Family Basket')
    expect(wrapper.text()).toContain('Trovara grown · Traceable')
    expect(wrapper.text()).toContain('Trovara Sourced')

    const buildButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Build my Family Basket'))
    expect(buildButton).toBeDefined()
    await buildButton!.trigger('click')

    expect(wrapper.text()).toContain('2 kg included in your Family Basket and cannot be removed.')
    expect(wrapper.text()).toContain('1 kg included in your Family Basket and cannot be removed.')
    const cart = await openCart(wrapper)
    expect(cart.text()).toContain('Standard Family Basket item')
    expect(cart.text()).toContain(
      'Your linked WhatsApp or Telegram bot can use the basket saved to your account.',
    )
    wrapper.unmount()
  })

  it('restores an unfinished account basket from Trovara OS', async () => {
    vi.mocked(shopApi.basket).mockResolvedValueOnce({
      basket: {
        items: [{ productId: 'plantain-1', quantity: 3 }],
        familyBasketActive: false,
        updatedAt: '2026-08-21T12:00:00.000Z',
      },
    })

    const wrapper = await mountShop()

    const cart = await openCart(wrapper)
    expect(cart.text()).toContain('3 items')
    expect(cart.text()).toContain('3 kg')

    wrapper.unmount()
  })

  it('links the shop account through Telegram or the live WhatsApp bot', async () => {
    const wrapper = await mountShop()

    const connectTab = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Connect chat'))
    expect(connectTab).toBeDefined()
    await connectTab!.trigger('click')

    expect(wrapper.text()).toContain('Connect Telegram or WhatsApp')
    expect(wrapper.text()).not.toContain('WhatsApp later')

    const createCodeButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Create a secure link code'))
    expect(createCodeButton).toBeDefined()
    await createCodeButton!.trigger('click')
    await flushPromises()

    const whatsappLink = wrapper
      .findAll('a')
      .find((link) => link.text().includes('Open WhatsApp'))
    expect(whatsappLink?.attributes('href')).toBe(
      'https://wa.me/2348031350724?text=link%20ABC123',
    )

    wrapper.unmount()
  })

  it('keeps staging chat linking manual and hides live links across Shop', async () => {
    vi.stubEnv('VITE_SHOP_STAGING', 'true')
    vi.stubEnv('VITE_TELEGRAM_CUSTOMER_BOT', 'ProductionBotExample')
    vi.resetModules()
    const StageHomeView = (await import('./AccountHomeView.vue')).default
    const wrapper = mount(StageHomeView)
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    const button = (label: string) => wrapper.findAll('button')
      .find((candidate) => candidate.text().startsWith(label))!
    const expectNoChatLinks = () => expect(wrapper.findAll('a[href^="https://wa.me/"], a[href^="https://t.me/"]')).toHaveLength(0)
    try {
      await vi.waitFor(() => expect(wrapper.text()).toContain('Shop products'))
      expectNoChatLinks()
      await openCart(wrapper)
      expectNoChatLinks()
      await closeCart(wrapper)
      await button('Trovara Credits').trigger('click')
      expectNoChatLinks()
      await button('Connect chat').trigger('click')
      expect(wrapper.text()).toContain('Connect staging Telegram')
      expect(wrapper.text()).toContain('private chat with your dedicated staging Telegram bot')
      await button('Create a secure link code').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('link ABC123')
      expectNoChatLinks()
      await button('Copy').trigger('click')
      expect(copy).toHaveBeenCalledExactlyOnceWith('link ABC123')
    } finally {
      copy.mockRestore()
      wrapper.unmount()
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  })
})

describe('delivery windows and Family Basket checkout', () => {
  async function scheduledCatalog() {
    const catalog = await shopApi.catalog()
    const slot = catalog.deliverySlots[0]
    return {
      ...catalog,
      deliveryTimeZone: 'Africa/Lagos' as const,
      deliverySlots: [
        { ...slot, id: 'later', nextDeliveryDate: '2099-05-23', nextOrderCutoffAt: '2099-05-22T08:00:00Z' },
        { ...slot, id: 'closed', nextDeliveryDate: '2020-05-23', nextOrderCutoffAt: '2020-05-22T08:00:00Z' },
        {
          ...slot,
          id: 'soonest',
          label: 'Saturday early',
          startTime: '07:00:00',
          endTime: '08:30:00',
          nextDeliveryDate: '2099-05-16',
          nextOrderCutoffAt: '2099-05-15T06:00:00Z',
        },
        { ...slot, id: 'also-available', nextDeliveryDate: '2099-05-16', nextOrderCutoffAt: '2099-05-15T08:00:00Z' },
      ],
    }
  }

  const button = (wrapper: ReturnType<typeof mount>, label: string) =>
    wrapper.findAll('button').find((candidate) => candidate.text() === label)!

  async function submitCheckout(wrapper: ReturnType<typeof mount>) {
    await wrapper.get('textarea').setValue('Test delivery address')
    wrapper.get('textarea').element.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()
  }

  const areas = [
    { id: 'ikeja', label: 'Ikeja, Lagos', state: 'Lagos', location: 'Ikeja', estimatedDeliveryFeeKobo: 75025, deliverySlotIds: ['later'] },
    { id: 'lekki', label: 'Lekki, Lagos', estimatedDeliveryFeeKobo: 0, deliverySlotIds: ['soonest'] },
    { id: 'paused', label: 'Paused windows', deliverySlotIds: [] },
  ]

  it('shows guests the published rate, estimated fees, stock and order deadlines in WAT', async () => {
    localStorage.clear()
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'guest-csrf', account: null })
    const catalog = await scheduledCatalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...catalog, deliveryAreas: areas, creditRate: { koboPerCredit: 10, redeemable: false },
      familyBasketAvailable: false,
      products: catalog.products.map((product, index) => ({ ...product, availableQuantity: index })),
    })
    const view = await mountShop()
    try {
      const intro = view.get('.shop-intro')
      expect(intro.text()).toContain('1 Trovara Credit = ₦0.10')
      expect(intro.text()).toContain('Redemption is currently unavailable')
      expect(intro.text()).toContain('Ikeja, Lagos')
      await intro.get('select').setValue('ikeja')
      expect(intro.text()).toContain('Estimated delivery fee ₦750.25')
      expect(intro.text()).toContain('Order by')
      expect(intro.text()).toContain('09:00 WAT')
      expect(intro.text()).not.toContain('07:00–08:30')
      expect(view.text()).toContain('Out of stock')
      expect(view.text()).toContain('1 kg available')
      expect(view.text()).not.toContain('Build my Family Basket')
      expect(view.get('[aria-label="Add to cart: Plantain"]').attributes('disabled')).toBeDefined()
      const add = view.get('[aria-label="Add to cart: Tomatoes"]')
      await add.trigger('click')
      expect(add.attributes('disabled')).toBeDefined()
      await intro.get('select').setValue('paused')
      expect(intro.text()).toContain('No delivery dates')
    } finally {
      view.unmount()
      localStorage.clear()
    }
  })

  it('keeps saved quantities visible until the customer corrects a stock shortfall', async () => {
    const catalog = await scheduledCatalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...catalog, products: catalog.products.map((product) => ({ ...product, availableQuantity: 2 })),
    })
    vi.mocked(shopApi.basket).mockResolvedValueOnce({
      basket: { items: [{ productId: 'plantain-1', quantity: 3 }], familyBasketActive: false, updatedAt: '2026-11-30T12:00:00Z' },
    })
    const view = await mountShop(document.body)
    try {
      const cart = await openCart(view)
      expect(cart.text()).toContain('Stock has changed')
      expect(cart.text()).toContain('3 kg')
      expect(cart.text()).toContain('2 kg available')
      const checkout = cart.findAll('button').find((control) => control.text() === 'Continue to checkout')!
      expect(checkout.attributes('disabled')).toBeDefined()
      await cart.get('[aria-label="Decrease Plantain quantity"]').trigger('click')
      expect(checkout.attributes('disabled')).toBeUndefined()
      expect(cart.text()).not.toContain('Stock has changed')
    } finally { view.unmount() }
  })

  it('carries the preview area into checkout and replaces an invalid window after an area change', async () => {
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...await scheduledCatalog(), deliveryAreas: areas, checkoutPilot: { enabled: true, areas },
    })
    const view = await mountShop(document.body)
    try {
      expect(view.text()).not.toContain('1 Trovara Credit =')
      await view.get('.shop-intro select').setValue('ikeja')
      await button(view, 'Build my Family Basket').trigger('click')
      await startCheckout(view)
      const dialog = view.get('[role="dialog"]')
      const area = dialog.get<HTMLSelectElement>('fieldset select')
      expect(area.element.value).toBe('ikeja')
      expect(dialog.findAll('.delivery-picker option:not([disabled])').map(option => option.attributes('value'))).toEqual(['later'])
      expect(dialog.get<HTMLInputElement>('input[type="date"]').element.value).toBe('2099-05-23')
      await area.setValue('lekki')
      expect(dialog.text()).toContain('₦0.00')
      expect(dialog.findAll('.delivery-picker option:not([disabled])').map(option => option.attributes('value'))).toEqual(['soonest'])
      expect(dialog.get<HTMLInputElement>('input[type="date"]').element.value).toBe('2099-05-16')
      await area.setValue('paused')
      expect(dialog.find('.delivery-picker').exists()).toBe(false)
    } finally { view.unmount() }
  })

  const plan: ShopRecurringOrder = {
    id: 'my-plan', frequency: 'weekly', active: true, familyBasketActive: true,
    items: [{ productId: 'plantain-1', quantity: 2 }, { productId: 'tomato-1', quantity: 1 }],
    deliverySlotId: 'soonest', deliveryLabel: 'Saturday early', deliverySlotActive: true,
    deliveryStartTime: '07:00', deliveryEndTime: '08:30', deliveryDayOfWeek: 6,
    address: 'Synthetic address', phone: null, deliveryDate: '2099-05-16',
    nextCheckoutAt: '2099-05-16T06:00:00Z', orderCutoffAt: '2099-05-15T06:00:00Z',
    updatedAt: '2099-05-10T00:00:00Z', skipTo: '2099-05-23T06:00:00Z',
  }

  async function openRepeats(saved = plan) {
    vi.mocked(shopApi.placeOrder).mockClear()
    vi.mocked(shopApi.updateRecurringOrder).mockReset()
    vi.mocked(shopApi.cancelRecurringOrder).mockReset()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce(await scheduledCatalog())
    vi.mocked(shopApi.recurringOrders).mockResolvedValueOnce({ recurringOrders: [saved] })
    const view = await mountShop(document.body)
    await view.findAll('button').find((candidate) => candidate.text().startsWith('My orders'))!.trigger('click')
    return view
  }

  it('edits repeat extras without changing the cart, and preserves changes on failure', async () => {
    const view = await openRepeats()
    try {
      expect(view.text()).toContain('Make changes by')
      expect(view.text()).toContain('07:00 WAT')
      await button(view, 'Edit basket').trigger('click')
      const amount = view.get<HTMLInputElement>('[aria-label="Plantain quantity"]')
      expect(amount.attributes('min')).toBe('2')
      await amount.setValue('4')
      const changed = [{ productId: 'plantain-1', quantity: 4 }, plan.items[1]]
      vi.mocked(shopApi.updateRecurringOrder).mockRejectedValueOnce(new Error('Please retry.'))
        .mockResolvedValueOnce({ plan: { ...plan, items: changed } })
      await button(view, 'Save basket').trigger('click')
      await flushPromises()
      expect(view.text()).toContain('Please retry.')
      expect(amount.element.value).toBe('4')
      await button(view, 'Save basket').trigger('click')
      await flushPromises()
      expect(shopApi.updateRecurringOrder).toHaveBeenLastCalledWith(plan, { action: 'edit', items: changed })
      expect(view.text()).toContain('Basket saved for future checkouts.')
      expect(view.text()).toContain('4 kg')
      expect(shopApi.placeOrder).not.toHaveBeenCalled()
    } finally { view.unmount() }
  })

  it('confirms a skip and preserves its new date and revision through checkout', async () => {
    const view = await openRepeats()
    try {
      await button(view, 'Skip next delivery').trigger('click')
      expect(view.text()).toContain('23 May 2099')
      expect(shopApi.updateRecurringOrder).not.toHaveBeenCalled()
      const next = {
        ...plan, nextCheckoutAt: plan.skipTo!, deliveryDate: '2099-05-23',
        orderCutoffAt: '2099-05-22T06:00:00Z', updatedAt: '2099-05-11T00:00:00Z',
      }
      vi.mocked(shopApi.updateRecurringOrder).mockResolvedValueOnce({ plan: next })
      await button(view, 'Confirm skip').trigger('click')
      await flushPromises()
      expect(shopApi.updateRecurringOrder).toHaveBeenCalledExactlyOnceWith(plan, { action: 'skip' })
      expect(shopApi.placeOrder).not.toHaveBeenCalled()
      await button(view, 'Review & checkout').trigger('click')
      expect(view.get<HTMLInputElement>('input[type="date"]').element.value).toBe(next.deliveryDate)
      await submitCheckout(view)
      expect(shopApi.placeOrder).toHaveBeenCalledWith(expect.objectContaining({
        recurringOrderId: plan.id, recurringOrderUpdatedAt: next.updatedAt,
        deliveryDate: next.deliveryDate, deliverySlotId: plan.deliverySlotId, items: plan.items,
      }))
    } finally { view.unmount() }
  })

  it('uses the selected active slot and the customer’s later date for rescheduling', async () => {
    const view = await openRepeats()
    try {
      await button(view, 'Reschedule').trigger('click')
      expect(view.find('option[value="closed"]').exists()).toBe(false)
      await view.get('select').setValue('later')
      const date = view.get<HTMLInputElement>('input[type="date"]')
      expect(date.attributes('min')).toBe('2099-05-23')
      expect(date.attributes('step')).toBe('7')
      await date.setValue('2099-05-30')
      vi.mocked(shopApi.updateRecurringOrder).mockResolvedValueOnce({ plan: {
        ...plan, deliveryDate: '2099-05-30', deliverySlotId: 'later', nextCheckoutAt: '2099-05-30T08:00:00Z',
      } })
      await button(view, 'Save schedule').trigger('click')
      await flushPromises()
      expect(shopApi.updateRecurringOrder).toHaveBeenCalledExactlyOnceWith(plan,
        { action: 'reschedule', deliverySlotId: 'later', deliveryDate: '2099-05-30' })
      expect(view.text()).toContain('30 May 2099')
      expect(shopApi.placeOrder).not.toHaveBeenCalled()
    } finally { view.unmount() }
  })

  it('locks closed dates, allows stopping and never opens a partial basket', async () => {
    const view = await openRepeats({ ...plan, orderCutoffAt: '2020-05-15T06:00:00Z' })
    try {
      expect(view.text()).toContain('The cutoff has passed')
      expect(button(view, 'Review & checkout').attributes('disabled')).toBeDefined()
      expect(view.text()).not.toContain('Skip next delivery')
      expect(view.text()).not.toContain('Reschedule')
      await button(view, 'Stop recurring').trigger('click')
      expect(shopApi.cancelRecurringOrder).not.toHaveBeenCalled()
      vi.mocked(shopApi.cancelRecurringOrder).mockResolvedValueOnce({ ok: true })
      await button(view, 'Confirm stop').trigger('click')
      await flushPromises()
      expect(shopApi.cancelRecurringOrder).toHaveBeenCalledExactlyOnceWith(plan.id)
    } finally { view.unmount() }
    const missing = await openRepeats({ ...plan, items: [...plan.items, { productId: 'retired', quantity: 2 }] })
    try {
      expect(missing.text()).toContain('Unavailable item')
      expect(button(missing, 'Review & checkout').attributes('disabled')).toBeDefined()
    } finally { missing.unmount() }
  })

  it('shows the earliest scheduled window to guests and omits closed dates', async () => {
    vi.mocked(shopApi.catalog).mockResolvedValueOnce(await scheduledCatalog())
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    const wrapper = await mountShop()

    expect(wrapper.get('section').text()).toContain('Next scheduled delivery')
    expect(wrapper.get('section').text()).toMatch(/16 May 2099.*07:00–08:30 WAT/)
    expect(wrapper.get('details').text()).toMatch(/23 May 2099.*09:00–12:00 WAT/)
    expect(wrapper.get('section').text()).not.toContain('2020')
    expect(wrapper.text()).not.toContain('Complete your order')
    wrapper.unmount()
  })

  it('uses the same scheduled default at checkout and submits the Family Basket intent', async () => {
    vi.mocked(shopApi.catalog).mockResolvedValueOnce(await scheduledCatalog())
    const wrapper = await mountShop()

    await button(wrapper, 'Build my Family Basket').trigger('click')
    await startCheckout(wrapper)
    expect(wrapper.get<HTMLInputElement>('input[type="date"]').element.value).toBe('2099-05-16')
    const window = wrapper.get('select').element
    expect(window.value).toBe('soonest')
    expect(wrapper.get('.delivery-picker [aria-hidden]').text()).toBe('07:00–08:30 WAT · Saturday early')
    await wrapper.get('select').setValue('later')
    expect(wrapper.get('.delivery-picker [aria-hidden]').text()).toBe('09:00–12:00 WAT · Saturday morning')
    await wrapper.get('select').setValue('soonest')
    expect([...window.options].map((option) => option.value)).not.toContain('closed')
    await submitCheckout(wrapper)

    expect(shopApi.placeOrder).toHaveBeenCalledWith(expect.objectContaining({
      familyBasketActive: true,
      deliverySlotId: 'soonest',
      deliveryDate: '2099-05-16',
      items: [{ productId: 'plantain-1', quantity: 2 }, { productId: 'tomato-1', quantity: 1 }],
    }))
    wrapper.unmount()
  })

  it('keeps legacy checkout usable without advertising a guessed delivery date', async () => {
    const wrapper = await mountShop()
    expect(wrapper.text()).not.toContain('Next scheduled delivery')
    await button(wrapper, 'Build my Family Basket').trigger('click')
    await startCheckout(wrapper)
    expect(wrapper.get('select').element.value).toBe('slot-1')
    expect(wrapper.get<HTMLInputElement>('input[type="date"]').element.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    wrapper.unmount()
  })

  it('requires review of a saved Family Basket before accepting new standard quantities', async () => {
    vi.mocked(shopApi.basket).mockResolvedValueOnce({
      basket: {
        items: [{ productId: 'plantain-1', quantity: 1 }],
        familyBasketActive: true,
        updatedAt: '2026-08-21T12:00:00.000Z',
      },
    })
    const wrapper = await mountShop()

    await openCart(wrapper)
    expect(wrapper.text()).toContain('1 item')
    expect(button(wrapper, 'Continue to checkout').element.disabled).toBe(true)
    await button(wrapper, 'Update Family Basket').trigger('click')
    expect(wrapper.text()).toContain('3 items')
    expect(button(wrapper, 'Continue to checkout').element.disabled).toBe(false)
    wrapper.unmount()
  })

  it('shows a server rejection in checkout and restores the cart for explicit review', async () => {
    const catalog = await scheduledCatalog()
    vi.mocked(shopApi.catalog)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce({
        ...catalog,
        products: catalog.products.map((product) =>
          product.id === 'tomato-1' ? { ...product, familyBasketQuantity: 2 } : product,
        ),
      })
    vi.mocked(shopApi.placeOrder).mockRejectedValueOnce(new ShopApiError(
      'Family Basket contents changed.', 409, false, false, 'family_basket_changed',
    ))
    const wrapper = await mountShop()
    await button(wrapper, 'Build my Family Basket').trigger('click')
    await startCheckout(wrapper)
    await submitCheckout(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe('Family Basket contents changed.')
    await button(wrapper, 'Check availability').trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('Complete your order')
    expect(wrapper.text()).toContain('3 items')
    expect(button(wrapper, 'Continue to checkout').element.disabled).toBe(true)
    await button(wrapper, 'Update Family Basket').trigger('click')
    expect(wrapper.text()).toContain('4 items')
    wrapper.unmount()
  })

  it('keeps standalone products on sale when a standard basket item is unavailable', async () => {
    const catalog = await scheduledCatalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...catalog,
      familyBasketAvailable: false,
      products: catalog.products.slice(0, 1),
    })
    const wrapper = await mountShop()

    expect(wrapper.find('#family-basket').exists()).toBe(false)
    expect(wrapper.text()).toContain('Browse available products')
    await button(wrapper, 'Add to cart').trigger('click')
    await startCheckout(wrapper)
    await submitCheckout(wrapper)
    expect(shopApi.placeOrder).toHaveBeenLastCalledWith(expect.objectContaining({
      familyBasketActive: false,
      items: [{ productId: 'plantain-1', quantity: 1 }],
    }))
    wrapper.unmount()
  })
})

describe('guest basket handoff', () => {
  const account = { id: 'verified-account', email: 'customer@example.com', name: 'Customer', phone: null }
  const familyItems = [{ productId: 'plantain-1', quantity: 2 }, { productId: 'tomato-1', quantity: 1 }]
  const savedBasket = {
    items: [{ productId: 'tomato-1', quantity: 4 }],
    familyBasketActive: false,
    updatedAt: '2026-11-01T12:00:00.000Z',
  }

  const button = (view: ReturnType<typeof mount>, label: string) =>
    view.findAll('button').find((candidate) => candidate.text() === label)!

  async function openGuestShop() {
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    return mountShop()
  }

  async function signIn(view: ReturnType<typeof mount>) {
    vi.mocked(shopApi.login).mockResolvedValueOnce({ csrfToken: 'test-csrf', account })
    await view.get('input[type="email"]').setValue(account.email)
    await view.get('input[type="password"]').setValue('synthetic-password')
    await view.get('#shop-account form').trigger('submit')
    await vi.waitFor(() => expect(button(view, 'Sign out').element.disabled).toBe(false))
  }

  beforeEach(() => {
    localStorage.clear()
    vi.mocked(shopApi.saveBasket).mockClear()
  })
  afterEach(() => {
    localStorage.clear()
    window.history.replaceState({}, '', window.location.pathname)
  })

  it('restores a guest Family Basket on the verification return and saves it after login', async () => {
    const original = await openGuestShop()
    await button(original, 'Build my Family Basket').trigger('click')
    expect(readGuestBasket()).toMatchObject({ items: familyItems, familyBasketActive: true })
    expect(shopApi.saveBasket).not.toHaveBeenCalled()
    original.unmount()

    window.history.replaceState({}, '', '/#shop-account')
    const returned = await openGuestShop()
    expect(returned.get('#shop-account-heading').text()).toBe('Sign in to Trovara Shop')
    expect((await openCart(returned)).text()).toContain('3 items')
    await closeCart(returned)
    await signIn(returned)
    expect(shopApi.saveBasket).toHaveBeenCalledExactlyOnceWith({ items: familyItems, familyBasketActive: true })
    expect(readGuestBasket()).toBeNull()
    await openCart(returned)
    expect(button(returned, 'Continue to checkout').element.disabled).toBe(false)
    returned.unmount()
  })

  it('protects a different saved account basket until the customer chooses', async () => {
    const view = await openGuestShop()
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    vi.mocked(shopApi.basket).mockResolvedValueOnce({ basket: savedBasket })
    await signIn(view)

    await openCart(view)
    expect(view.text()).toContain('You have a different basket saved to your account')
    expect(button(view, 'Continue to checkout').element.disabled).toBe(true)
    expect(shopApi.saveBasket).not.toHaveBeenCalled()
    await button(view, 'Use saved account basket').trigger('click')
    expect(view.get('#shop-cart').text()).toContain('4 items')
    expect(view.get('#shop-cart').text()).not.toContain('Standard Family Basket item')
    expect(shopApi.saveBasket).not.toHaveBeenCalled()
    expect(readGuestBasket()).toBeNull()

    await closeCart(view)
    await button(view, 'Sign out').trigger('click')
    await flushPromises()
    expect(view.get('button[aria-controls="shop-cart"]').attributes('aria-label')).toBe('Cart, 0 items')
    view.unmount()
  })

  it('keeps the device draft if the chosen handoff fails, and resumes on retry', async () => {
    const view = await openGuestShop()
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    vi.mocked(shopApi.basket).mockResolvedValueOnce({ basket: savedBasket })
    vi.mocked(shopApi.saveBasket).mockRejectedValueOnce(new Error('Temporary failure'))
    await signIn(view)
    await openCart(view)
    await button(view, 'Use this device’s basket').trigger('click')
    await flushPromises()

    expect(view.get('#shop-cart').text()).toContain('We couldn’t save your basket to your account')
    expect(readGuestBasket()).toMatchObject({ items: familyItems, familyBasketActive: true })
    await button(view, 'Retry saving basket').trigger('click')
    await flushPromises()
    expect(shopApi.saveBasket).toHaveBeenLastCalledWith({ items: familyItems, familyBasketActive: true })
    expect(readGuestBasket()).toBeNull()
    view.unmount()
  })

  it('keeps the account basket safe when reading it fails at sign-in', async () => {
    const view = await openGuestShop()
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    vi.mocked(shopApi.basket)
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValueOnce({ basket: savedBasket })
    await signIn(view)
    await openCart(view)
    expect(view.get('#shop-cart').text()).toContain('We couldn’t check your saved account basket')
    expect(shopApi.saveBasket).not.toHaveBeenCalled()

    await button(view, 'Try again').trigger('click')
    await flushPromises()
    expect(button(view, 'Use saved account basket').exists()).toBe(true)
    expect(shopApi.saveBasket).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps unavailable items in the guest draft until the customer reviews it', async () => {
    const original = await openGuestShop()
    await button(original, 'Build my Family Basket').trigger('click')
    original.unmount()

    const catalogue = await shopApi.catalog()
    vi.mocked(shopApi.catalog).mockResolvedValueOnce({
      ...catalogue,
      familyBasketAvailable: false,
      products: catalogue.products.slice(0, 1),
    })
    const view = await openGuestShop()
    await button(view, 'I have an account').trigger('click')
    await signIn(view)
    await openCart(view)
    expect(view.get('#shop-cart').text()).toContain('Some items from your basket are currently unavailable')
    expect(button(view, 'Continue to checkout').element.disabled).toBe(true)
    expect(readGuestBasket()).toMatchObject({ items: familyItems, familyBasketActive: true })
    expect(shopApi.saveBasket).not.toHaveBeenCalled()

    await button(view, 'Keep available items').trigger('click')
    await button(view, 'Keep individual products').trigger('click')
    await closeCart(view)
    await button(view, 'Sign out').trigger('click')
    await flushPromises()
    expect(shopApi.saveBasket).toHaveBeenCalledExactlyOnceWith({
      items: [familyItems[0]],
      familyBasketActive: false,
    })
    expect(view.get('button[aria-controls="shop-cart"]').attributes('aria-label')).toBe('Cart, 0 items')
    expect(readGuestBasket()).toBeNull()
    view.unmount()
  })

  it('clears an expired account’s basket and orders before guest edits', async () => {
    vi.mocked(shopApi.basket).mockResolvedValueOnce({ basket: savedBasket })
    vi.mocked(shopApi.orders).mockRejectedValueOnce(new Error('Account refresh unavailable'))
    const view = await mountShop()
    expect((await openCart(view)).text()).toContain('4 items')

    await closeCart(view)
    vi.mocked(shopApi.session).mockResolvedValueOnce({ csrfToken: 'test-csrf', account: null })
    await button(view, 'Check again').trigger('click')
    await flushPromises()
    expect(view.get('button[aria-controls="shop-cart"]').attributes('aria-label')).toBe('Cart, 0 items')
    await button(view, 'Add to cart').trigger('click')
    expect(readGuestBasket()).toMatchObject({ items: [{ productId: 'plantain-1', quantity: 1 }] })
    expect(shopApi.saveBasket).not.toHaveBeenCalled()
    view.unmount()
  })

  it('confirms an accepted order even if reloading My orders fails', async () => {
    const view = await mountShop()
    await button(view, 'Build my Family Basket').trigger('click')
    await startCheckout(view)
    await view.get('textarea').setValue('Synthetic delivery address')
    vi.mocked(shopApi.orders).mockRejectedValueOnce(new Error('Order refresh unavailable'))
    await view.get('textarea').element.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(view.text()).toContain('Order TEST-ORDER has been received')
    expect(view.text()).toContain('Refresh the page if it does not appear in My orders')
    expect(view.text()).not.toContain('Complete your order')
    view.unmount()
  })
})
