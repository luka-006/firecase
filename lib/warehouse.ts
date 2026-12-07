import type { TransactionSql } from 'postgres'

// Stock in the Croatian warehouse. Separate from products.stock, which only marks a case as sold out:
// a case with no warehouse stock is still for sale and ships from China with the normal delivery time.
// This file has no value imports so that node --test can load it directly.

/** Pieces in the warehouse, keyed by wkey(productId, Croatian colour name). Only keys with stock are listed. */
export type WarehouseStock = Record<string, number>

/** What the shop needs to tell fast from slow: stock, and the cases inside each fixed set. */
export type WarehouseInfo = {
  stock: WarehouseStock
  /** Fixed sets (products of kind "set"): the cases inside, with their Croatian colour name ('' without colours). */
  sets: Record<number, { productId: number; variant: string }[]>
}

export const EMPTY_WAREHOUSE: WarehouseInfo = { stock: {}, sets: {} }

/** Key of one case and colour. variant is the Croatian colour name, '' for a case without colours. */
export function wkey(productId: number, variant = '') {
  return `${productId}:${variant}`
}

/** True as soon as any case has stock. Until then the shop shows nothing about the warehouse. */
export function warehouseActive(stock: WarehouseStock) {
  return Object.values(stock).some((n) => n > 0)
}

/** One case of one line. noStock: never from the warehouse (engraving is done by the supplier). */
export type WarehouseUnit = { item: number; productId: number; variant: string; qty: number; noStock?: boolean }

/** What a line took from the warehouse; saved on the order as warehouse_lines. */
export type WarehouseLine = { item: number; productId: number; variant: string; need: number; taken: number }

/** Takes pieces line by line, in order. Never more than there is. */
export function allocate(units: WarehouseUnit[], stock: WarehouseStock): { lines: WarehouseLine[]; left: WarehouseStock } {
  const left: WarehouseStock = { ...stock }
  const lines: WarehouseLine[] = []
  for (const u of units) {
    const k = wkey(u.productId, u.variant)
    const have = Math.max(0, left[k] ?? 0)
    const taken = u.noStock || u.qty <= 0 ? 0 : Math.min(have, u.qty)
    if (taken) left[k] = have - taken
    lines.push({ item: u.item, productId: u.productId, variant: u.variant, need: Math.max(0, u.qty), taken })
  }
  return { lines, left }
}

type NamedVariant = { hr: string; en?: string }

/** Croatian colour name of an order line. Order lines keep the colour in the customer's language and its index. */
export function variantHr(variants: NamedVariant[] | undefined, line: { variant?: string; variantIndex?: number }) {
  const list = variants ?? []
  if (!list.length) return ''
  if (typeof line.variantIndex === 'number' && list[line.variantIndex]) return list[line.variantIndex].hr
  if (line.variant) {
    const named = list.find((v) => v.hr === line.variant || v.en === line.variant)
    if (named) return named.hr
  }
  return line.variant ?? ''
}

type OrderLike = {
  productId: number
  qty: number
  variant?: string
  variantIndex?: number
  engraving?: string
  components?: { productId: number; qty: number; variant?: string; variantIndex?: number }[]
}

/** Cases of a paid order. A set counts by the cases inside it, never by the set product itself. */
export function orderUnits(items: OrderLike[], variantsOf: (productId: number) => NamedVariant[] | undefined): WarehouseUnit[] {
  const units: WarehouseUnit[] = []
  items.forEach((item, idx) => {
    const noStock = !!item.engraving
    if (item.components?.length) {
      for (const part of item.components) {
        if (!part.productId) continue
        units.push({ item: idx, productId: part.productId, variant: variantHr(variantsOf(part.productId), part), qty: item.qty * (part.qty > 0 ? part.qty : 1), noStock })
      }
      return
    }
    if (!item.productId) return
    units.push({ item: idx, productId: item.productId, variant: variantHr(variantsOf(item.productId), item), qty: item.qty, noStock })
  })
  return units
}

type CartLike = {
  id: number
  vi: number
  variantHr: string
  qty: number
  engraving?: string
  parts?: { id: number; vi: number; variantHr: string }[]
}

/** Cases of a cart. A built set counts by its parts, a fixed set by the cases listed in info.sets. */
export function cartUnits(items: CartLike[], sets: WarehouseInfo['sets']): WarehouseUnit[] {
  const units: WarehouseUnit[] = []
  items.forEach((item, idx) => {
    const noStock = !!item.engraving
    if (item.parts?.length) {
      for (const part of item.parts) units.push({ item: idx, productId: part.id, variant: part.vi >= 0 ? part.variantHr : '', qty: item.qty, noStock })
      return
    }
    const inside = sets[item.id]
    if (inside?.length) {
      for (const part of inside) units.push({ item: idx, productId: part.productId, variant: part.variant, qty: item.qty, noStock })
      return
    }
    units.push({ item: idx, productId: item.id, variant: item.vi >= 0 ? item.variantHr : '', qty: item.qty, noStock })
  })
  return units
}

