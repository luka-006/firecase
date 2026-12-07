import { notFound, permanentRedirect } from 'next/navigation'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { BuyBox, Gallery } from '@/components/ProductClient'
import { buildableCase, soldOnlyInSet } from '@/lib/set-builder'
import { ProductReviews } from '@/components/ProductReviews'
import { Stars, formatRating } from '@/components/Stars'
import { ChevronIcon } from '@/components/icons'
import { canonicalSlugForAlias, getActiveProducts, getProductBySlug, getProductsByIdsAll } from '@/lib/products'
import { setRefBlocked } from '@/lib/set-order'
import { pickedVariantIndex } from '@/lib/manual-set'
import { quoteSet } from '@/lib/setovi'
import { getProductReviewBundle } from '@/lib/reviews'
import { ProductCard } from '@/components/ProductCard'
import { getSettings } from '@/lib/settings'
import { money } from '@/lib/money'
import { marketCents, marketFor } from '@/lib/market'
import { href, type Locale, pageLocale } from '@/lib/routes'
import { loc } from '@/lib/types'
import { t } from '@/lib/dict'
import { SITE_URL } from '@/lib/config'
import { baseOpenGraph, lighterModels, productMetaDescription, productSeoTitle } from '@/lib/seo'
import { isOptionSoldOut, isSoldOut } from '@/lib/stock'
import { publicVariants } from '@/lib/variants'
import { getWarehouseInfo } from '@/lib/warehouse-db'
import { pieceInStock, warehouseActive, wkey } from '@/lib/warehouse'
import { ProductDelivery } from '@/components/ProductDelivery'

export const revalidate = 300
export function generateStaticParams() {
  return []
}

type Props = { params: Promise<{ locale: string; slug: string }> }

async function productOrRedirect(locale: Locale, slug: string) {
  const product = await getProductBySlug(slug)
  if (product) return product
  const next = await canonicalSlugForAlias(slug)
  if (next) permanentRedirect(href(locale, 'product', next))
  return null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: segment, slug } = await params
  const locale = pageLocale(segment)
  const [p, s] = await Promise.all([productOrRedirect(pageLocale(locale), slug), getSettings()])
  if (!p) return {}
  const l = pageLocale(locale)
  const name = loc(p, 'name', l)
  const models = p.kind === 'set' ? [] : lighterModels([...p.variants.map((v) => `${v.hr || ''} ${v.en || ''}`), p.fits, p.nameHr, p.shortHr])
  const title = productSeoTitle(name, models, l)
  const description = productMetaDescription({
    locale: l,
    name,
    short: loc(p, 'short', l),
    material: loc(p, 'material', l),
    variants: p.variants,
    fits: p.fits,
    delivery: l === 'en' ? s.deliveryEn : s.deliveryHr,
  })
  return {
    title,
    description,
    // A child openGraph replaces the layout's one, so the shared fields are repeated here.
    openGraph: {
      ...baseOpenGraph(l),
      title: `${title} | Firecase`,
      description,
      url: href(l, 'product', p.slug),
      images: p.images[0] ? [{ url: p.images[0], alt: name }] : undefined,
    },
    alternates: { canonical: href(l, 'product', slug), languages: { hr: href('hr', 'product', slug), en: href('en', 'product', slug), 'x-default': href('hr', 'product', slug) } },
  }
}

