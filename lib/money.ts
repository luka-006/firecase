import type { Locale } from './routes'
import type { Currency } from './market'

// Same rules as formatCents in lib/market.ts. Kept here without a value import so node tests load this file alone.
const formats = new Map<string, Intl.NumberFormat>()
function fmt(locale: Locale, currency: Currency, whole: boolean) {
  // An unknown locale falls back to hr, so a bad URL can never crash price formatting.
  const tag = currency === 'usd' ? 'en-US' : locale === 'en' ? 'en-IE' : 'hr-HR'
  const key = `${tag}:${currency}:${whole}`
  let f = formats.get(key)
  if (!f) {
    f = new Intl.NumberFormat(tag, { style: 'currency', currency: currency.toUpperCase(), ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) })
    formats.set(key, f)
  }
  return f
}

/** Cents in the given currency (euros unless said otherwise). */
export const money = (cents: number, locale: Locale = 'hr', currency: Currency = 'eur') => fmt(locale, currency, false).format(cents / 100)

/** Round amounts, for thresholds such as 40 €. */
export function euros(cents: number, locale: Locale = 'hr', currency: Currency = 'eur') {
  return cents % 100 === 0 ? fmt(locale, currency, true).format(cents / 100) : money(cents, locale, currency)
}

// "12.34" format za fiskalizaciju
export const amountDot = (cents: number) => (cents / 100).toFixed(2)

export function zagrebParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Zagreb',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d)
  const g = (t: string) => parts.find((p) => p.type === t)!.value
  return { year: g('year'), month: g('month'), day: g('day'), hour: g('hour') === '24' ? '00' : g('hour'), minute: g('minute'), second: g('second') }
}

export function formatDateTime(d: Date | string, locale: Locale = 'hr') {
  return new Intl.DateTimeFormat(locale === 'hr' ? 'hr-HR' : 'en-GB', {
    timeZone: 'Europe/Zagreb', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(d))
}