/** Per line: how many cases it needs and how many the warehouse covers. */
export function lineCoverage(lines: WarehouseLine[], count: number) {
  const out = Array.from({ length: count }, () => ({ need: 0, taken: 0 }))
  for (const l of lines) {
    if (!out[l.item]) continue
    out[l.item].need += l.need
    out[l.item].taken += l.taken
  }
  return out
}

/** Source of an order line for the admin: all from the warehouse, all from China, or split. */
export function lineSource(c: { need: number; taken: number }): 'stock' | 'china' | 'partial' {
  if (c.need > 0 && c.taken >= c.need) return 'stock'
  if (c.taken <= 0) return 'china'
  return 'partial'
}

export type CartDelivery =
  | { kind: 'none' }
  | { kind: 'fast' }
  | { kind: 'slow' }
  | { kind: 'mixed'; slow: number[] }

/** Delivery of a Croatian cart. none: no warehouse stock anywhere, show the shop as it always was. */
export function cartDelivery(items: CartLike[], info: WarehouseInfo): CartDelivery {
  if (!items.length || !warehouseActive(info.stock)) return { kind: 'none' }
  const { lines } = allocate(cartUnits(items, info.sets), info.stock)
  const cover = lineCoverage(lines, items.length)
  const slow = cover.map((c, i) => (c.need > 0 && c.taken >= c.need ? -1 : i)).filter((i) => i >= 0)
  if (!slow.length) return { kind: 'fast' }
  if (slow.length === items.length) return { kind: 'slow' }
  return { kind: 'mixed', slow }
}

/** One case on its product page: fast when every case it needs has at least one piece. */
export function pieceInStock(stock: WarehouseStock, parts: { productId: number; variant: string }[]) {
  return parts.length > 0 && parts.every((p) => (stock[wkey(p.productId, p.variant)] ?? 0) > 0)
}

// The shop's postgres client maps column names to camelCase (postgres.camel).
type StockRow = { productId: number; variant: string; qty: number }
type OrderRow = { country: string; items: OrderLike[]; warehouseLines: WarehouseLine[] | null; shippedAt: Date | null }

/**
 * Takes the warehouse pieces of a paid Croatian order, or puts them back when it is cancelled or refunded
 * before it was shipped. Runs inside the transaction that claims orders.stock_adjusted, so it happens once
 * per direction. warehouse_lines stays null until a take, and a give after shipping changes nothing.
 */
export async function moveWarehouse(tx: TransactionSql, orderId: number, direction: 'take' | 'give'): Promise<WarehouseLine[] | null> {
  const [order] = await tx<OrderRow[]>`select country, items, warehouse_lines, shipped_at from orders where id = ${orderId} for update`
  if (!order) return null
  if (direction === 'give') {
    const lines = order.warehouseLines
    if (!lines || order.shippedAt) return null
    for (const l of lines) {
      if (l.taken > 0) {
        await tx`insert into warehouse_stock (product_id, variant, qty) values (${l.productId}, ${l.variant}, ${l.taken})
          on conflict (product_id, variant) do update set qty = warehouse_stock.qty + excluded.qty, updated_at = now()`
      }
    }
    await tx`update orders set warehouse_lines = null where id = ${orderId}`
    return lines
  }
  if (order.country !== 'HR' || order.warehouseLines) return null
  const items = order.items ?? []
  const ids = [...new Set(items.flatMap((i) => [i.productId, ...(i.components ?? []).map((p) => p.productId)]).filter((id) => id > 0))]
  const products = ids.length ? await tx<{ id: number; variants: NamedVariant[] }[]>`select id, variants from products where id in ${tx(ids)}` : []
  const units = orderUnits(items, (id) => products.find((p) => p.id === id)?.variants)
  const rows = ids.length ? await tx<StockRow[]>`select product_id, variant, qty from warehouse_stock where product_id in ${tx(ids)} for update` : []
  const stock: WarehouseStock = {}
  for (const r of rows) if (r.qty > 0) stock[wkey(r.productId, r.variant)] = r.qty
  const { lines } = allocate(units, stock)
  for (const l of lines) {
    if (l.taken > 0) {
      await tx`update warehouse_stock set qty = greatest(0, qty - ${l.taken}), updated_at = now() where product_id = ${l.productId} and variant = ${l.variant}`
    }
  }
  await tx`update orders set warehouse_lines = ${tx.json(lines as never)} where id = ${orderId}`
  return lines
}
