'use client'
import Link from 'next/link'
import { useCart, useMarket } from './CartProvider'
import { CartLines, FreeShippingBar } from './CartLines'
import { cartHasFreeShipping } from '@/lib/setovi'
import { href, type Locale } from '@/lib/routes'
import { t } from '@/lib/dict'
import { PageHead } from './PageHead'
import { DeliveryNotice, type DeliveryTimes } from './DeliveryNotice'
import { EMPTY_WAREHOUSE, type WarehouseInfo } from '@/lib/warehouse'

export function CartView({ locale, warehouse = EMPTY_WAREHOUSE, times }: { locale: Locale; warehouse?: WarehouseInfo; times?: DeliveryTimes }) {
  const { items, subtotal, discount, shipping } = useCart()
  const { fmt, market } = useMarket()
  const money = (cents: number, l: string) => fmt(cents, l)
  const d = t(locale)
  const net = Math.max(0, subtotal - discount)
  const ship = cartHasFreeShipping(items) || subtotal >= shipping.freeThresholdCents ? 0 : shipping.shippingCents
  return (
    <>
    <PageHead eyebrow={d.footerShop} title={d.cart} />
    <div className="container-x">
      {items.length === 0 ? (
        <div className="mt-16 flex flex-col items-start gap-6">
          <p className="text-mute">{d.emptyCart}</p>
          <Link href={href(locale, 'shop')} className="btn">{d.continueShopping}</Link>
        </div>
      ) : (
        <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_380px]">
          <div className="border-t border-line"><CartLines locale={locale} /></div>
          <aside className="card h-fit space-y-4 p-6 lg:sticky lg:top-24">
            <FreeShippingBar locale={locale} />
            <div className="flex justify-between text-sm"><span className="text-mute">{d.subtotal}</span><span className="tabular-nums">{money(subtotal, locale)}</span></div>
            {discount > 0 && <div className="flex justify-between text-sm"><span className="text-mute">{d.discount}</span><span className="tabular-nums">{money(-discount, locale)}</span></div>}
            <div className="flex justify-between text-sm"><span className="text-mute">{d.shipping} ({market.id === 'us' ? 'US' : 'HR'})</span><span className="tabular-nums">{ship ? money(ship, locale) : d.free}</span></div>
            {market.id !== 'us' && times && <DeliveryNotice items={items} info={warehouse} times={times} locale={locale} />}
            <div className="flex justify-between border-t border-line pt-4 font-medium"><span>{d.total}</span><span className="tabular-nums">{money(subtotal - discount + ship, locale)}</span></div>
            <Link href={href(locale, 'checkout')} className="btn w-full">{d.goToCheckout}</Link>
          </aside>
        </div>
      )}
    </div>
    </>
  )
}
