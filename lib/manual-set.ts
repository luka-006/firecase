// Sets the owner puts together by hand in admin. Pure functions: the admin form (client) and the save action (server) both use them.
import type { SetItemRef } from './setovi'
import type { Variant } from './types'

export const MANUAL_SET_MIN = 2
export const MANUAL_SET_MAX = 10

/** One case in the set. colour is the Croatian colour name of the case, empty when the case has no colours. */
export type SetPick = { productId: number; colour: string }

export type SetCase = {
  id: number
  slug: string
  nameHr: string
  kind?: string | null
  fits: string
  priceCents: number
  costCents: number | null
  images: string[]
  euResponsible?: string
  variants: Pick<Variant, 'hr' | 'image'>[]
}

export function parsePicks(raw: string): SetPick[] | null {
  let value: unknown
  try { value = JSON.parse(raw) } catch { return null }
  if (!Array.isArray(value) || value.length > 50) return null
  const out: SetPick[] = []
  for (const row of value) {
    if (!row || typeof row !== 'object') return null
    const productId = Number((row as { productId?: unknown }).productId)
    const colour = (row as { colour?: unknown }).colour
    if (!Number.isInteger(productId) || productId <= 0) return null
    out.push({ productId, colour: typeof colour === 'string' ? colour.trim().slice(0, 120) : '' })
  }
  return out
}

/** The colour a set item points to. Matched by name, so reordering colours in admin keeps the set right. */
export function pickedVariantIndex(variants: Pick<Variant, 'hr'>[], ref: { colour?: string }) {
  if (ref.colour) return variants.findIndex((v) => v.hr === ref.colour)
  return variants.length === 1 ? 0 : -1
}

/** True when the set item names a colour the case no longer has, or a case with colours has none picked. */
export function setRefColourMissing(variants: Pick<Variant, 'hr'>[], ref: { colour?: string }) {
  if (variants.length <= 1 && !ref.colour) return false
  return pickedVariantIndex(variants, ref) < 0
}

export type BuiltManualSet = {
  items: SetItemRef[]
  parts: { item: SetCase; colour: string }[]
  sizeMix: string
  descHr: string
  images: string[]
  costCents: number | null
  separateCents: number
  euResponsible: string
}

export function buildManualSet(picks: SetPick[], cases: SetCase[]): { ok: true; set: BuiltManualSet } | { ok: false; error: string } {
  if (picks.length < MANUAL_SET_MIN || picks.length > MANUAL_SET_MAX) {
    return { ok: false, error: `Set treba imati od ${MANUAL_SET_MIN} do ${MANUAL_SET_MAX} futrola.` }
  }
  const parts: { item: SetCase; colour: string }[] = []
  for (const pick of picks) {
    const item = cases.find((row) => row.id === pick.productId)
    if (!item) return { ok: false, error: 'Jedna od futrola više ne postoji.' }
    if (item.kind === 'set') return { ok: false, error: 'Set ne može sadržavati drugi set.' }
    let colour = ''
    if (item.variants.length > 1) {
      if (!pick.colour) return { ok: false, error: `Odaberite boju za ${item.nameHr}.` }
      if (!item.variants.some((v) => v.hr === pick.colour)) return { ok: false, error: `${item.nameHr} nema boju „${pick.colour}”.` }
      colour = pick.colour
    } else if (item.variants.length === 1) {
      colour = item.variants[0].hr
    }
    parts.push({ item, colour })
  }
  const items: SetItemRef[] = parts.map(({ item, colour }) => (colour ? { productId: item.id, slug: item.slug, colour } : { productId: item.id, slug: item.slug }))
  const costKnown = parts.every(({ item }) => item.costCents != null)
  return {
    ok: true,
    set: {
      items,
      parts,
      sizeMix: sizeMixOf(parts.map(({ item }) => item.fits)),
      descHr: `U setu: ${parts.map(({ item, colour }) => (colour ? `${item.nameHr} (${colour.toLowerCase()})` : item.nameHr)).join(', ')}.`,
      images: setImagesOf(parts),
      costCents: costKnown ? parts.reduce((sum, { item }) => sum + (item.costCents ?? 0), 0) : null,
      separateCents: parts.reduce((sum, { item }) => sum + item.priceCents, 0),
      euResponsible: parts.map(({ item }) => item.euResponsible ?? '').find((text) => text.trim()) ?? '',
    },
  }
}

/** "2× BIC J5, 1× BIC J6" in the order the sizes first appear. Cases without a size are left out. */
export function sizeMixOf(fits: string[]) {
  const counts = new Map<string, number>()
  for (const raw of fits) {
    const fit = raw.trim()
    if (fit) counts.set(fit, (counts.get(fit) ?? 0) + 1)
  }
  return [...counts.entries()].map(([fit, n]) => `${n}× ${fit}`).join(', ')
}

/** The photo of the picked colour, or the case's main photo. No duplicates, at most 10. */
export function setImagesOf(parts: { item: Pick<SetCase, 'images' | 'variants'>; colour: string }[]) {
  const out: string[] = []
  for (const { item, colour } of parts) {
    const v = colour ? item.variants.find((row) => row.hr === colour) : undefined
    const src = v?.image || item.images[0]
    if (src && !out.includes(src)) out.push(src)
  }
  return out.slice(0, 10)
}
