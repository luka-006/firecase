import 'server-only'
import { sql } from './db'
import {
  buckydropBalance,
  buckydropCancelShopOrder,
  buckydropConfig,
  buckydropCreateShopOrder,
  buckydropOrderDetail,
  buckydropProduct,
  buckydropShipping,
  buckydropTracking,
  type BdProduct,
} from './buckydrop'
import { buckydropSignOk } from './buckydrop-sign'
import {
  CASE_WEIGHT_KG,
  buildShopOrderBody,
  canCancel,
  defaultChannel,
  matchSku,
  nextStatus,
  orderProblems,
  parseWebhook,
  partnerOrderNo,
  skuLabel,
  skuPriceCny,
  statusFromDetail,
  trackingFromTrace,
  trackingUrl,
  usableChannels,
  type ShopOrderInput,
  type ShopOrderLine,
  buildRemark,
  engravingRemark,
} from './buckydrop-order'
import { supplierViewLines } from './set-order'
import { SUPPLIER_NOTE, formatSupplierPhone, hrCounty } from './supplier-order'
import type { Order, OrderItem, Product } from './types'

export type BdPreviewSku = { skuCode: string; label: string; priceCny: number | null; stock: number | null }

export type BdPreviewLine = {
  name: string
  variant: string
  qty: number
  option: string
  url: string
  productName: string
  image: string
  skus: BdPreviewSku[]
  /** Preselected SKU, empty when it could not be matched. */
  skuCode: string
  beginCount: number
  error: string
}

export type BdPreviewChannel = { serviceCode: string; serviceName: string; totalPrice: number; minDays: number | null; maxDays: number | null; tariff: boolean }

export type BdPreview = {
  orderId: number
  partnerOrderNo: string
  lines: BdPreviewLine[]
  channels: BdPreviewChannel[]
  channel: string
  goodsCny: number
  balanceCny: number | null
  address: { label: string; value: string }[]
  remark: string
  problems: string[]
  warnings: string[]
  sandbox: boolean
}

type Built = { preview: BdPreview; input: Omit<ShopOrderInput, 'serviceCode' | 'lines'>; products: Map<string, BdProduct | null>; declared: number[] }

/** Our selling price per supplier line, in the order currency. A set's price is split over its cases by their own prices. */
export function declaredUnitPrices(items: OrderItem[]): number[] {
  const out: number[] = []
  for (const item of items) {
    if (item.components?.length) {
      const weight = item.components.reduce((a, p) => a + Math.max(1, p.unitCents || 0) * (p.qty > 0 ? p.qty : 1), 0)
      for (const part of item.components) out.push(((item.unitCents * Math.max(1, part.unitCents || 0)) / weight) / 100)
      continue
    }
    out.push(item.unitCents / 100)
  }
  return out
}

function province(o: Order) {
  const country = (o.country || 'HR').toUpperCase()
  if (country === 'HR') return hrCounty(o.postal) || o.city
  if (country === 'US') return (o.region || '').trim().toUpperCase() || o.city
  return o.city
}

