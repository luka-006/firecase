import { Fragment } from 'react'
import Link from 'next/link'
import type { Metadata } from 'next'
import { BuildSetCard, cutoutsFirst } from '@/components/BuildSetCard'
import { CollectionIndex, type IndexItem } from '@/components/CollectionIndex'
import { FeaturedSet, type FeaturedSetCard } from '@/components/FeaturedSet'
import { ScrollCta } from '@/components/ScrollCta'
import { Mark } from '@/components/Mark'
import { ArrowIcon, PlusIcon } from '@/components/icons'
import { getActiveProducts } from '@/lib/products'
import { getHomepageReviews } from '@/lib/reviews'
import { ReviewsStrip } from '@/components/ProductReviews'
import { getSettings } from '@/lib/settings'
import { SELLER, SITE_URL } from '@/lib/config'
import { euros, money } from '@/lib/money'
import { marketCents, marketFor } from '@/lib/market'
import { notFound } from 'next/navigation'
import { href, isPageSegment, pageLocale, type Locale } from '@/lib/routes'
import { loc } from '@/lib/types'
import { t } from '@/lib/dict'
import { catalogueCases, catalogueSets, isSetProduct } from '@/lib/setovi'
import { hourSeed, interleaveSets, isOnSale, seededRandom, shuffle } from '@/lib/home-order'
import { pickFeaturedSet } from '@/lib/featured-set'
import { isLowStock, withLowStockFirst } from '@/lib/stock'
import { BUILD_SET_TIERS, buildableCase } from '@/lib/set-builder'
import { SOCIAL_PROFILES } from '@/lib/seo'

