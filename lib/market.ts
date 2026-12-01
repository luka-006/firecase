/**
 * Two markets. "eu" is the shop as it always was: euros, delivery to Croatia and the EU.
 * "us" is the English shop in US dollars with delivery to the United States only.
 * Prices are stored in euros; a US price is the euro price times the rate set in admin,
 * rounded up to the next .99. Import-free so tests run without Next.
 */

export type MarketId = 'eu' | 'us'
export type Currency = 'eur' | 'usd'
export type Market = { id: MarketId; currency: Currency; usdRate: number }

export const EU_MARKET: Market = { id: 'eu', currency: 'eur', usdRate: 1 }

/** Cookie that remembers the market a visitor picked. Without it, US visitors get the US shop. */
export const MARKET_COOKIE = 'fc_market'

/** Internal path segment for the English shop in dollars. Public URLs stay /en/... */
export const US_SEGMENT = 'us'

export function usMarket(usdRate: number, currency: Currency = 'usd'): Market {
  if (currency === 'eur') return { id: 'us', currency: 'eur', usdRate: 1 }
  return { id: 'us', currency: 'usd', usdRate: usdRate > 0 ? usdRate : 1 }
}

/** The market a page renders: the US shop only when it is switched on in admin. */
export function marketFor(segment: string, s: { shipUs?: boolean; usdRate?: number; usCurrency?: Currency }): Market {
  return segment === US_SEGMENT && s.shipUs ? usMarket(s.usdRate ?? 1, s.usCurrency ?? 'usd') : EU_MARKET
}

/** Euro cents to US cents: times the rate, then up to the next .99 (8.79 becomes 8.99). */
export function toUsdCents(eurCents: number, usdRate: number): number {
  if (eurCents <= 0) return 0
  const dollars = (eurCents * usdRate) / 100
  return Math.round((Math.ceil(dollars + 0.01 - 1e-9) - 0.01) * 100)
}

/** A stored euro price in the market's currency. */
export function marketCents(eurCents: number, m: Market): number {
  return m.currency === 'usd' ? toUsdCents(eurCents, m.usdRate) : eurCents
}

const formats = new Map<string, Intl.NumberFormat>()
function format(locale: string, currency: Currency, whole: boolean) {
  const tag = currency === 'usd' ? 'en-US' : locale === 'en' ? 'en-IE' : 'hr-HR'
  const key = `${tag}:${currency}:${whole}`
  let f = formats.get(key)
  if (!f) {
    f = new Intl.NumberFormat(tag, {
      style: 'currency',
      currency: currency.toUpperCase(),
      ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    })
    formats.set(key, f)
  }
  return f
}

/** Amount already in the given currency, e.g. 899 usd → "$8.99", 799 eur (hr) → "7,99 €". */
export function formatCents(cents: number, locale: string, currency: Currency = 'eur'): string {
  return format(locale, currency, false).format(cents / 100)
}

/** Round amounts without decimals (40 € / $40), otherwise with cents. */
export function formatWhole(cents: number, locale: string, currency: Currency = 'eur'): string {
  return cents % 100 === 0 ? format(locale, currency, true).format(cents / 100) : formatCents(cents, locale, currency)
}

/** Which market a request gets: a remembered choice first, then the visitor's country. */
export function pickMarket(cookie: string | undefined, country: string | null | undefined): MarketId {
  if (cookie === 'us' || cookie === 'eu') return cookie
  return (country || '').toUpperCase() === 'US' ? 'us' : 'eu'
}
