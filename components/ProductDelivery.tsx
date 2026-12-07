'use client'
import { useEffect, useState } from 'react'

/** BuyBox announces the picked colour so the delivery line under the price can follow it. */
export const VARIANT_PICK_EVENT = 'fc:variant-pick'
export type VariantPick = { productId: number; vi: number }

/**
 * Delivery time under the price on a Croatian product page. inStock has one entry per colour
 * (or a single entry for a case without colours and for a set). Only rendered while some case has stock.
 */
export function ProductDelivery({ productId, label, fast, slow, inStock, initial }: {
  productId: number
  label: string
  fast: string
  slow: string
  inStock: boolean[]
  initial: number
}) {
  const [vi, setVi] = useState(initial)
  useEffect(() => {
    const onPick = (e: Event) => {
      const pick = (e as CustomEvent<VariantPick>).detail
      if (pick?.productId === productId) setVi(pick.vi)
    }
    window.addEventListener(VARIANT_PICK_EVENT, onPick)
    return () => window.removeEventListener(VARIANT_PICK_EVENT, onPick)
  }, [productId])
  const fastNow = inStock.length === 1 ? inStock[0] : !!inStock[vi]
  return <p className="mt-2 text-xs text-mute">{label}: {fastNow ? fast : slow}</p>
}
