import type { ShopDraftBasket } from './shop'

export type BasketDraft = Pick<ShopDraftBasket, 'items' | 'familyBasketActive'>
type BrowserBasket = BasketDraft & { expiresAt: number }

const storageKey = 'trovara.shop.guest-basket.v1'
const lifetime = 24 * 60 * 60 * 1000

export function readGuestBasket(): BrowserBasket | null {
  try {
    const entry = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (
      !entry || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now() ||
      entry.expiresAt > Date.now() + lifetime || typeof entry.familyBasketActive !== 'boolean' ||
      !Array.isArray(entry.items) || !entry.items.length || entry.items.length > 100
    ) return null

    const seen = new Set<string>()
    const items: BasketDraft['items'] = []
    for (const item of entry.items) {
      if (
        !item || typeof item.productId !== 'string' || !/^[a-z\d-]{1,64}$/i.test(item.productId) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 ||
        seen.has(item.productId)
      ) return null
      seen.add(item.productId)
      items.push({ productId: item.productId, quantity: item.quantity })
    }
    return { items, familyBasketActive: entry.familyBasketActive, expiresAt: entry.expiresAt }
  } catch {
    return null
  }
}

export function saveGuestBasket({ items, familyBasketActive }: BasketDraft): BrowserBasket {
  const entry = { items, familyBasketActive, expiresAt: Date.now() + lifetime }
  try {
    localStorage.setItem(storageKey, JSON.stringify(entry))
  } catch {
    // The reactive copy still survives sign-in in this tab.
  }
  return entry
}

export function removeGuestBasket(handled: BrowserBasket) {
  try {
    const current = readGuestBasket()
    // A verification tab may finish after another tab has saved a newer draft.
    if (current && current.expiresAt === handled.expiresAt && sameBasket(current, handled)) {
      localStorage.removeItem(storageKey)
    }
  } catch {
    // If storage is unavailable, there is no reliable browser copy to remove.
  }
}

export function sameBasket(first: BasketDraft, second: BasketDraft) {
  if (first.familyBasketActive !== second.familyBasketActive || first.items.length !== second.items.length) return false
  const quantities = new Map(first.items.map(({ productId, quantity }) => [productId, quantity]))
  return second.items.every(({ productId, quantity }) => quantities.get(productId) === quantity)
}
