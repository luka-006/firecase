import Image from 'next/image'
import Link from 'next/link'
import { ArrowIcon } from './icons'

export type FeaturedSetCard = {
  href: string
  image: string
  name: string
  lead: string
  text: string
  badge: string
  /** Included cases, e.g. "Marble · Zelena". */
  parts: string[]
  price: string
  /** "Zasebno 24,97 €", empty when the separate total is unknown. */
  separateLine: string
  /** "Uštedite 4,98 €", empty when there is nothing to save. */
  saveLine: string
  freeShip: string
  cta: string
}

/** Homepage block for the highlighted set. The page passes null until the set is published. */
export function FeaturedSet({ card, title, index }: { card: FeaturedSetCard | null; title: string; index: string }) {
  if (!card) return null
  return (
    <section className="container-x pt-24 md:pt-40" aria-labelledby="bozicni-set" data-home-featured-set>
      <div className="mb-10 flex items-end justify-between gap-4" data-reveal>
        <h2 id="bozicni-set" className="h-display text-4xl leading-none sm:text-6xl">
          <span className="idx mr-3 align-top sm:mr-4">{index}</span>{title}
        </h2>
      </div>
      <Link href={card.href} className="group/feature block min-w-0" data-reveal aria-label={`${card.name}, ${card.price}`}>
        <div className="frame transition-colors duration-500 group-hover/feature:bg-bone/25" style={{ ['--c' as string]: '26px' }}>
          <div className="frame-in relative inset-auto m-px overflow-hidden">
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_70%_at_20%_30%,rgb(208_138_46/0.16),transparent_70%)]" />
            <div className="relative grid gap-9 p-5 sm:p-8 lg:grid-cols-12 lg:items-center lg:gap-12 lg:p-12">
              <div className="relative aspect-square overflow-hidden bg-ink-3 lg:order-2 lg:col-span-7">
                <Image
                  src={card.image}
                  alt={card.name}
                  fill
                  sizes="(min-width: 1024px) 55vw, 100vw"
                  className="object-cover transition-transform duration-[1200ms] ease-[cubic-bezier(.16,1,.3,1)] group-hover/feature:scale-[1.03]"
                />
              </div>
              <div className="lg:order-1 lg:col-span-5">
                <p className="flex flex-wrap items-center gap-3">
                  <span className="sale-tag bg-flame px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-ink">{card.badge}</span>
                  {card.freeShip && <span className="eyebrow">{card.freeShip}</span>}
                </p>
                <h3 className="h-display mt-5 text-[2.6rem] leading-[0.92] sm:text-5xl">{card.lead}</h3>
                <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-bone/65">{card.text}</p>
                {card.parts.length > 0 && (
                  <ul className="mt-7 max-w-sm divide-y divide-line border-y border-line text-sm">
                    {card.parts.map((part, i) => (
                      <li key={`${i}-${part}`} className="flex items-center gap-4 py-2.5">
                        <span className="font-mono text-xs text-mute">{String(i + 1).padStart(2, '0')}</span>
                        <span className="min-w-0 truncate">{part}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-7 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className="font-mono text-3xl tabular-nums text-flame-2">{card.price}</span>
                  {card.separateLine && <span className="text-sm text-mute">{card.separateLine}</span>}
                </div>
                {card.saveLine && <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-flame">{card.saveLine}</p>}
                <span className="btn mt-9 w-full sm:w-auto">
                  {card.cta}
                  <ArrowIcon className="size-4 transition duration-500 group-hover/feature:translate-x-1" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </Link>
    </section>
  )
}
