import { SHOP_STAGING } from './shop-environment'

const origin = SHOP_STAGING ? '' : 'https://wa.me'
export const PHONE = SHOP_STAGING ? '' : '2348031350724'

export function buildWhatsAppLink(message?: string): string {
  if (!origin) return ''
  const trimmedMessage = message?.trim()
  return trimmedMessage
    ? `${origin}/${PHONE}?text=${encodeURIComponent(trimmedMessage)}`
    : `${origin}/${PHONE}`
}

export function buildWhatsAppShareLink(message: string): string {
  return origin ? `${origin}/?text=${encodeURIComponent(message)}` : ''
}
