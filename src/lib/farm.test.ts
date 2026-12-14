import { describe, expect, it } from 'vitest'
import { productImage } from './farm'

describe('Shop product art', () => {
  it.each([
    ['Unripe plantain', 'green'],
    ['Ripe plantain', 'ripe'],
    ['Plantain flour', 'flour'],
    ['Coconut', 'open-coconut'],
    ['Coconut oil', 'coconut-oil'],
    ['Coconut flour', 'coconut-flour'],
    ['Coconut milk', 'milk'],
    ['Coconut chips', 'chips'],
    ['Palm oil', 'bottle'],
    ['Eggs', 'egg'],
    ['Pasture-raised chicken', 'hen'],
  ])('uses the right local cutout for %s', (product, art) => {
    expect(productImage(product)).toBe(`/images/products/story-${art}.webp`)
  })

  it('keeps the existing tomatoes image and leaves unknown products unillustrated', () => {
    expect(productImage('Tomatoes')).toBe('/images/products/trovara-fresh-tomatoes.webp')
    expect(productImage('Mixed vegetables')).toBeNull()
  })
})
