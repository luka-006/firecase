import type { Metadata } from 'next'
import { CheckoutForm } from '@/components/CheckoutForm'
import { getActiveProducts } from '@/lib/products'
import { getUser } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getSettings } from '@/lib/settings'
import { EU_COUNTRIES } from '@/lib/config'
import { CHECKOUT_UPSELL } from '@/lib/commerce'
import { pageLocale } from '@/lib/routes'
import { marketFor } from '@/lib/market'
import { t } from '@/lib/dict'
import { PageHead } from '@/components/PageHead'
import { getWarehouseInfo } from '@/lib/warehouse-db'

export const metadata: Metadata = { title: 'Blagajna · Checkout', robots: { index: false } }

export default async function Checkout({ params }: { params: Promise<{ locale: string }> }) {
  const segment = (await params).locale
  const locale = pageLocale(segment)
  const [s, user, products, warehouse] = await Promise.all([getSettings(), getUser(), getActiveProducts(), getWarehouseInfo()])
  // The US shop delivers to the US only; the euro shop keeps Croatia and the EU.
  const us = marketFor(segment, s).id === 'us'
  let defaults: Record<string, string> = {}
  if (user) {
    const [u] = await sql<Record<string, string>[]>`select name, email, phone, address, city, postal, country from users where id = ${user.id}`
    defaults = u ?? {}
  }
  const names = new Intl.DisplayNames([locale], { type: 'region' })
  const codes = us ? ['US'] : s.shipEu ? EU_COUNTRIES : ['HR']
  // A saved address from another country is not offered in the US shop (and the other way round).
  if (us !== (defaults.country === 'US')) defaults = { ...defaults, country: '', address: '', city: '', postal: '' }
  const countries = codes.map((c) => ({ code: c, name: names.of(c) ?? c })).sort((a, b) => (a.code === 'HR' ? -1 : b.code === 'HR' ? 1 : a.name.localeCompare(b.name)))
  return (
    <>
    <PageHead eyebrow={t(locale).footerShop} title={t(locale).checkout} />
    <div className="container-x">
      <CheckoutForm locale={locale} defaults={defaults} loggedIn={!!user} countries={countries}
        ship={{ shippingCents: s.shippingCents, freeThresholdCents: s.freeThresholdCents, euShippingCents: s.euShippingCents, usShippingCents: s.usShippingCents, usFreeThresholdCents: s.usFreeThresholdCents }}
        delivery={us ? s.deliveryUs : locale === 'en' ? s.deliveryEn : s.deliveryHr}
        warehouse={us ? undefined : warehouse}
        times={us ? undefined : locale === 'en' ? { fast: s.deliveryStockEn, slow: s.deliveryEn } : { fast: s.deliveryStockHr, slow: s.deliveryHr }}
        upsellProducts={(CHECKOUT_UPSELL ? products : []).slice(0, 8).map((p) => ({
          id: p.id, slug: p.slug, nameHr: p.nameHr, nameEn: p.nameEn, image: p.images[0] ?? '', priceCents: p.priceCents,
          vi: p.variants.length ? 0 : -1, variantHr: p.variants[0]?.hr ?? '', variantEn: p.variants[0]?.en ?? '',
        }))} />
    </div>
    </>
  )
}
