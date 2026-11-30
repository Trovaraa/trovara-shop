import { describe, expect, it, vi } from 'vitest'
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

describe('Order delivery receipt API', () => {
  it('posts the Yes confirmation using the signed-in Shop request', async () => {
    const deliveryVerification = {
      dispatch: null,
      customer: { recordedAt: '2099-05-12T12:00:00Z', items: [{ orderItemId: 'line-1', quantity: 2 }] },
    }
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ csrfToken: 'delivery-token' }))
      .mockResolvedValueOnce(Response.json({ deliveryVerification }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      await shopApi.session()
      await expect(shopApi.confirmDelivery('order-1')).resolves.toEqual({ deliveryVerification })
      const [path, options] = fetchMock.mock.calls[1]
      expect(String(path)).toMatch(/\/orders\/order-1\/delivery-receipt$/)
      expect(options).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify({ confirmed: true }) })
      expect(new Headers(options?.headers).get('X-CSRF-Token')).toBe('delivery-token')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
