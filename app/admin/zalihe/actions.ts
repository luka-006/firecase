'use server'
import { revalidatePath, updateTag } from 'next/cache'
import { requireAdmin } from '@/lib/auth'
import { bumpWarehouseQty, setWarehouseQty } from '@/lib/warehouse-db'

function target(f: FormData) {
  const productId = Number(f.get('productId')) || 0
  const variant = String(f.get('variant') ?? '').slice(0, 200)
  return { productId, variant }
}

function refresh(productId: number) {
  // Product pages, cart and checkout read the warehouse through the "products" tag.
  updateTag('products')
  revalidatePath('/admin/zalihe')
  revalidatePath(`/admin/products/${productId}`)
}

/** Sets the pieces of one case and colour in the Croatian warehouse. */
export async function setWarehouseAction(f: FormData) {
  await requireAdmin()
  const { productId, variant } = target(f)
  const qty = Number.parseInt(String(f.get('qty') ?? ''), 10)
  if (!productId || !Number.isFinite(qty) || qty < 0) return
  await setWarehouseQty(productId, variant, qty)
  refresh(productId)
}

/** + or − one piece. */
export async function bumpWarehouseAction(f: FormData) {
  await requireAdmin()
  const { productId, variant } = target(f)
  const delta = Number(f.get('delta')) === -1 ? -1 : 1
  if (!productId) return
  await bumpWarehouseQty(productId, variant, delta)
  refresh(productId)
}
