import 'server-only'
import { unstable_cache } from 'next/cache'
import { sql } from './db'
import { EMPTY_WAREHOUSE, warehouseActive, wkey, type WarehouseInfo, type WarehouseStock } from './warehouse'
import type { SetItemRef } from './setovi'

async function load(): Promise<WarehouseInfo> {
  try {
    const rows = await sql<{ productId: number; variant: string; qty: number }[]>`
      select w.product_id, w.variant, w.qty from warehouse_stock w join products p on p.id = w.product_id
      where w.qty > 0 and p.active`
    const stock: WarehouseStock = {}
    for (const r of rows) stock[wkey(r.productId, r.variant)] = r.qty
    if (!warehouseActive(stock)) return EMPTY_WAREHOUSE
    const sets = await sql<{ id: number; setItems: SetItemRef[] | null }[]>`select id, set_items from products where kind = 'set' and active`
    const out: WarehouseInfo['sets'] = {}
    for (const s of sets) {
      const parts = (s.setItems ?? []).filter((ref) => ref.productId > 0)
      if (parts.length) out[s.id] = parts.map((ref) => ({ productId: ref.productId, variant: ref.colour ?? '' }))
    }
    return { stock, sets: out }
  } catch {
    // Before the migration (or with the database down) the shop simply behaves as if nothing is in stock.
    return EMPTY_WAREHOUSE
  }
}

/** Warehouse stock for the shop pages. Tagged "products", so every product or stock change refreshes it. */
export const getWarehouseInfo = unstable_cache(load, ['warehouse'], { tags: ['products'], revalidate: 300 })

export type WarehouseAdminRow = { productId: number; variant: string; qty: number }

/** All warehouse rows, including empty ones, for the admin. */
export async function warehouseRows(productIds?: number[]): Promise<WarehouseAdminRow[]> {
  if (productIds && !productIds.length) return []
  return productIds
    ? [...(await sql<WarehouseAdminRow[]>`select product_id, variant, qty from warehouse_stock where product_id in ${sql(productIds)}`)]
    : [...(await sql<WarehouseAdminRow[]>`select product_id, variant, qty from warehouse_stock`)]
}

/** Sets the pieces of one case and colour. 0 keeps the row, so the history of a colour stays visible. */
export async function setWarehouseQty(productId: number, variant: string, qty: number) {
  const n = Math.max(0, Math.min(100000, Math.floor(qty)))
  await sql`insert into warehouse_stock (product_id, variant, qty) values (${productId}, ${variant}, ${n})
    on conflict (product_id, variant) do update set qty = excluded.qty, updated_at = now()`
}

/** Adds or removes pieces, never below 0. */
export async function bumpWarehouseQty(productId: number, variant: string, delta: number) {
  const d = Math.max(-100000, Math.min(100000, Math.trunc(delta)))
  await sql`insert into warehouse_stock (product_id, variant, qty) values (${productId}, ${variant}, ${Math.max(0, d)})
    on conflict (product_id, variant) do update set qty = greatest(0, warehouse_stock.qty + ${d}), updated_at = now()`
}
