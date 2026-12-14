import { TROVARA_WEBSITE_URL } from './public-links'

export const FARM_ORIGIN = (import.meta.env.VITE_PUBLIC_MARKETING_URL || TROVARA_WEBSITE_URL).replace(
  /\/+$/,
  '',
)

export const FARM_PRODUCTS_URL = `${FARM_ORIGIN}/products`

// Editorial links only. Stock, prices and basket contents always come from the Shop API.
export const farmProduce = [
  { id: 'plantain', name: 'Plantain', art: 'green' },
  { id: 'coconut', name: 'Coconut', art: 'open-coconut' },
  { id: 'eggs', name: 'Eggs', art: 'nesting' },
  { id: 'palm-oil', name: 'Palm oil', art: 'palm' },
  { id: 'poultry', name: 'Pasture-raised chicken', art: 'hen' },
]

export function productImage(name: string): string | null {
  const lower = name.toLowerCase()
  if (/\btomato(?:es)?\b/.test(lower)) return '/images/products/trovara-fresh-tomatoes.webp'
  let art: string | undefined
  if (lower.includes('plantain')) {
    if (lower.includes('flour')) art = 'flour'
    else if (/\bripe\b/.test(lower)) art = 'ripe'
  } else if (lower.includes('coconut')) {
    if (lower.includes('oil')) art = 'coconut-oil'
    else if (lower.includes('flour')) art = 'coconut-flour'
    else if (lower.includes('milk')) art = 'milk'
    else if (lower.includes('chips')) art = 'chips'
  } else if (lower.includes('palm')) art = lower.includes('oil') ? 'bottle' : 'palm'
  else if (/\beggs?\b/.test(lower)) art = 'egg'
  else if (lower.includes('chicken')) art = 'hen'
  art ??= farmProduce.find(({ id }) => lower.includes(id))?.art
  return art ? `/images/products/story-${art}.webp` : null
}
