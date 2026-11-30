import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAllowedPaystackCheckoutUrl, shopApi } from './shop'

describe('Paystack checkout destination', () => {
  it('accepts only the documented HTTPS checkout origin', () => {
    expect(isAllowedPaystackCheckoutUrl('https://checkout.paystack.com/abc')).toBe(true)
    expect(isAllowedPaystackCheckoutUrl('https://checkout.paystack.com:443/abc')).toBe(true)
  })
  it.each([
    'https://other.paystack.com/abc', 'https://paystack.com/abc',
    'https://checkout.paystack.com.evil.example/abc', 'https://checkout.paystack.com@evil.example/abc',
    'https://user:password@checkout.paystack.com/abc', 'https://checkout.paystack.com:8443/abc',
    'http://checkout.paystack.com/abc', 'javascript:alert(1)', '//checkout.paystack.com/abc', '',
  ])('rejects untrusted or ambiguous destination %s', value => {
    expect(isAllowedPaystackCheckoutUrl(value)).toBe(false)
  })
})

describe('Shop CSRF token refresh', () => {
  afterEach(() => {
    document.cookie = 'trovara_shop_csrf=; Max-Age=0; Path=/'
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('uses the current same-origin cookie after another tab rotates the session token', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ csrfToken: 'cached-response-token' }))
      .mockResolvedValueOnce(Response.json({ basket: {} }))
    vi.stubGlobal('fetch', fetchMock)
    await shopApi.session()
    document.cookie = 'trovara_shop_csrf=current-cookie-token; Path=/'
    await shopApi.saveBasket({ items: [], familyBasketActive: false })

    const headers = new Headers(fetchMock.mock.calls[1]?.[1]?.headers)
    expect(headers.get('X-CSRF-Token')).toBe('current-cookie-token')
  })

  it('posts order receipt quantities with the shop session and CSRF token', async () => {
    const items = [{ orderItemId: 'line-1', quantity: 0 }]
    const deliveryVerification = { dispatch: null, customer: { recordedAt: '2099-05-12T12:00:00Z', items } }
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ csrfToken: 'receipt-token' }))
      .mockResolvedValueOnce(Response.json({ deliveryVerification }))
    vi.stubGlobal('fetch', fetchMock)
    document.cookie = 'trovara_shop_csrf=receipt-token; Path=/'
    await shopApi.session()

    await expect(shopApi.confirmDeliveryReceipt('order-1', items)).resolves.toEqual({ deliveryVerification })
    const [path, options] = fetchMock.mock.calls[1]
    expect(String(path)).toMatch(/\/orders\/order-1\/delivery-receipt$/)
    expect(options).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify({ items }) })
    expect(new Headers(options?.headers).get('X-CSRF-Token')).toBe('receipt-token')
  })

  it('does not send the same-origin cookie token to a separately configured API', async () => {
    vi.stubEnv('VITE_SHOP_API_URL', 'https://api.example.test/shop')
    vi.resetModules()
    const { shopApi: separateApi } = await import('./shop')
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ csrfToken: 'separate-api-token' }))
      .mockResolvedValueOnce(Response.json({ basket: {} }))
    vi.stubGlobal('fetch', fetchMock)
    document.cookie = 'trovara_shop_csrf=only-for-this-origin; Path=/'
    await separateApi.session()
    await separateApi.saveBasket({ items: [], familyBasketActive: false })

    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.example.test/shop/basket')
    const headers = new Headers(fetchMock.mock.calls[1]?.[1]?.headers)
    expect(headers.get('X-CSRF-Token')).toBe('separate-api-token')
  })
})