async function build(o: Order, products: Product[]): Promise<Built> {
  const lines = supplierViewLines(o.items, products)
  const declared = declaredUnitPrices(o.items)
  const country = (o.country || 'HR').toUpperCase()
  const urls = [...new Set(lines.map((l) => l.url).filter(Boolean))]
  const details = new Map<string, BdProduct | null>()
  const errors = new Map<string, string>()
  for (const url of urls) {
    const r = await buckydropProduct(url)
    details.set(url, r.ok ? r.data : null)
    if (!r.ok) errors.set(url, r.error)
  }

  const previewLines: BdPreviewLine[] = lines.map((l) => {
    const p = l.url ? details.get(l.url) ?? null : null
    const skus = (p?.skuList ?? []).filter((s) => s.skuCode).map((s) => ({
      skuCode: s.skuCode!,
      label: skuLabel(s),
      priceCny: skuPriceCny(s, p),
      stock: typeof s.quantity === 'number' ? s.quantity : null,
    }))
    const match = p ? matchSku(p, { option: l.option, sku: l.sku }) : { skuCode: '', how: 'none' as const }
    return {
      name: l.name,
      variant: l.variant,
      qty: l.qty,
      option: l.option,
      url: l.url,
      productName: p?.productName || '',
      image: p?.picUrl || '',
      skus,
      skuCode: match.skuCode,
      beginCount: p?.beginCount ?? 1,
      error: !l.url ? 'Proizvod nema 1688 link.' : !p ? (errors.get(l.url) || 'BuckyDrop nije vratio proizvod.') : !skus.length ? 'BuckyDrop nije vratio varijante.' : '',
    }
  })

  const qty = lines.reduce((a, l) => a + l.qty, 0)
  const goodsCny = Math.round(previewLines.reduce((a, l) => {
    const sku = l.skus.find((s) => s.skuCode === l.skuCode)
    const price = sku?.priceCny ?? l.skus[0]?.priceCny ?? 0
    return a + price * l.qty
  }, 0) * 100) / 100

  const ship = qty ? await buckydropShipping(country, Math.max(0.01, Math.round(CASE_WEIGHT_KG * qty * 1000) / 1000), qty, Math.max(0.01, goodsCny)) : null
  const channels = ship?.ok ? usableChannels(ship.data.records ?? []) : []
  const balance = await buckydropBalance()

  const phone = formatSupplierPhone(o.phone, country)
  const engravings = engravingRemark(lines.map((l, i) => ({ skuCode: previewLines[i]?.skuCode || '', productName: previewLines[i]?.productName || l.name, engraving: l.engraving || '' })))
  const notes = lines.filter((l) => l.note).map((l) => `${l.name}: ${l.note}`)
  const fullRemark = buildRemark(SUPPLIER_NOTE, engravings, notes)
  const remark = fullRemark ?? ''

  const input = {
    partnerOrderNo: partnerOrderNo(o.orderNumber, (o.bdAttempt ?? 0) + 1),
    orderNumber: o.orderNumber,
    orderTimeMs: new Date(o.paidAt ?? o.createdAt).getTime(),
    name: o.name,
    phone,
    email: o.email,
    street: o.address,
    postal: o.postal,
    city: o.city,
    province: province(o),
    countryCode: country,
    currency: (o.currency || 'eur').toUpperCase(),
    remark,
  }

  const warnings: string[] = []
  for (const l of previewLines) {
    if (l.beginCount > 1 && l.qty < l.beginCount) warnings.push(`${l.name}: dobavljač traži najmanje ${l.beginCount} komada, a naručuje se ${l.qty}.`)
    const sku = l.skus.find((s) => s.skuCode === l.skuCode)
    if (sku && sku.stock !== null && sku.stock < l.qty) warnings.push(`${l.name}: na zalihi ${sku.stock}, treba ${l.qty}.`)
  }
  if (o.items.some((i) => i.sizeMix)) warnings.push('Narudžba ima mješavinu veličina. Provjeri varijante prije slanja.')
  if (!ship?.ok) warnings.push(`Cijene dostave: ${ship ? ship.error : 'nema stavki'}`)

  const problems: string[] = []
  if (fullRemark === null) problems.push('Tekst gravure je predug za BuckyDrop napomenu (najviše 500 znakova). Skrati ga ili pošalji narudžbu ručno.')
  if (engravings && lines.some((l, i) => l.engraving && !previewLines[i]?.skuCode)) problems.push('Stavka s gravurom nema SKU, pa je dobavljač ne može prepoznati.')
  for (const l of previewLines) if (l.error) problems.push(`${l.name}: ${l.error}`)

  const preview: BdPreview = {
    orderId: o.id,
    partnerOrderNo: input.partnerOrderNo,
    lines: previewLines,
    channels: channels.map((c) => ({
      serviceCode: c.serviceCode!,
      serviceName: c.serviceName || c.serviceCode!,
      totalPrice: c.totalPrice!,
      minDays: c.minTimeInTransit ?? null,
      maxDays: c.maxTimeInTransit ?? null,
      tariff: c.isTariffCover === 1,
    })),
    channel: defaultChannel(channels),
    goodsCny,
    balanceCny: balance.ok ? balance.data.availableBalance : null,
    address: [
      { label: 'Ime', value: o.name },
      { label: 'Telefon', value: phone },
      { label: 'Adresa', value: o.address },
      { label: 'Grad', value: `${o.postal} ${o.city}`.trim() },
      { label: 'Regija', value: input.province },
      { label: 'Država', value: country },
      { label: 'E-mail', value: o.email },
    ],
    remark,
    problems,
    warnings,
    sandbox: buckydropConfig().mode === 'sandbox',
  }
  return { preview, input, products: details, declared }
}

/** Read-only: fetches product variants, shipping lines and the balance so the admin can check the order before sending. */
export async function buckydropPreview(o: Order, products: Product[]): Promise<BdPreview> {
  return (await build(o, products)).preview
}

export type BdResultState = { ok?: string; error?: string }

const sendable = (o: Order) => !o.bdShopOrderNo || o.bdStatus === 'cancelled' || o.bdStatus === 'failed'

/**
 * Creates the shop order in BuckyDrop. Spends money: call only from Luka's confirmed click.
 * `picks.skus[i]` is the SKU chosen for supplier line i, `picks.channel` the shipping line.
 */
