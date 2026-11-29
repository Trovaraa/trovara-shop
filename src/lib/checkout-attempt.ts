const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

export async function checkoutAttemptSlot(accountId: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accountId))
  const scope = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `trovara-shop-pending-checkout:${scope}`
}

export function readCheckoutAttempt(slot: string) {
  try {
    const value = localStorage.getItem(slot)
    return value && uuidPattern.test(value) ? value : ''
  } catch {
    return ''
  }
}

export function readCheckoutOrder(slot: string) {
  try {
    const value = localStorage.getItem(slot)
    const id = value?.startsWith('order:') ? value.slice(6) : ''
    return uuidPattern.test(id) ? id : ''
  } catch {
    return ''
  }
}

export function rememberCheckoutOrder(slot: string, key: string, orderId: string) {
  if (!slot || !uuidPattern.test(orderId)) return
  try {
    const current = localStorage.getItem(slot)
    if (!current || current === key) localStorage.setItem(slot, `order:${orderId}`)
  } catch {
    // A signed-in shopper can still recover payment from order history.
  }
}

// The address, basket, quote and provider response live in memory only. On
// reload, OS looks up the random key using the signed-in account.
export async function getOrCreateCheckoutAttempt(slot: string, previousKey: string) {
  function claim() {
    const orderId = readCheckoutOrder(slot)
    if (orderId) return { orderId, key: '', existing: true }
    const existing = readCheckoutAttempt(slot)
    if (existing) return { orderId: '', key: existing, existing: true }
    const key = previousKey || crypto.randomUUID()
    localStorage.setItem(slot, key)
    if (localStorage.getItem(slot) !== key) throw new Error('Checkout could not be saved.')
    return { orderId: '', key, existing: false }
  }
  return navigator.locks ? navigator.locks.request(slot, claim) : claim()
}

export function clearCheckoutAttempt(slot: string, key: string, orderId: string) {
  try {
    const current = localStorage.getItem(slot)
    if (current === key || current === `order:${orderId}`) localStorage.removeItem(slot)
  } catch {
    // Leaving the key in storage can only reopen the same order.
  }
}
