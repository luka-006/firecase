import { revalidatePath, revalidateTag } from 'next/cache'
import { z } from 'zod'
import { staffApiAuthorized } from '@/lib/auth'
import { sql } from '@/lib/db'
import { VISIBILITY_BATCH_MAX, planVisibilityChanges, type VisibilityRow } from '@/lib/staff-visibility'
import { not1688 } from '@/lib/only-1688'
import { setNot1688 } from '@/lib/only-1688-db'

export const runtime = 'nodejs'

type ListRow = {
  slug: string
  nameHr: string
  kind: string
  active: boolean
  engrave: boolean
  priceCents: number
  compareCents: number | null
  supplierUrl: string
  setItems: { productId: number; slug: string }[] | null
  costCents: number | null
  euResponsible: string
  manufacturer: string
  variants: { hr: string; en: string; sup?: string; supplierSku?: string; supplierNote?: string }[] | null
}

/** Staff can read every product with its visibility, supplier link and colour options, cost, safety contacts and the cases inside a set. */
export async function GET(req: Request) {
  if (!staffApiAuthorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const rows = await sql<ListRow[]>`
    select slug, name_hr, kind, active, engrave, price_cents, compare_cents, supplier_url, set_items,
      cost_cents, eu_responsible, manufacturer, variants
    from products order by kind, slug`
  return Response.json({
    products: rows.map((r) => ({
      slug: r.slug,
      name: r.nameHr,
      kind: r.kind,
      active: r.active,
      engrave: r.engrave,
      priceCents: r.priceCents,
      compareCents: r.compareCents,
      supplierUrl: r.supplierUrl,
      setItems: (r.setItems ?? []).map((item) => item.slug),
      costCents: r.costCents,
      euResponsible: r.euResponsible,
      manufacturer: r.manufacturer,
      variants: (r.variants ?? []).map((v) => ({ hr: v.hr, en: v.en, sup: v.sup ?? '', supplierSku: v.supplierSku ?? '', supplierNote: v.supplierNote ?? '' })),
    })),
  })
}

const bodySchema = z.object({
  items: z
    .array(z.object({ slug: z.string().trim().min(1).max(200), active: z.boolean() }))
    .min(1)
    .max(VISIBILITY_BATCH_MAX),
})

/** Staff can hide products from the shop or show them again. All or nothing; the answer lists the old state for undo. */
export async function PATCH(req: Request) {
  if (!staffApiAuthorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return Response.json({ error: parsed.error.flatten() }, { status: 400 })
  const { items } = parsed.data
  const plan = await sql.begin(async (tx) => {
    const rows = await tx<(VisibilityRow & { kind: string; supplierUrl: string; variants: { hr: string; sup?: string }[] })[]>`
      select id, slug, active, kind, supplier_url, variants from products where slug in ${tx(items.map((i) => i.slug))} for update`
    const planned = planVisibilityChanges(rows, items)
    if (!planned.ok) return planned
    // Only cases that are on 1688 (link and every colour) may be shown; a set only when all its cases are.
    const blocked: string[] = []
    for (const c of planned.changes.filter((ch) => ch.to)) {
      const row = rows.find((r) => r.id === c.id)
      if (!row) continue
      if (row.kind === 'set' ? (await setNot1688(row.id)).length : not1688(row)) blocked.push(row.slug)
    }
    if (blocked.length) return { ok: false as const, error: 'Only cases on 1688 can be shown', slugs: blocked }
    for (const c of planned.changes) {
      await tx`update products set active = ${c.to}, updated_at = now() where id = ${c.id}`
    }
    return planned
  })
  if (!plan.ok) return Response.json({ error: plan.error, slugs: plan.slugs ?? [] }, { status: 400 })
  revalidateTag('products', { expire: 0 })
  revalidatePath('/[locale]', 'layout')
  return Response.json({ changed: plan.changes.map(({ slug, from, to }) => ({ slug, from, to })) })
}
