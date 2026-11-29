/**
 * Firecase orders cases only on 1688. A case, or one of its colours, that is not on 1688 is not
 * shown in the shop and cannot be proposed. Import-free so tests run without Next.
 */

/** Postgres regex for a 1688 link, for checks inside SQL (used with ~*). */
export const SQL_1688_URL = '^https?://([^/]*\\.)?1688\\.com(/|$)'

export function is1688Url(url: string | null | undefined): boolean {
  const raw = (url || '').trim()
  if (!raw) return false
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return /(^|\.)1688\.com$/i.test(u.hostname)
  } catch {
    return false
  }
}

type SupplyVariant = { hr?: string; sup?: string | null }
export type Not1688 = { kind: 'link' } | { kind: 'colours'; colours: string[] }

/** What keeps a case off the shop, or null when its link and every colour's option are on 1688. */
export function not1688(p: { supplierUrl?: string | null; variants?: SupplyVariant[] | null }): Not1688 | null {
  if (!is1688Url(p.supplierUrl)) return { kind: 'link' }
  const colours = (p.variants ?? []).filter((v) => !(v.sup ?? '').trim()).map((v) => (v.hr ?? '').trim() || '?')
  return colours.length ? { kind: 'colours', colours } : null
}

export function not1688Hr(p: { supplierUrl?: string | null; variants?: SupplyVariant[] | null }): string | null {
  const r = not1688(p)
  if (!r) return null
  if (r.kind === 'link') return 'Naručujemo samo na 1688. Upišite 1688 link artikla, inače se futrola ne može objaviti.'
  return `Boja bez opcije na 1688: ${r.colours.join(', ')}. Upišite njezinu opciju s 1688 ili maknite boju.`
}

export function not1688En(p: { supplierUrl?: string | null; variants?: SupplyVariant[] | null }): string | null {
  const r = not1688(p)
  if (!r) return null
  if (r.kind === 'link') return 'Only 1688 cases: the supplier link must be a 1688 link'
  return `Only 1688 cases: no 1688 option for ${r.colours.join(', ')}`
}

/** Names of the cases in a set whose own link is not on 1688. */
export function setPartsNot1688(parts: { nameHr?: string; slug?: string; supplierUrl?: string | null }[]): string[] {
  return parts.filter((part) => !is1688Url(part.supplierUrl)).map((part) => part.nameHr || part.slug || '?')
}
