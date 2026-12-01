/** Remembers the visitor's own language pick (header HR/EN switch); then nothing is redirected. */
export const LANG_COOKIE = 'fc_lang'

/** Countries that see the Croatian shop on firecase.net. Everyone else lands on /en. */
export const CROATIAN_COUNTRIES = ['HR', 'BA', 'RS', 'ME']

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|preview|lighthouse|headless/i

/**
 * A Croatian page opened from outside the site (ad, bio link, typed address) by a visitor
 * outside the Croatian-speaking countries goes to the same page in English. Not for bots
 * (search engines index both languages), not after a language pick, not on clicks inside the site.
 */
export function sendToEnglish(r: {
  method: string
  country: string | null
  langCookie: string | undefined
  userAgent: string | null
  referer: string | null
  host: string | null
  nextInternal: boolean
}): boolean {
  if (r.method !== 'GET' || r.nextInternal || r.langCookie) return false
  const country = (r.country ?? '').toUpperCase()
  if (!country || CROATIAN_COUNTRIES.includes(country)) return false
  if (!r.userAgent || BOT.test(r.userAgent)) return false
  if (r.referer && r.host) {
    try {
      if (new URL(r.referer).host === r.host) return false
    } catch {}
  }
  return true
}
