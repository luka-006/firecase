'use server'
import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/auth'
import { sql } from '@/lib/db'
import { buckydropPreview, cancelInBuckydrop, refreshFromBuckydrop, sendToBuckydrop, type BdPreview, type BdResultState } from '@/lib/buckydrop-orders'
import type { Order, Product } from '@/lib/types'

export type PrepareState = { preview?: BdPreview; error?: string } | null

async function load(f: FormData) {
  await requireAdmin()
  const [o] = await sql<Order[]>`select * from orders where id = ${Number(f.get('id')) || 0}`
  if (!o) return null
  const ids = [...new Set(o.items.flatMap((i) => [i.productId, ...(i.components ?? []).map((part) => part.productId)]))]
  const products = ids.length ? [...(await sql<Product[]>`select * from products where id in ${sql(ids)}`)] : []
  return { o, products }
}

const done = (id: number) => {
  revalidatePath(`/admin/orders/${id}`)
  revalidatePath('/admin/orders')
}

/** Read-only: variants, shipping lines and balance from BuckyDrop, shown before anything is sent. */
export async function prepareBuckydrop(_: PrepareState, f: FormData): Promise<PrepareState> {
  const x = await load(f)
  if (!x) return { error: 'Narudžba ne postoji.' }
  try {
    return { preview: await buckydropPreview(x.o, x.products) }
  } catch (e) {
    return { error: `BuckyDrop: ${(e as Error).message}` }
  }
}

/** Creates the order in BuckyDrop. Needs the confirm box ticked: this spends money. */
export async function sendBuckydrop(_: BdResultState | null, f: FormData): Promise<BdResultState> {
  const x = await load(f)
  if (!x) return { error: 'Narudžba ne postoji.' }
  if (f.get('confirm') !== 'on') return { error: 'Označi potvrdu da BuckyDrop naplaćuje robu i dostavu.' }
  const skus: string[] = []
  for (let i = 0; i < 200; i++) {
    const v = f.get(`sku-${i}`)
    if (v === null) break
    skus.push(String(v))
  }
  const r = await sendToBuckydrop(x.o, x.products, { skus, channel: String(f.get('channel') ?? '') })
  done(x.o.id)
  return r
}

export async function cancelBuckydrop(_: BdResultState | null, f: FormData): Promise<BdResultState> {
  const x = await load(f)
  if (!x) return { error: 'Narudžba ne postoji.' }
  const r = await cancelInBuckydrop(x.o)
  done(x.o.id)
  return r
}

export async function refreshBuckydrop(_: BdResultState | null, f: FormData): Promise<BdResultState> {
  const x = await load(f)
  if (!x) return { error: 'Narudžba ne postoji.' }
  const r = await refreshFromBuckydrop(x.o)
  done(x.o.id)
  return r
}
