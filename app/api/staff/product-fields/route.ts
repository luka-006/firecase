import { revalidatePath, revalidateTag } from 'next/cache'
import { z } from 'zod'
import { staffApiAuthorized } from '@/lib/auth'
import { sql } from '@/lib/db'
import { FIELDS_BATCH_MAX, planFieldChanges, type FieldsRow } from '@/lib/staff-product-fields'
import { not1688 } from '@/lib/only-1688'

export const runtime = 'nodejs'

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        slug: z.string().trim().min(1).max(200),
        compareCents: z.number().nullable().optional(),
        supplierUrl: z.string().trim().max(2000).optional(),
        costCents: z.number().nullable().optional(),
        euResponsible: z.string().max(4000).optional(),
        variantSupply: z
          .array(z.object({ sup: z.string().trim().max(200), supplierNote: z.string().max(500).optional() }))
          .max(30)
          .optional(),
      }),
    )
    .min(1)
    .max(FIELDS_BATCH_MAX),
})

/**
 * Staff can set the crossed-out old price, the supplier link with its per-colour options, the
 * purchase cost and the EU responsible person. All or nothing; the answer has the old values for undo.
 */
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
    const rows = await tx<(FieldsRow & { active: boolean; kind: string })[]>`
      select id, slug, price_cents, compare_cents, supplier_url, cost_cents, eu_responsible, variants, active, kind
      from products where slug in ${tx(items.map((i) => i.slug))} for update`
    const planned = planFieldChanges(rows, items)
    if (!planned.ok) return planned
    // A case in the shop must stay on 1688: its link and every colour's option.
    const off1688 = planned.changes
      .filter((c) => {
        const row = rows.find((r) => r.id === c.id)
        if (!row || !row.active || row.kind === 'set') return false
        return !!not1688({ supplierUrl: c.set.supplierUrl ?? row.supplierUrl, variants: c.set.variants ?? row.variants })
      })
      .map((c) => c.slug)
    if (off1688.length) return { ok: false as const, error: 'A case in the shop must keep a 1688 link and a 1688 option for every colour', slugs: off1688 }
    for (const c of planned.changes) {
      const s = c.set
      await tx`
        update products set
          compare_cents = ${s.compareCents !== undefined ? s.compareCents : tx`compare_cents`},
          supplier_url = ${s.supplierUrl !== undefined ? s.supplierUrl : tx`supplier_url`},
          cost_cents = ${s.costCents !== undefined ? s.costCents : tx`cost_cents`},
          eu_responsible = ${s.euResponsible !== undefined ? s.euResponsible : tx`eu_responsible`},
          variants = ${s.variants !== undefined ? tx.json(s.variants as never) : tx`variants`},
          updated_at = now()
        where id = ${c.id}`
    }
    return planned
  })
  if (!plan.ok) return Response.json({ error: plan.error, slugs: plan.slugs ?? [] }, { status: 400 })
  revalidateTag('products', { expire: 0 })
  revalidatePath('/[locale]', 'layout')
  return Response.json({ changed: plan.changes.map(({ slug, set, before }) => ({ slug, set, before })) })
}