export async function sendToBuckydrop(o: Order, products: Product[], picks: { skus: string[]; channel: string }): Promise<BdResultState> {
  if (o.status !== 'paid') return { error: 'Narudžba nije u statusu "plaćeno".' }
  if (!sendable(o)) return { error: 'Narudžba je već poslana u BuckyDrop.' }
  const built = await build(o, products)
  if (built.preview.problems.length) return { error: built.preview.problems.join(' ') }
  const channel = built.preview.channels.find((c) => c.serviceCode === picks.channel)
  if (!channel) return { error: 'Odabrana dostavna linija više nije dostupna. Pripremi narudžbu ponovno.' }

  const supplier = supplierViewLines(o.items, products)
  const lines: ShopOrderLine[] = []
  for (const [i, l] of built.preview.lines.entries()) {
    const skuCode = picks.skus[i] || ''
    const sku = l.skus.find((s) => s.skuCode === skuCode)
    const p = built.products.get(l.url) ?? null
    if (!sku || !p?.spuCode || !p.platform) return { error: `${l.name}: odaberi varijantu u BuckyDropu.` }
    lines.push({
      productName: p.productName || l.name,
      productAttribute: sku.label,
      productCount: l.qty,
      productImage: p.picUrl || '',
      skuCode: sku.skuCode,
      spuCode: p.spuCode,
      productPrice: sku.priceCny ?? 0,
      platform: p.platform,
      productLink: supplier[i]?.url || l.url,
      salePrice: built.declared[i] ?? 0,
    })
  }
  const input: ShopOrderInput = { ...built.input, serviceCode: channel.serviceCode, lines }
  const problems = orderProblems(input)
  if (problems.length) return { error: problems.join(' ') }

  const attempt = (o.bdAttempt ?? 0) + 1
  const estimateFen = Math.round((lines.reduce((a, l) => a + l.productPrice * l.productCount, 0) + channel.totalPrice) * 100)
  // Claim the send first so a double click cannot create two orders.
  const [claimed] = await sql<{ id: number }[]>`
    update orders set bd_attempt = ${attempt}, bd_partner_no = ${input.partnerOrderNo}, bd_shop_order_no = '',
      bd_status = 'sending', bd_note = '', bd_channel = ${channel.serviceName}, bd_estimate_fen = ${estimateFen},
      bd_package_code = '', bd_sent_at = now(), bd_updated_at = now()
    where id = ${o.id} and status = 'paid' and coalesce(bd_attempt, 0) = ${o.bdAttempt ?? 0}
      and (bd_shop_order_no = '' or bd_status in ('cancelled', 'failed'))
    returning id`
  if (!claimed) return { error: 'Narudžba se upravo šalje ili je već poslana. Osvježi stranicu.' }

  const r = await buckydropCreateShopOrder(buildShopOrderBody(input))
  if (r.ok && r.data?.shopOrderNo) return markCreated(o.id, r.data.shopOrderNo)
  // No order number back, a timeout or "already used": look it up by our number before calling it a failure.
  const found = await buckydropOrderDetail({ partnerOrderNo: input.partnerOrderNo })
  const shopOrderNo = found.ok ? statusFromDetail(found.data).shopOrderNo : ''
  if (shopOrderNo) return markCreated(o.id, shopOrderNo)
  const error = r.ok ? 'BuckyDrop je prihvatio zahtjev, ali nije vratio broj narudžbe. Klikni "Osvježi status".' : r.error
  await sql`update orders set bd_status = ${r.ok ? 'sending' : 'failed'}, bd_note = ${error.slice(0, 500)}, bd_updated_at = now() where id = ${o.id}`
  return { error }
}

async function markCreated(orderId: number, shopOrderNo: string): Promise<BdResultState> {
  await sql`
    update orders set bd_shop_order_no = ${shopOrderNo}, bd_status = 'created', bd_note = '', bd_updated_at = now(),
      supplier_order = case when supplier_order = '' then ${shopOrderNo}::text else supplier_order end
    where id = ${orderId}`
  return { ok: `Poslano u BuckyDrop: ${shopOrderNo}. Ako se ne naplati samo s računa, plati narudžbu u BuckyDropu.` }
}

/** Cancel Shop Order. BuckyDrop allows it only before the order is submitted for purchasing. */
export async function cancelInBuckydrop(o: Order): Promise<BdResultState> {
  if (!canCancel(o.bdStatus ?? '', o.bdShopOrderNo ?? '')) return { error: 'Ova narudžba se više ne može otkazati preko API-ja.' }
  const r = await buckydropCancelShopOrder({ shopOrderNo: o.bdShopOrderNo })
  if (!r.ok) {
    if (r.code === 10010109) {
      await sql`update orders set bd_status = case when bd_status in ('created', 'failed') then 'processing' else bd_status end, bd_updated_at = now() where id = ${o.id}`
      return { error: 'Prekasno: BuckyDrop je narudžbu već predao na kupnju. Otkazati se može samo u BuckyDropu ili preko podrške.' }
    }
    return { error: r.error }
  }
  await sql`
    update orders set bd_status = 'cancelled', bd_note = 'Otkazano iz admina.', bd_updated_at = now(),
      supplier_order = case when supplier_order = bd_shop_order_no then '' else supplier_order end
    where id = ${o.id}`
  return { ok: 'Narudžba je otkazana u BuckyDropu.' }
}

