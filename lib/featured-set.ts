/**
 * Highlighted set on the homepage (Božićni set). The block shows only when this set is a published
 * product, so the homepage stays as it is until the owner accepts and publishes the set.
 * Import-free so node --test can load it directly.
 */
export const FEATURED_SET_SLUG = 'bozicni-set'

type Ref = { productId: number; slug: string; colour?: string }

export type FeaturedSetRow = {
  id: number
  slug: string
  kind?: string | null
  active?: boolean
  priceCents: number
  images: string[] | null
  setItems?: Ref[] | null
}

export type FeaturedSet<T> = {
  set: T
  image: string
  /** Set price in the shop's currency. */
  priceCents: number
  /** Sum of the included cases bought one by one, or null when a case is missing or it would not be higher. */
  separateCents: number | null
  /** Included cases in set order, with the colour picked for the set. */
  parts: { ref: Ref; product: T }[]
}

/**
 * Finds the highlighted set in the published products. Null when it does not exist, is hidden,
 * is not a set, has no price or no photo. `price` turns stored euro cents into the shop's currency.
 */
export function pickFeaturedSet<T extends FeaturedSetRow>(
  products: T[],
  price: (eurCents: number) => number = (c) => c,
  slug: string = FEATURED_SET_SLUG,
): FeaturedSet<T> | null {
  const set = products.find((p) => p.slug === slug)
  if (!set || set.kind !== 'set' || set.active === false || !(set.priceCents > 0)) return null
  const image = (set.images ?? []).find((src) => typeof src === 'string' && src.length > 0)
  if (!image) return null
  const refs = Array.isArray(set.setItems) ? set.setItems : []
  const found = refs.map((ref) => ({ ref, product: products.find((p) => p.id === ref.productId && p.kind !== 'set' && p.active !== false) }))
  const parts = found.filter((item): item is { ref: Ref; product: T } => !!item.product)
  const priceCents = price(set.priceCents)
  const complete = refs.length > 0 && parts.length === refs.length
  const separate = complete ? parts.reduce((sum, item) => sum + price(item.product.priceCents), 0) : null
  return { set, image, priceCents, separateCents: separate != null && separate > priceCents ? separate : null, parts }
}
