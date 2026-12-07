'use client'
import { cartDelivery, type WarehouseInfo } from '@/lib/warehouse'
import type { CartItem } from './CartProvider'
import { t } from '@/lib/dict'
import type { Locale } from '@/lib/routes'

/** fast: cases from the Croatian warehouse. slow: everything else (the shop's usual delivery time). */
export type DeliveryTimes = { fast: string; slow: string }

function lineName(i: CartItem, locale: Locale) {
  const name = locale === 'en' && i.nameEn ? i.nameEn : i.nameHr
  const colour = i.vi >= 0 ? (locale === 'en' && i.variantEn ? i.variantEn : i.variantHr) : ''
  return `${i.qty > 1 ? `${i.qty}× ` : ''}${name}${colour ? ` (${colour})` : ''}`
}

/**
 * Delivery for a Croatian cart. While no case has warehouse stock it renders `fallback` (the shop as it
 * always was). Otherwise: the fast time when every case is in stock, or a calm note naming the cases that
 * ship from abroad and their time.
 */
export function DeliveryNotice({ items, info, times, locale, fallback = null }: {
  items: CartItem[]
  info: WarehouseInfo
  times: DeliveryTimes
  locale: Locale
  fallback?: React.ReactNode
}) {
  const d = t(locale)
  const res = cartDelivery(items, info)
  if (res.kind === 'none') return <>{fallback}</>
  if (res.kind === 'fast') return <p className="text-xs text-mute">{d.deliveryTime}: {times.fast}</p>
  const slow = res.kind === 'slow' ? items.map((_, i) => i) : res.slow
  const pieces = slow.reduce((sum, i) => sum + items[i].qty * (items[i].parts?.length || info.sets[items[i].id]?.length || 1), 0)
  return (
    <div role="note" className="space-y-1 border-l-2 border-flame/60 pl-3 text-xs leading-relaxed text-bone/80">
      <p>{d.shipsFromAbroad(pieces, times.slow, slow.map((i) => lineName(items[i], locale)).join(', '))}</p>
      {res.kind === 'mixed' && <p>{d.restFromCroatia(times.fast)}</p>}
    </div>
  )
}
