import 'server-only'
import { sql } from './db'
import { isOptionSoldOut } from './stock'
import type { ComposerCase } from '@/components/admin/SetComposer'
import type { Product } from './types'

/** Every single case (no sets, no engraved cases) for the admin set composer. Visible first. */
export async function composerCases(): Promise<ComposerCase[]> {
  const rows = await sql<Product[]>`select * from products where kind <> 'set' and coalesce(engrave, false) = false order by active desc, sort asc, id desc`
  return rows.map((p) => ({
    id: p.id,
    nameHr: p.nameHr,
    fits: p.fits ?? '',
    priceCents: p.priceCents,
    costCents: p.costCents ?? null,
    image: p.images?.[0] ?? '',
    active: p.active,
    variants: (p.variants ?? []).map((v, i) => ({ hr: v.hr, image: v.image, soldOut: isOptionSoldOut(p, i) })),
  }))
}
