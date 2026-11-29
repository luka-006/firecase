/**
 * Meta Pixel / Conversions API event data. Import-free so tests run without Next.
 * The browser and the server send a Purchase with the same event_id so Meta counts it once.
 */

export const purchaseEventId = (publicId: string) => `order-${publicId}`

type PurchaseOrder = {
  publicId: string
  email: string
  phone: string
  name: string
  city: string
  region: string
  postal: string
  country: string
  totalCents: number
  currency: string
  paidAt?: Date | string | null
  createdAt?: Date | string | null
  items: { productId: number; slug: string; qty: number; unitCents: number }[]
  metaAttribution?: { fbp?: string; fbc?: string; ip?: string; ua?: string } | null
}

/** Meta wants lower case, no spaces; phone as digits with country code. */
export function normalizeForMeta(o: Pick<PurchaseOrder, 'email' | 'phone' | 'name' | 'city' | 'region' | 'postal' | 'country'>) {
  const lower = (v: string) => v.trim().toLowerCase()
  let phone = o.phone.replace(/\D/g, '')
  if (o.country === 'US' && phone.length === 10) phone = `1${phone}`
  const words = lower(o.name).split(/\s+/).filter(Boolean)
  return {
    em: lower(o.email),
    ph: phone,
    fn: words[0] ?? '',
    ln: words.length > 1 ? words[words.length - 1] : '',
    ct: lower(o.city).replace(/[^a-z]/g, ''),
    st: lower(o.region),
    zp: o.postal.trim().slice(0, 5),
    country: lower(o.country),
  }
}

export function purchaseContents(items: PurchaseOrder['items']) {
  return items.map((i) => ({ id: i.productId ? String(i.productId) : `set-${i.slug || 'built'}`, quantity: i.qty, item_price: i.unitCents / 100 }))
}

export function metaPurchasePayload(o: PurchaseOrder, sha: (v: string) => string, url: string) {
  const n = normalizeForMeta(o)
  const hashed = Object.fromEntries(
    Object.entries(n).filter(([, v]) => v).map(([k, v]) => [k, [sha(v)]]),
  )
  const a = o.metaAttribution ?? {}
  const when = new Date(o.paidAt ?? o.createdAt ?? Date.now())
  return {
    event_name: 'Purchase',
    event_time: Math.floor(when.getTime() / 1000),
    event_id: purchaseEventId(o.publicId),
    action_source: 'website',
    event_source_url: url,
    user_data: {
      ...hashed,
      ...(a.fbp ? { fbp: a.fbp } : {}),
      ...(a.fbc ? { fbc: a.fbc } : {}),
      ...(a.ip ? { client_ip_address: a.ip } : {}),
      ...(a.ua ? { client_user_agent: a.ua } : {}),
    },
    custom_data: {
      currency: o.currency.toUpperCase(),
      value: o.totalCents / 100,
      content_type: 'product',
      contents: purchaseContents(o.items),
      num_items: o.items.reduce((sum, i) => sum + i.qty, 0),
    },
  }
}