async function saveTracking(orderId: number, tracking: string, carrier: string) {
  if (!tracking) return
  await sql`update orders set tracking = ${tracking}, carrier = ${carrier || 'BuckyDrop'}, tracking_url = ${trackingUrl(tracking)} where id = ${orderId}`
}

/** Read-only refresh: Order Details Query, then the parcel's tracking. For when webhooks are not set up or were missed. */
export async function refreshFromBuckydrop(o: Order): Promise<BdResultState> {
  if (!o.bdPartnerNo) return { error: 'Narudžba nije poslana preko BuckyDrop API-ja.' }
  const r = await buckydropOrderDetail(o.bdShopOrderNo ? { shopOrderNo: o.bdShopOrderNo } : { partnerOrderNo: o.bdPartnerNo })
  if (!r.ok) return { error: r.error }
  const d = statusFromDetail(r.data)
  const status = o.bdStatus === 'sending' || o.bdStatus === 'failed' ? d.status || o.bdStatus || '' : nextStatus(o.bdStatus ?? '', d.status)
  const shopOrderNo = o.bdShopOrderNo || d.shopOrderNo
  await sql`
    update orders set bd_status = ${status}, bd_shop_order_no = ${shopOrderNo},
      bd_package_code = ${d.packageCode || o.bdPackageCode || ''}, bd_note = ${d.note || o.bdNote || ''}, bd_updated_at = now(),
      supplier_order = case when supplier_order = '' then ${shopOrderNo}::text else supplier_order end
    where id = ${o.id}`
  const pkg = d.packageCode || o.bdPackageCode || ''
  if (pkg) {
    const t = await buckydropTracking(pkg)
    if (t.ok) await saveTracking(o.id, trackingFromTrace(t.data), t.data?.serviceName || '')
  }
  return { ok: 'Status osvježen.' }
}

// ---------------------------------------------------------------- webhook

export type WebhookReply = { status: number; body: string }

/** Verifies and applies one BuckyDrop V2 webhook. Duplicates are acknowledged without changing anything. */
export async function handleBuckydropWebhook(raw: string, q: { appCode: string; timestamp: string; sign: string }): Promise<WebhookReply> {
  const cfg = buckydropConfig()
  if (!cfg.appCode || !cfg.appSecret) return { status: 503, body: 'not configured' }
  if (q.appCode !== cfg.appCode || !buckydropSignOk(q.appCode, raw, q.timestamp, q.sign, cfg.appSecret)) return { status: 401, body: 'bad sign' }
  const ev = parseWebhook(raw)
  if (!ev) return { status: 200, body: 'ignored' }

  const partners = [...new Set(ev.partnerOrderNos.filter(Boolean))]
  const orders = partners.length
    ? await sql<Pick<Order, 'id' | 'bdStatus' | 'bdPartnerNo'>[]>`select id, bd_status, bd_partner_no from orders where bd_partner_no in ${sql(partners)}`
    : []
  const [inserted] = await sql<{ id: number }[]>`
    insert into buckydrop_events (dedup_key, notify_type, partner_order_no, order_id, body)
    values (${ev.key.slice(0, 500)}, ${ev.notifyType}, ${partners.join(',').slice(0, 300)}, ${orders[0]?.id ?? null}, ${sql.json(JSON.parse(raw))})
    on conflict (dedup_key) do nothing returning id`
  if (!inserted) return { status: 200, body: 'duplicate' }

  for (const o of orders) {
    const status = nextStatus(o.bdStatus ?? '', ev.status)
    await sql`
      update orders set bd_status = ${status}, bd_updated_at = now(),
        bd_note = case when ${ev.note}::text <> '' then ${ev.note}::text else bd_note end,
        bd_package_code = case when ${ev.packageCode ?? ''}::text <> '' then ${ev.packageCode ?? ''}::text else bd_package_code end,
        bd_shop_order_no = case when bd_shop_order_no = '' and ${ev.shopOrderNo ?? ''}::text <> '' then ${ev.shopOrderNo ?? ''}::text else bd_shop_order_no end
      where id = ${o.id}`
    if (ev.tracking) await saveTracking(o.id, ev.tracking, '')
  }
  return { status: 200, body: 'ok' }
}
