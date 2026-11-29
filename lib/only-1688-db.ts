import { sql } from './db'
import { setPartsNot1688 } from './only-1688'

type Part = { nameHr: string | null; slug: string | null; supplierUrl: string | null }

/** Cases (by id) that are not on 1688. An id with no product counts as not on 1688. */
export async function casesNot1688(ids: number[]): Promise<string[]> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
  if (!unique.length) return []
  const rows = await sql<(Part & { id: number })[]>`select id, name_hr, slug, supplier_url from products where id in ${sql(unique)}`
  const found = new Set(rows.map((r) => r.id))
  return [
    ...setPartsNot1688(rows.map((r) => ({ nameHr: r.nameHr ?? undefined, slug: r.slug ?? undefined, supplierUrl: r.supplierUrl }))),
    ...unique.filter((id) => !found.has(id)).map((id) => `#${id}`),
  ]
}

/** The cases inside a stored set that are not on 1688. */
export async function setNot1688(setId: number): Promise<string[]> {
  const parts = await sql<Part[]>`
    select c.name_hr, c.slug, c.supplier_url
    from products p
    cross join lateral jsonb_array_elements(p.set_items) e
    left join products c on c.id = coalesce(e->>'productId', e->>'product_id')::int
    where p.id = ${setId}`
  return setPartsNot1688(parts.map((r) => ({ nameHr: r.nameHr ?? undefined, slug: r.slug ?? undefined, supplierUrl: r.supplierUrl })))
}

export function setNot1688Hr(names: string[]): string | null {
  return names.length ? `U setu su futrole koje nisu na 1688: ${names.join(', ')}. U set idu samo futrole s 1688.` : null
}
