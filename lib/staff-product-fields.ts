/**
 * Product fields staff may change in bulk: the crossed-out old price, the supplier link and
 * per-colour supplier options, the purchase cost and the EU responsible person.
 * Checked here before anything is written. Import-free so tests run without Next.
 */

export const FIELDS_BATCH_MAX = 60
export const COMPARE_MAX_CENTS = 100000

export type VariantSupply = { sup: string; supplierNote?: string }
export type FieldsItem = {
  slug: string
  compareCents?: number | null
  supplierUrl?: string
  costCents?: number | null
  euResponsible?: string
  variantSupply?: VariantSupply[]
}
type StoredVariant = { hr: string; en: string; sup?: string; supplierSku?: string; supplierNote?: string; [k: string]: unknown }
export type FieldsRow = {
  id: number
  slug: string
  priceCents: number
  compareCents: number | null
  supplierUrl: string
  costCents: number | null
  euResponsible: string
  variants: StoredVariant[]
}
export type FieldsChange = {
  id: number
  slug: string
  set: { compareCents?: number | null; supplierUrl?: string; costCents?: number | null; euResponsible?: string; variants?: StoredVariant[] }
  before: { compareCents?: number | null; supplierUrl?: string; costCents?: number | null; euResponsible?: string; variants?: StoredVariant[] }
}
export type FieldsPlan = { ok: true; changes: FieldsChange[] } | { ok: false; error: string; slugs?: string[] }

/**
 * A new supplier option replaces the old one colour by colour; the old supplier SKU goes because it
 * belonged to the old offer. The colour names and photos the shop shows stay as they are.
 */
export function supplyVariants(variants: StoredVariant[], supply: VariantSupply[]): StoredVariant[] {
  return variants.map((v, i) => {
    const { supplierSku: _old, supplierNote: _note, ...rest } = v
    const s = supply[i]
    return { ...rest, sup: s.sup.trim(), ...(s.supplierNote?.trim() ? { supplierNote: s.supplierNote.trim() } : {}) }
  })
}

export function planFieldChanges(rows: FieldsRow[], items: FieldsItem[]): FieldsPlan {
  if (!items.length) return { ok: false, error: 'No products sent' }
  if (items.length > FIELDS_BATCH_MAX) return { ok: false, error: `At most ${FIELDS_BATCH_MAX} products at once` }
  const seen = new Set<string>()
  const twice = items.filter((i) => (seen.has(i.slug) ? true : (seen.add(i.slug), false))).map((i) => i.slug)
  if (twice.length) return { ok: false, error: 'A product is listed twice', slugs: twice }
  const bySlug = new Map(rows.map((r) => [r.slug, r]))
  const missing = items.filter((i) => !bySlug.has(i.slug)).map((i) => i.slug)
  if (missing.length) return { ok: false, error: 'Unknown products', slugs: missing }

  const bad = (error: string, slug: string): FieldsPlan => ({ ok: false, error, slugs: [slug] })
  const changes: FieldsChange[] = []
  for (const item of items) {
    const row = bySlug.get(item.slug) as FieldsRow
    const set: FieldsChange['set'] = {}
    const before: FieldsChange['before'] = {}
    if (item.compareCents !== undefined) {
      const c = item.compareCents
      if (c !== null && (!Number.isInteger(c) || c <= row.priceCents || c > COMPARE_MAX_CENTS)) {
        return bad('The old price must be whole cents above the current price', item.slug)
      }
      set.compareCents = c
      before.compareCents = row.compareCents
    }
    if (item.supplierUrl !== undefined) {
      if (!/^https:\/\/\S+$/.test(item.supplierUrl)) return bad('The supplier link must start with https://', item.slug)
      set.supplierUrl = item.supplierUrl
      before.supplierUrl = row.supplierUrl
    }
    if (item.costCents !== undefined) {
      const c = item.costCents
      if (c !== null && (!Number.isInteger(c) || c < 0 || c > COMPARE_MAX_CENTS)) return bad('Cost must be whole cents', item.slug)
      set.costCents = c
      before.costCents = row.costCents
    }
    if (item.euResponsible !== undefined) {
      set.euResponsible = item.euResponsible.trim()
      before.euResponsible = row.euResponsible
    }
    if (item.variantSupply !== undefined) {
      if (item.variantSupply.length !== row.variants.length) {
        return bad(`Send one supplier option per colour (${row.variants.length})`, item.slug)
      }
      set.variants = supplyVariants(row.variants, item.variantSupply)
      before.variants = row.variants
    }
    if (!Object.keys(set).length) return bad('Nothing to change', item.slug)
    changes.push({ id: row.id, slug: row.slug, set, before })
  }
  return { ok: true, changes }
}