export const revalidate = 300

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = pageLocale((await params).locale)
  const en = locale === 'en'
  return {
    title: { absolute: en ? 'Firecase – Lighter cases' : 'Firecase – Futrole za upaljače' },
    alternates: { canonical: en ? '/en' : '/', languages: { hr: '/', en: '/en', 'x-default': '/' } },
  }
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const raw = (await params).locale
  // /index.php, /.env etc. skip proxy.ts and land here with a junk locale: answer 404, not 500.
  if (!isPageSegment(raw)) notFound()
  const locale: Locale = pageLocale(raw)
  const d = t(locale)
  const [products, s, homeReviews] = await Promise.all([getActiveProducts(), getSettings(), getHomepageReviews()])
  const m = marketFor(raw, s)
  // Stored euro prices in the shop's currency (dollars in the US shop).
  const show = (eurCents: number) => money(marketCents(eurCents, m), locale, m.currency)
  const toItem = (p: (typeof products)[number]): IndexItem => ({
    slug: p.slug,
    href: href(locale, 'product', p.slug),
    name: loc(p, 'name', locale),
    short: loc(p, 'short', locale),
    price: show(p.priceCents),
    compare: isOnSale(p) && p.compareCents ? show(p.compareCents) : undefined,
    image: p.images[0] ?? '',
    sizes: isSetProduct(p) ? '' : p.variants.length ? d.sizes(p.variants.length) : '',
    badge: isLowStock(p) ? d.lastPieces : '',
    set: isSetProduct(p),
    setLabel: isSetProduct(p) ? d.setBadge : '',
  })
  // The collection order rotates every hour (same order for everyone inside the hour, so the page
  // stays cacheable). Last pieces still come first; Promiješaj draws a new selection in the browser.
  const order = withLowStockFirst(shuffle([...catalogueCases(products), ...catalogueSets(products)], seededRandom(hourSeed())))
  const pool = interleaveSets(order.map(toItem))
  const items = pool.slice(0, 8)

  // Highlighted set (Božićni set). Nothing renders until the set is accepted and published in admin.
  const featured = pickFeaturedSet(products, (eurCents) => marketCents(eurCents, m))
  const fmt = (cents: number) => money(cents, locale, m.currency)
  const featuredCard: FeaturedSetCard | null = featured && {
    href: href(locale, 'product', featured.set.slug),
    image: featured.image,
    name: loc(featured.set, 'name', locale),
    lead: d.xmasLead,
    text: d.xmasText,
    badge: d.xmasBadge,
    parts: featured.parts.map(({ ref, product }) => {
      const v = ref.colour ? (product.variants ?? []).find((variant) => variant.hr === ref.colour) : undefined
      const colour = v ? (locale === 'en' && v.en ? v.en : v.hr) : ''
      return colour ? `${loc(product, 'name', locale)} · ${colour}` : loc(product, 'name', locale)
    }),
    price: fmt(featured.priceCents),
    separateLine: featured.separateCents != null ? d.setSeparate(fmt(featured.separateCents)) : '',
    saveLine: featured.separateCents != null ? d.xmasSave(fmt(featured.separateCents - featured.priceCents)) : '',
    freeShip: featured.set.freeShipping ? d.setFreeShip : '',
    cta: d.xmasCta,
  }
  // Real case photos for the "Napravi svoj set" block, in this hour's order.
  const buildPhotos = cutoutsFirst(shuffle(catalogueCases(products).filter(buildableCase), seededRandom(hourSeed() + 1)).map((p) => p.images[0] ?? ''))
  const n = (k: number) => String(k + (featuredCard ? 1 : 0)).padStart(2, '0')
  const freeLabel = m.id === 'us' ? euros(s.usFreeThresholdCents, locale, m.currency) : euros(s.freeThresholdCents, locale)
  const freeSetMin = BUILD_SET_TIERS.find((tier) => tier.freeShipping)?.min
  const faq: [string, string][] = [...d.faq.slice(0, 2), d.freeShipFaq(freeLabel, freeSetMin), ...d.faq.slice(2)]
  const ld = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: 'Firecase', url: SITE_URL, logo: `${SITE_URL}/icon-512.png`, email: SELLER.email, sameAs: SOCIAL_PROFILES },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Firecase', url: SITE_URL, inLanguage: locale === 'en' ? 'en' : 'hr' },
    {
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ]
  const idx = 'idx mr-3 align-top sm:mr-4'
  const words: [string, boolean][] = [...d.storyA.split(' ').map((w): [string, boolean] => [w, false]), ...d.storyB.split(' ').map((w): [string, boolean] => [w, true])]

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />

      <section className="relative -mt-16 overflow-hidden pt-16">
        <div className="gridlines pointer-events-none absolute inset-0" />
        <Mark outline animated body="#2c2c2c" className="pointer-events-none absolute -right-[6%] top-[11%] h-[56%] w-auto md:right-[3%] md:top-[9%] md:h-[96%]" />
        <div className="container-x relative flex min-h-[calc(100svh-6.5rem)] flex-col justify-end pb-14 pt-32 md:pb-20">
          <h1 className="md:max-w-[56%]">
            <span className="eyebrow rise block" style={{ ['--d' as string]: '0ms' }}>{d.heroEyebrow}</span>
            <span className="h-display mt-7 block text-[clamp(2.4rem,5.4vw,6rem)] leading-[0.94]">
              <span className="rise block" style={{ ['--d' as string]: '120ms' }}>{d.heroPre}</span>
              <span className="rise block" style={{ ['--d' as string]: '240ms' }}><span className="text-flame">{d.heroEm}</span> {d.heroPost}</span>
            </span>
          </h1>
          <span aria-hidden="true" className="rule-draw mt-12 block h-px bg-line" />
          <div className="rise flex flex-col gap-8 pt-8 md:flex-row md:items-end md:justify-between" style={{ ['--d' as string]: '420ms' }}>
            <p className="max-w-md text-[15px] leading-relaxed text-bone/65">{d.heroSub}</p>
            <Link id="hero-cta" href={href(locale, 'shop')} className="btn group self-start">{d.heroCta}<ArrowIcon className="size-4 transition duration-500 group-hover:translate-x-1" /></Link>
          </div>
        </div>
      </section>

      <FeaturedSet card={featuredCard} title={d.xmasT} index="01" />

      <section className="container-x pt-24 md:pt-40" aria-labelledby="kolekcija">
        {items.length ? (
          <CollectionIndex
            items={items}
            pool={pool}
            shuffleLabel={d.shuffle}
            shuffledLabel={d.shuffled}
            heading={<h2 id="kolekcija" className="h-display text-4xl leading-none sm:text-6xl"><span className={idx}>{n(1)}</span>{d.allCases}</h2>}
            viewAll={
              <Link href={href(locale, 'shop')} className="hidden items-center gap-3 font-mono text-[11px] uppercase tracking-[0.18em] text-bone/70 transition hover:text-bone sm:inline-flex">
                {d.viewAll} <ArrowIcon className="size-4" />
              </Link>
            }
          />
        ) : (
          <>
            <h2 id="kolekcija" className="h-display mb-10 text-4xl leading-none sm:text-6xl"><span className={idx}>{n(1)}</span>{d.allCases}</h2>
            <p className="text-mute">{d.noProducts}</p>
          </>
        )}
      </section>

      <section className="container-x pt-24 md:pt-40" aria-labelledby="napravi-set" data-home-build>
        <div className="mb-10 flex items-end justify-between gap-4" data-reveal>
          <h2 id="napravi-set" className="h-display text-4xl leading-none sm:text-6xl"><span className={idx}>{n(2)}</span>{d.buildSet}</h2>
        </div>
        <BuildSetCard locale={locale} images={buildPhotos} variant="home" />
      </section>

      <section className="sweep-host mt-28 bg-flame text-ink md:mt-44">
        <div className="container-x py-24 md:py-40">
          <p className="h-display max-w-6xl text-[clamp(1.9rem,5vw,4.8rem)] normal-case leading-[1.04]">
            {words.map(([w, dim], i) => (
              <Fragment key={i}>
                <span className={dim ? 'sw opacity-50' : 'sw'} style={{ ['--i' as string]: i }}>{w}</span>{' '}
              </Fragment>
            ))}
          </p>
        </div>
      </section>

      <ReviewsStrip locale={locale} reviews={homeReviews} />

      <section className="container-x pt-24 md:pt-40" aria-labelledby="faq">
        <div className="grid gap-10 md:grid-cols-12 md:gap-16">
          <h2 id="faq" className="h-display text-3xl leading-none sm:text-5xl md:col-span-4 md:sticky md:top-28 md:self-start" data-reveal>
            <span className={idx}>{n(3)}</span>{d.faqT}
          </h2>
          <div className="divide-y divide-line border-y border-line md:col-span-8">
            {faq.map(([q, a], i) => (
              <details key={q} className="group py-6" data-reveal>
                <summary className="flex items-center gap-5 text-base sm:text-lg">
                  <span className="font-mono text-xs text-mute">{String(i + 1).padStart(2, '0')}</span>
                  <span className="flex-1">{q}</span>
                  <PlusIcon className="size-4 shrink-0 text-mute transition duration-500 group-open:rotate-45" />
                </summary>
                <p className="mt-4 max-w-xl pl-[2.4rem] text-sm leading-relaxed text-bone/60">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <ScrollCta href={href(locale, 'shop')} label={d.heroCta} anchorId="hero-cta" />
    </>
  )
}