export default async function ProductPage({ params }: Props) {
  const { locale: l, slug } = await params
  const locale = pageLocale(l)
  const [p, s, all] = await Promise.all([productOrRedirect(locale, slug), getSettings(), getActiveProducts()])
  if (!p) notFound()
  // US shop: dollar prices (euro price × rate, up to .99), US delivery in the structured data.
  const m = marketFor(l, s)
  const us = m.id === 'us'
  const price = (eurCents: number) => marketCents(eurCents, m)
  const show = (eurCents: number) => money(price(eurCents), locale, m.currency)
  const setRefs = p.kind === 'set' ? (p.setItems ?? []) : []
  const setParts = setRefs.length ? await getProductsByIdsAll([...new Set(setRefs.map((item) => item.productId))]) : []
  const included = setRefs.map((ref) => setParts.find((item) => item.id === ref.productId) ?? null)
  const quote = p.kind === 'set'
    ? quoteSet(p.priceCents, included.map((item) => item
      ? { priceCents: item.priceCents, costCents: item.costCents ?? null }
      : { priceCents: 0, costCents: null, missing: true }))
    : null
  const setBlocked = p.kind === 'set' && setRefs.some((ref, index) => setRefBlocked(ref, included[index]))
  const reviewBundle = await getProductReviewBundle(p.id)
  // Croatian warehouse: the delivery time under the price follows the picked colour. Nothing shows while no case has stock.
  const warehouse = us ? null : await getWarehouseInfo()
  const stockLine = warehouse && warehouseActive(warehouse.stock)
    ? {
      inStock: p.kind === 'set'
        ? [pieceInStock(warehouse.stock, setRefs.map((ref) => ({ productId: ref.productId, variant: ref.colour ?? '' })))]
        : p.variants.length
          ? p.variants.map((v) => (warehouse.stock[wkey(p.id, v.hr)] ?? 0) > 0)
          : [(warehouse.stock[wkey(p.id)] ?? 0) > 0],
      initial: p.variants.length ? Math.max(0, p.variants.findIndex((_, i) => !isOptionSoldOut(p, i))) : -1,
    }
    : null
  const d = t(locale)
  // Plain cases go to the cart on their own and can also go into "Napravi svoj set" (only into a set while SINGLE_CASES_FOR_SALE is off); sets and engraved cases keep their own button.
  const setOnly = soldOnlyInSet(p)
  // A plain case sold on its own can still be put into a set from its page.
  const setPart = !setOnly && buildableCase(p)
  const crumb = p.kind === 'set'
    ? { href: href(locale, 'shop'), label: d.sets }
    : setOnly
      ? { href: href(locale, 'build'), label: d.buildSet }
      : { href: href(locale, 'shop'), label: d.allCases }
  const related = all.filter((x) => x.id !== p.id).slice(0, 3)
  const name = loc(p, 'name', locale)
  const soldOut = isSoldOut(p) || setBlocked
  const desc = loc(p, 'desc', locale)
  const material = loc(p, 'material', locale)
  const safety = loc(p, 'safety', locale)
  const lowest = p.lowest30 ?? p.priceCents
  const img = (u: string) => (u.startsWith('http') ? u : SITE_URL + u)
  const days = ((us ? s.deliveryUs : s.deliveryHr).match(/\d+/g) ?? ['8', '16']).map(Number)
  const jsonLd = [{
    '@context': 'https://schema.org', '@type': 'Product', name, image: p.images.map(img), description: loc(p, 'short', locale) || desc.slice(0, 300),
    sku: p.sku || String(p.id), brand: { '@type': 'Brand', name: 'Firecase' }, category: locale === 'en' ? 'Lighter cases' : 'Futrole za upaljače',
    ...(reviewBundle.count > 0 ? {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: Number(formatRating(reviewBundle.average)),
        reviewCount: reviewBundle.count,
        bestRating: 5,
        worstRating: 1,
      },
    } : {}),
    offers: {
      '@type': 'Offer', priceCurrency: m.currency.toUpperCase(), price: (price(p.priceCents) / 100).toFixed(2), url: SITE_URL + href(locale, 'product', p.slug),
      availability: soldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition',
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: us
          ? { '@type': 'MonetaryAmount', value: (p.freeShipping || price(p.priceCents) >= s.usFreeThresholdCents ? 0 : s.usShippingCents / 100).toFixed(2), currency: m.currency.toUpperCase() }
          : { '@type': 'MonetaryAmount', value: (p.freeShipping || p.priceCents >= s.freeThresholdCents ? 0 : s.shippingCents / 100).toFixed(2), currency: 'EUR' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: us ? 'US' : 'HR' },
        deliveryTime: { '@type': 'ShippingDeliveryTime', handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 2, unitCode: 'DAY' },
          transitTime: { '@type': 'QuantitativeValue', minValue: days[0], maxValue: days[1] ?? days[0], unitCode: 'DAY' } },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy', applicableCountry: us ? 'US' : 'HR', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 14, returnMethod: 'https://schema.org/ReturnByMail', returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      },
    },
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Firecase', item: SITE_URL + href(locale, 'home') },
      { '@type': 'ListItem', position: 2, name: crumb.label, item: SITE_URL + crumb.href },
      { '@type': 'ListItem', position: 3, name, item: SITE_URL + href(locale, 'product', p.slug) },
    ],
  }]
  const Row = ({ title, children, open }: { title: string; children: React.ReactNode; open?: boolean }) => (
    <details className="group border-b border-line py-5" open={open}>
      <summary className="flex items-center justify-between font-mono text-xs font-medium uppercase tracking-[0.16em]">{title}<ChevronIcon className="size-4 text-mute transition duration-300 group-open:rotate-180" /></summary>
      <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-mute">{children}</div>
    </details>
  )

  return (
    <div className="container-x pt-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <nav className="mb-8 text-xs text-mute"><Link href={crumb.href} className="hover:text-bone">{crumb.label}</Link> <span className="mx-1.5">/</span> {name}</nav>
      <div className="grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-16">
        <Gallery images={p.images} alt={name} portrait={p.kind === 'set'} />
        <div className="lg:sticky lg:top-24 lg:self-start">
          <p className="eyebrow">Firecase</p>
          <h1 className="h-display mt-4 text-3xl leading-[1.02] sm:text-5xl">{name}</h1>
          <div className="mt-5 flex items-baseline gap-3">
            <span className={`font-mono text-2xl tabular-nums ${p.compareCents ? 'text-flame-2' : ''}`}>{show(p.priceCents)}</span>
            {p.compareCents && <span className="text-mute line-through tabular-nums">{show(p.compareCents)}</span>}
          </div>
          {stockLine && (
            <ProductDelivery productId={p.id} label={d.deliveryTime} inStock={stockLine.inStock} initial={stockLine.initial}
              fast={locale === 'en' ? s.deliveryStockEn : s.deliveryStockHr} slow={locale === 'en' ? s.deliveryEn : s.deliveryHr} />
          )}
          {reviewBundle.count > 0 && (
            <a href="#recenzije" className="mt-4 inline-flex items-center gap-2">
              <Stars value={reviewBundle.average} label={d.reviewOutOf5(formatRating(reviewBundle.average))} className="size-3.5" />
              <span className="font-mono text-xs text-mute">{formatRating(reviewBundle.average)} · {d.reviewCount(reviewBundle.count)}</span>
            </a>
          )}
          {p.compareCents && <p className="mt-1 text-xs text-mute">{d.lowest30}: {show(lowest)}</p>}
          {quote?.separateCents != null && <p className="mt-1 text-sm text-mute">{d.setSeparate(money(us ? included.reduce((sum, item) => sum + (item ? price(item.priceCents) : 0), 0) : quote.separateCents, locale, m.currency))}</p>}
          {p.kind === 'set' && p.freeShipping && <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-flame">{d.setFreeShip}</p>}
          {p.kind === 'set' && p.sizeMix && <p className="mt-3 text-sm text-bone/80"><span className="text-mute">{d.setSizes}: </span>{p.sizeMix}</p>}
          {loc(p, 'short', locale) && <p className="mt-6 leading-relaxed text-bone/70">{loc(p, 'short', locale)}</p>}
          {p.kind === 'set' && (
            <div className="mt-8">
              <p className="label">{d.setIncludes}</p>
              <ul className="mt-3 divide-y divide-line border-y border-line">
                {included.map((item, index) => {
                  const ref = setRefs[index]
                  const name = item ? loc(item, 'name', locale) : ref.slug
                  const vi = item && ref.colour ? pickedVariantIndex(item.variants, ref) : -1
                  const v = vi >= 0 ? item?.variants[vi] : undefined
                  const colour = v ? (locale === 'en' && v.en ? v.en : v.hr) : ''
                  const photo = v?.image || item?.images[0]
                  return (
                    <li key={`${ref.productId}-${index}`} className="flex items-center gap-3 py-3">
                      <span className="relative size-14 shrink-0 overflow-hidden bg-ink-3">
                        {photo && <Image src={photo} alt="" fill sizes="56px" className="object-cover" />}
                      </span>
                      {item?.active ? (
                        <Link href={href(locale, 'product', item.slug)} className="min-w-0 flex-1 text-sm hover:text-flame">{name}{colour && <span className="text-mute"> · {colour}</span>}</Link>
                      ) : (
                        <span className="min-w-0 flex-1 text-sm">{name}{colour && <span className="text-mute"> · {colour}</span>}</span>
                      )}
                      <span className="font-mono text-sm tabular-nums">{item ? show(item.priceCents) : '—'}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <div className="mt-8">
            <BuyBox locale={locale} setOnly={setOnly} setPart={setPart} product={{ id: p.id, slug: p.slug, nameHr: p.nameHr, nameEn: p.nameEn, image: p.images[0] ?? '', priceCents: p.priceCents, variants: publicVariants(p.variants), stock: soldOut ? 0 : p.stock, freeShipping: p.freeShipping, engrave: p.engrave === true && p.kind !== 'set' }} />
          </div>
          <div className="mt-8 border-t border-line">
            {desc && <Row title={d.description} open>{desc}</Row>}
            {(material || p.sku) && (
              <Row title={d.details}>
                {material && <>{d.material}: {material}{'\n'}</>}
                {p.sku && <>{d.sku}: {p.sku}</>}
              </Row>
            )}
            <Row title={d.productSafety}>
              {p.manufacturer && <>{d.manufacturer}: {p.manufacturer}{'\n'}</>}
              {p.euResponsible && <>{d.euResponsible}: {p.euResponsible}{'\n'}</>}
              {safety ? <>{d.safetyInfo}: {safety}</> : null}
              {!p.manufacturer && !p.euResponsible && !safety && '—'}
            </Row>
          </div>
        </div>
      </div>
      <ProductReviews locale={locale} count={reviewBundle.count} average={reviewBundle.average} reviews={reviewBundle.reviews} />
      {related.length > 0 && (
        <section className="pt-28 md:pt-40">
          <h2 className="h-display mb-10 text-3xl leading-none sm:text-5xl" data-reveal>{d.related}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-12 md:gap-x-6 lg:grid-cols-3">
            {related.map((r, i) => <ProductCard key={r.id} p={r} locale={locale} delay={i * 90} />)}
          </div>
        </section>
      )}
    </div>
  )
}
