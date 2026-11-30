'use client'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { CART_STORAGE_KEY, UPSELL_SEEN_KEY, discountCentsFor } from '@/lib/commerce'
import { builtSetKey } from '@/lib/set-builder'
import { EU_MARKET, formatCents, marketCents, type Market } from '@/lib/market'
import { pixelTrack } from '@/lib/meta-pixel'

/** One case inside a set the customer built. Display fields only; checkout reprices from the database. */
export type SetPartLine = {
  id: number
  vi: number
  slug: string
  nameHr: string
  nameEn: string
  image: string
  priceCents: number
  variantHr: string
  variantEn: string
}

export type CartItem = {
  key: string
  id: number
  slug: string
  nameHr: string
  nameEn: string
  image: string
  priceCents: number
  vi: number
  variantHr: string
  variantEn: string
  engraving?: string
  engravingFont?: number
  qty: number
  freeShipping?: boolean
  /** Set the customer built ("Napravi svoj set"). id is 0 and priceCents is the discounted set price. */
  parts?: SetPartLine[]
  /** Tier discount shown on the cart line, in percent. */
  setPercent?: number
}

type Ctx = {
  items: CartItem[]
  count: number
  subtotal: number
  open: boolean
  setOpen: (v: boolean) => void
  add: (item: Omit<CartItem, 'key' | 'qty'>, qty?: number, opts?: { silent?: boolean; upsell?: boolean }) => void
  setQty: (key: string, qty: number) => void
  remove: (key: string) => void
  clear: () => void
  upsell: boolean
  discount: number
  /** Delivery price and free-delivery amount, already in the market's currency. */
  shipping: { shippingCents: number; freeThresholdCents: number }
  ready: boolean
  market: Market
}

const CartCtx = createContext<Ctx | null>(null)

let blockHydrate = false

export function wipeCartStorage() {
  blockHydrate = true
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ items: [], upsell: false }))
    sessionStorage.removeItem(UPSELL_SEEN_KEY)
  } catch {}
}

export function releaseCartHydrate() {
  blockHydrate = false
}

export function CartProvider({ children, shipping, market = EU_MARKET }: { children: React.ReactNode; shipping: Ctx['shipping']; market?: Market }) {
  const [items, setItems] = useState<CartItem[]>([])
  const [upsell, setUpsell] = useState(false)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (blockHydrate) {
      blockHydrate = false
      setItems([])
      setUpsell(false)
      setReady(true)
      return
    }
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) setItems(parsed)
        else {
          setItems(Array.isArray(parsed.items) ? parsed.items : [])
          setUpsell(!!parsed.upsell)
        }
      }
    } catch {}
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready) return
    try {
      const keep = items.length > 0 && upsell
      if (!items.length && upsell) setUpsell(false)
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ items, upsell: keep }))
    } catch {}
  }, [items, upsell, ready])

  const add: Ctx['add'] = useCallback((item, qty = 1, opts) => {
    const key = item.parts?.length
      ? builtSetKey(item.parts)
      : item.engraving ? `${item.id}:${item.vi}:${item.engraving}:${item.engravingFont ?? ''}` : `${item.id}:${item.vi}`
    setItems((prev) => {
      const found = prev.find((i) => i.key === key)
      if (found) return prev.map((i) => (i.key === key ? { ...i, ...item, qty: Math.min(99, i.qty + qty) } : i))
      return [...prev, { ...item, key, qty }]
    })
    if (opts?.upsell) setUpsell(true)
    if (!opts?.silent) setOpen(true)
    const en = typeof document !== 'undefined' && document.documentElement.lang === 'en'
    pixelTrack('AddToCart', {
      content_ids: [item.id ? String(item.id) : 'built-set'],
      content_name: en ? (item.nameEn || item.nameHr) : (item.nameHr || item.nameEn),
      content_type: 'product',
      value: (marketCents(item.priceCents, market) * qty) / 100,
      currency: market.currency.toUpperCase(),
    })
  }, [market])

  const setQty = useCallback((key: string, qty: number) => {
    setItems((prev) => (qty <= 0 ? prev.filter((i) => i.key !== key) : prev.map((i) => (i.key === key ? { ...i, qty: Math.min(99, qty) } : i))))
  }, [])
  const remove = useCallback((key: string) => setItems((prev) => prev.filter((i) => i.key !== key)), [])
  const clear = useCallback(() => {
    setItems([])
    setUpsell(false)
    wipeCartStorage()
  }, [])

  const value = useMemo(() => {
    const count = items.reduce((a, i) => a + i.qty, 0)
    // Cart lines keep euro prices; totals are in the market's currency, line by line, like checkout.
    const subtotal = items.reduce((a, i) => a + i.qty * marketCents(i.priceCents, market), 0)
    const discount = discountCentsFor(subtotal, count, upsell)
    return { items, count, subtotal, open, setOpen, add, setQty, remove, clear, shipping, ready, upsell, discount, market }
  }, [items, open, add, setQty, remove, clear, shipping, ready, upsell, market])

  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export function useCart() {
  const c = useContext(CartCtx)
  if (!c) throw new Error('useCart outside CartProvider')
  return c
}

/**
 * Prices for the shop the visitor is in. `price` turns a stored euro price into the market's
 * currency; `fmt` formats an amount that is already in it. Works outside the cart too.
 */
export function useMarket() {
  const c = useContext(CartCtx)
  const market = c?.market ?? EU_MARKET
  return useMemo(() => ({
    market,
    price: (eurCents: number) => marketCents(eurCents, market),
    fmt: (cents: number, locale: string) => formatCents(cents, locale, market.currency),
    /** Stored euro price, converted and formatted in one go. */
    show: (eurCents: number, locale: string) => formatCents(marketCents(eurCents, market), locale, market.currency),
  }), [market])
}
