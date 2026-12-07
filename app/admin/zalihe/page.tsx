import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getSettingsFresh } from '@/lib/settings'
import { warehouseRows, type WarehouseAdminRow } from '@/lib/warehouse-db'
import { wkey } from '@/lib/warehouse'
import { WarehouseRow } from '@/components/admin/WarehouseRow'
import { DbError } from '@/components/admin/DbError'
import type { Product } from '@/lib/types'

export const dynamic = 'force-dynamic'

/** Pieces of every case and colour in the Croatian warehouse. */
export default async function Zalihe() {
  await requireAdmin()
  let products: Product[]
  let rows: WarehouseAdminRow[]
  try {
    products = [...(await sql<Product[]>`select * from products where kind <> 'set' order by active desc, sort asc, id desc`)]
    rows = await warehouseRows()
  } catch (e) {
    return <DbError error={e} />
  }
  const s = await getSettingsFresh()
  const qty = new Map(rows.map((r) => [wkey(r.productId, r.variant), r.qty]))
  const total = rows.reduce((sum, r) => sum + r.qty, 0)
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="h-display text-2xl">Zalihe u Hrvatskoj</h1>
        <p className="mt-2 text-sm text-mute">
          Ukupno na zalihi: <b className="text-bone">{total}</b> kom. Futrola sa zalihom kupcima iz Hrvatske pokazuje rok „{s.deliveryStockHr}”, ostale „{s.deliveryHr}” (Postavke → Dostava).
          Dok su sve futrole na 0, kupci ništa od ovoga ne vide. Plaćena narudžba iz Hrvatske sama skida komade sa zalihe.
        </p>
      </div>
      {products.map((p) => {
        const names = p.variants.length ? p.variants.map((v) => v.hr) : ['']
        const orphans = rows.filter((r) => r.productId === p.id && r.qty > 0 && !names.includes(r.variant))
        return (
          <section key={p.id} className="card p-5">
            <h2 className="flex items-baseline justify-between gap-3 font-medium">
              <Link href={`/admin/products/${p.id}`} className="hover:text-flame">{p.nameHr}{p.active ? '' : <span className="text-xs text-mute"> (skriveno)</span>}</Link>
            </h2>
            <ul className="mt-2 divide-y divide-line">
              {names.map((v) => (
                <WarehouseRow key={v || '-'} productId={p.id} variant={v} label={v || 'Bez boje'} qty={qty.get(wkey(p.id, v)) ?? 0} />
              ))}
              {orphans.map((r) => (
                <WarehouseRow key={`old-${r.variant}`} productId={p.id} variant={r.variant} label={r.variant || 'Bez boje'} qty={r.qty} note="boja više ne postoji, prebacite komade" />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
