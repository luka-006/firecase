// Pure helpers for sending a shop order to BuckyDrop (Create Shop Order) and reading its webhooks.
// No database or network here, so node --test can run them directly.

/** Money as BuckyDrop returns it: `price` in yuan, `priceCent` in fen. */
export type BdMoney = { price?: number; priceCent?: number } | null | undefined

export type BdSku = {
  skuCode?: string
  skuName?: string
  price?: BdMoney
  proPrice?: BdMoney
  quantity?: number
  imgUrl?: string
  props?: { propName?: string; valueName?: string }[]
}

export type BdProductLite = {
  spuCode?: string
  productName?: string
  productLink?: string
  platform?: string
  picUrl?: string
  price?: BdMoney
  proPrice?: BdMoney
  beginCount?: number
  skuList?: BdSku[]
}

export type BdChannelLite = {
  serviceCode?: string
  serviceName?: string
  totalPrice?: number
  minTimeInTransit?: number
  maxTimeInTransit?: number
  available?: boolean
  unavailableReason?: string
  isTariffCover?: number
  restrictedGoods?: string
  feature?: string
}

/** Weight we assume per lighter case when asking for shipping prices. An estimate: no product weights are stored. */
export const CASE_WEIGHT_KG = 0.045

const CNY = (m: BdMoney) => (typeof m?.price === 'number' ? m.price : typeof m?.priceCent === 'number' ? m.priceCent / 100 : null)

export function skuPriceCny(sku: BdSku | undefined, product?: BdProductLite | null): number | null {
  return CNY(sku?.proPrice) ?? CNY(sku?.price) ?? CNY(product?.proPrice) ?? CNY(product?.price)
}

export function skuLabel(sku: BdSku | undefined) {
  if (!sku) return ''
  const props = (sku.props ?? []).map((p) => p.valueName?.trim()).filter(Boolean)
  return props.length ? props.join(' / ') : (sku.skuName || sku.skuCode || '').trim()
}

const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[\s_\-/|,;:()（）【】\[\]]+/g, ' ').trim()

export type SkuMatch = { skuCode: string; how: 'sku' | 'exact' | 'tokens' | 'only' } | { skuCode: ''; how: 'none' | 'ambiguous' }

/**
 * Finds the BuckyDrop SKU for one order line.
 * `sku` is the SKU we stored on the variant (may already be the BuckyDrop skuCode),
 * `option` is the supplier's option text, for example "gold" or "No2 silver grey".
 */
export function matchSku(product: BdProductLite | null | undefined, line: { option: string; sku: string }): SkuMatch {
  const list = (product?.skuList ?? []).filter((s) => s.skuCode)
  if (!list.length) return { skuCode: '', how: 'none' }
  const sku = line.sku.trim()
  if (sku) {
    const bySku = list.find((s) => s.skuCode === sku)
    if (bySku) return { skuCode: bySku.skuCode!, how: 'sku' }
  }
  if (list.length === 1) return { skuCode: list[0].skuCode!, how: 'only' }
  const option = norm(line.option)
  if (!option) return { skuCode: '', how: 'ambiguous' }

  // Only properties that differ between SKUs tell them apart ("Movement not included" on every SKU does not).
  const valuesByProp = new Map<string, Set<string>>()
  for (const s of list) for (const p of s.props ?? []) {
    const name = norm(p.propName || '')
    if (!valuesByProp.has(name)) valuesByProp.set(name, new Set())
    valuesByProp.get(name)!.add(norm(p.valueName || ''))
  }
  const varying = new Set([...valuesByProp].filter(([, v]) => v.size > 1).map(([k]) => k))
  const keyValues = (s: BdSku) => (s.props ?? []).filter((p) => varying.has(norm(p.propName || ''))).map((p) => norm(p.valueName || '')).filter(Boolean)

  const exact = list.filter((s) => {
    const vals = keyValues(s)
    return norm(skuLabel(s)) === option || norm(s.skuName || '') === option || (vals.length > 0 && vals.join(' ') === option)
  })
  if (exact.length === 1) return { skuCode: exact[0].skuCode!, how: 'exact' }

  // Every distinguishing value appears as whole words in the option ("No2 silver grey" names "silver grey").
  const padded = ` ${option} `
  const scored = list
    .map((s) => ({ s, vals: keyValues(s) }))
    .filter(({ vals }) => vals.length > 0 && vals.every((v) => padded.includes(` ${v} `)))
    .map(({ s, vals }) => ({ s, score: vals.reduce((a, v) => a + v.length, 0) }))
    .sort((a, b) => b.score - a.score)
  if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) {
    return { skuCode: scored[0].s.skuCode!, how: 'tokens' }
  }
  return { skuCode: '', how: 'ambiguous' }
}

const CLOTHING_ONLY = /clothing|garment|apparel|服装|服饰/i

/** Channels we can use: available, and not lines that only take clothing. Cheapest first. */
export function usableChannels(channels: BdChannelLite[]): BdChannelLite[] {
  return channels
    .filter((c) => c.available !== false && c.serviceCode && typeof c.totalPrice === 'number')
    .filter((c) => !CLOTHING_ONLY.test(c.serviceName || '') && !/only\s+(ordinary\s+)?clothing/i.test(c.restrictedGoods || ''))
    .sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0))
}

/** Default pick: the cheapest line that covers import duties (our terms say we pay them), else the cheapest. */
export function defaultChannel(channels: BdChannelLite[]): string {
  const usable = usableChannels(channels)
  const covered = usable.find((c) => c.isTariffCover === 1)
  return (covered ?? usable[0])?.serviceCode ?? ''
}

/** Partner order number sent to BuckyDrop. Unique per account, so a resend after cancelling gets a suffix. Max 32 characters. */
export function partnerOrderNo(orderNumber: number, attempt: number) {
  const base = `FC${orderNumber}`
  return attempt > 1 ? `${base}-${attempt}` : base
}

const COUNTRY_EN: Record<string, string> = {
  AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', CY: 'Cyprus', CZ: 'Czech Republic', DE: 'Germany', DK: 'Denmark',
  EE: 'Estonia', ES: 'Spain', FI: 'Finland', FR: 'France', GR: 'Greece', HR: 'Croatia', HU: 'Hungary', IE: 'Ireland',
  IT: 'Italy', LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', MT: 'Malta', NL: 'Netherlands', PL: 'Poland',
  PT: 'Portugal', RO: 'Romania', SE: 'Sweden', SI: 'Slovenia', SK: 'Slovakia', US: 'United States',
  BA: 'Bosnia and Herzegovina', RS: 'Serbia', ME: 'Montenegro',
}

export function countryNameEn(code: string) {
  const key = (code || 'HR').toUpperCase()
  return COUNTRY_EN[key] || key
}

export type ShopOrderLine = {
  productName: string
  productAttribute: string
  productCount: number
  productImage?: string
  skuCode: string
  spuCode: string
  /** Supplier unit cost in CNY yuan. */
  productPrice: number
  platform: string
  productLink: string
  /** Our selling price per unit in the order currency, for the customs declaration. */
  salePrice: number
}

export type ShopOrderInput = {
  partnerOrderNo: string
  orderNumber: number
  orderTimeMs: number
  name: string
  phone: string
  email: string
  street: string
  postal: string
  city: string
  /** County for Croatia, state for the US; falls back to the city because BuckyDrop requires a province. */
  province: string
  countryCode: string
  /** 'EUR' or 'USD'. */
  currency: string
  serviceCode: string
  remark: string
  lines: ShopOrderLine[]
}

const cut = (s: string, n: number) => s.trim().slice(0, n)

/** BuckyDrop only takes an order-level remark (max 500). Their 1688 buyers want engravings as "SKU x / Product: Engrave 'text'". */
export const REMARK_MAX = 500

export function engravingRemark(lines: { skuCode: string; productName: string; engraving: string }[]) {
  return lines
    .filter((l) => l.engraving.trim())
    .map((l) => `SKU ${l.skuCode || '?'} / ${l.productName.trim()}: Engrave '${l.engraving.trim().replace(/'/g, '\u2019')}'`)
    .join('; ')
}

/** Engravings go first so nothing of them is ever cut; null when the whole remark does not fit. */
export function buildRemark(supplierNote: string, engravings: string, notes: string[]) {
  const parts = [engravings ? `ENGRAVING: ${engravings}.` : '', supplierNote, ...notes].filter(Boolean)
  const remark = parts.join(' ')
  return remark.length <= REMARK_MAX ? remark : engravings && `ENGRAVING: ${engravings}.`.length > REMARK_MAX ? null : remark
}
const money2 = (n: number) => Math.round(n * 100) / 100

/** Request body for POST /api/rest/v2/adapt/adaptation/order/shop-order/create. */
export function buildShopOrderBody(i: ShopOrderInput) {
  const country = i.countryCode.toUpperCase()
  const lines = i.lines.map((l) => ({
    productName: cut(l.productName, 500),
    productAttribute: cut(l.productAttribute, 400),
    productCount: l.productCount,
    ...(l.productImage ? { productImage: cut(l.productImage, 300) } : {}),
    skuCode: l.skuCode,
    spuCode: l.spuCode,
    productPrice: money2(l.productPrice),
    platform: l.platform,
    productLink: cut(l.productLink, 300),
    partnerSalePrice: money2(Math.max(0.01, l.salePrice)),
  }))
  return {
    partnerOrderNo: i.partnerOrderNo,
    partnerOrderNoName: `Firecase #${i.orderNumber}`,
    orderTime: i.orderTimeMs,
    contactName: cut(i.name, 100),
    contactPhone: cut(i.phone, 50),
    email: cut(i.email, 200),
    country: countryNameEn(country),
    countryCode: country,
    province: cut(i.province || i.city, 200),
    city: cut(i.city, 200),
    detailAddress: cut(i.street, 500),
    postCode: cut(i.postal, 50),
    orderRemark: cut(i.remark, 500),
    orderDeliveryLogistics: i.serviceCode,
    partnerSaleCurrency: i.currency.toUpperCase(),
    orderTotalAmount: money2(lines.reduce((a, l) => a + l.partnerSalePrice * l.productCount, 0)),
    productList: lines,
  }
}

/** Problems that stop the send, in Croatian for the admin. */
export function orderProblems(i: Pick<ShopOrderInput, 'phone' | 'street' | 'city' | 'countryCode' | 'serviceCode' | 'lines'>): string[] {
  const out: string[] = []
  if (!i.lines.length) out.push('Narudžba nema stavki.')
  if (i.lines.some((l) => !l.skuCode || !l.spuCode)) out.push('Za neku stavku nije odabrana varijanta u BuckyDropu.')
  if (i.lines.some((l) => !(l.productPrice > 0))) out.push('Za neku stavku BuckyDrop nije vratio cijenu.')
  if (!i.serviceCode) out.push('Nije odabrana dostavna linija.')
  if (!i.phone.trim()) out.push('Kupac nema broj telefona, a BuckyDrop ga traži.')
  if (!i.street.trim() || !i.city.trim()) out.push('Adresa nije potpuna.')
  if (!/^[A-Z]{2}$/.test(i.countryCode.toUpperCase())) out.push('Nepoznata država.')
  return out
}

// ---------------------------------------------------------------- statuses

/** Our short BuckyDrop status on the order. Ordered by progress; a webhook never moves an order backwards. */
export const BD_STATUS_RANK: Record<string, number> = {
  '': 0,
  sending: 0,
  failed: 1,
  created: 2,
  pending_payment: 3,
  paid: 4,
  processing: 5,
  in_warehouse: 6,
  parcel: 7,
  shipped: 8,
  fulfilled: 9,
  cancelled: 10,
}

export const BD_STATUS_LABEL: Record<string, string> = {
  sending: 'Slanje u tijeku (osvježi status)',
  failed: 'Greška pri kreiranju',
  created: 'Poslano u BuckyDrop',
  pending_payment: 'Čeka plaćanje u BuckyDropu',
  paid: 'Plaćeno',
  processing: 'U obradi',
  in_warehouse: 'U skladištu BuckyDropa',
  parcel: 'Paket pripremljen',
  shipped: 'Paket poslan',
  fulfilled: 'Sve poslano',
  cancelled: 'Otkazano',
}

/** Next status: keeps the higher one, except that a cancel or a failure always wins over "created". */
export function nextStatus(current: string, incoming: string) {
  if (!incoming) return current
  if (incoming === 'cancelled') return 'cancelled'
  if (current === 'cancelled') return current
  if (incoming === 'failed') return current === '' || current === 'created' ? 'failed' : current
  return (BD_STATUS_RANK[incoming] ?? 0) > (BD_STATUS_RANK[current] ?? 0) ? incoming : current
}

/** Cancel Shop Order works only before BuckyDrop submits the order for purchasing (usually minutes after creation). */
export function canCancel(status: string, shopOrderNo: string) {
  return Boolean(shopOrderNo) && (status === 'created' || status === 'failed')
}

const ORDER_STATUS: Record<number, string> = { 0: 'pending_payment', 1: 'paid', 3: 'processing', 5: 'processing', 6: 'processing', 7: 'in_warehouse', 8: 'cancelled', 9: 'in_warehouse' }
const PARCEL_STATUS: Record<number, string> = { 1: 'parcel', 2: 'parcel', 3: 'shipped', 4: 'shipped', 5: '', 6: 'parcel', 7: 'parcel', 8: 'parcel' }

// Purchase order statuses from Order Details Query: 0 unpaid; 1 paid; 2 reviewed; 3 processing; 4 to be confirmed;
// 5 ordered; 6 shipped (by the seller to the warehouse); 7 signed in; 8 cancelled; 9 inbound; 10 outbound processing;
// 11 sent for international delivery.
const PO_STATUS: Record<number, string> = { 0: 'pending_payment', 1: 'paid', 2: 'paid', 3: 'processing', 4: 'processing', 5: 'processing', 6: 'processing', 7: 'in_warehouse', 8: 'cancelled', 9: 'in_warehouse', 10: 'parcel', 11: 'shipped' }

export type BdDetailLite = {
  shopOrderInfo?: { shopOrderNo?: string } | null
  soOrderInfo?: { orderStatus?: number; failureReasonList?: { failureContent?: string }[] | null } | null
  poOrderList?: { orderStatus?: number }[] | null
  orderPackageList?: { packageInfo?: { packageCode?: string } | null }[] | null
}

/** Status, parcel code and a note from Order Details Query. The slowest purchase order decides the status. */
export function statusFromDetail(d: BdDetailLite | null | undefined): { status: string; packageCode: string; note: string; shopOrderNo: string } {
  const shopOrderNo = d?.shopOrderInfo?.shopOrderNo || ''
  const packageCode = (d?.orderPackageList ?? []).map((p) => p?.packageInfo?.packageCode || '').find(Boolean) || ''
  const reasons = (d?.soOrderInfo?.failureReasonList ?? []).map((r) => r?.failureContent || '').filter(Boolean).join('; ')
  const pos = (d?.poOrderList ?? []).map((p) => p?.orderStatus).filter((n): n is number => typeof n === 'number')
  let status = shopOrderNo ? 'created' : ''
  if (d?.soOrderInfo?.orderStatus === 2) status = 'cancelled'
  else if (pos.length) {
    const open = pos.filter((n) => n !== 8)
    if (!open.length) status = 'cancelled'
    else status = open.map((n) => PO_STATUS[n] ?? 'processing').sort((a, b) => (BD_STATUS_RANK[a] ?? 0) - (BD_STATUS_RANK[b] ?? 0))[0]
  } else if (d?.soOrderInfo?.orderStatus === 1) status = 'paid'
  if (packageCode && (BD_STATUS_RANK[status] ?? 0) < BD_STATUS_RANK.parcel && status !== 'cancelled') status = 'parcel'
  return { status, packageCode, note: reasons ? `BuckyDrop: ${reasons}` : '', shopOrderNo }
}

/** Tracking number from Logistics Tracking Query: the carrier's number first, it is the one the customer can follow. */
export function trackingFromTrace(t: { traceNo?: string; providerTraceNo?: string; carrierTraceNo?: string } | null | undefined) {
  return (t?.carrierTraceNo || t?.providerTraceNo || t?.traceNo || '').trim()
}

// ---------------------------------------------------------------- webhooks

export type BdWebhook = {
  notifyType: string
  /** Dedup key: notifyType + business id + event/state, as the docs advise (no global message id). */
  key: string
  partnerOrderNos: string[]
  status: string
  note: string
  tracking?: string
  carrier?: string
  packageCode?: string
  shopOrderNo?: string
}

const S = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const N = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
const O = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const A = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Reads a V2 webhook body ({notifyType, notifyBody}). Returns null when it is not JSON or not V2. */
export function parseWebhook(raw: string): BdWebhook | null {
  let j: Record<string, unknown>
  try {
    j = O(JSON.parse(raw))
  } catch {
    return null
  }
  const type = S(j.notifyType)
  const body = O(j.notifyBody)
  if (!type || !j.notifyBody) return null
  const event = S(body.event)
  const data = O(body.data)
  const base = { notifyType: type, status: '', note: '' }

  if (type === '10') {
    const partner = S(data.partnerOrderNo)
    const infos = A(data.orderInfoList).map(O)
    const codes = infos.map((i) => `${S(i.orderCode)}:${S(i.orderStatus)}`).sort().join(',')
    if (event === 'order.failed') {
      const fail = O(data.failedInfo)
      return { ...base, key: `10:${partner}:failed:${S(fail.failCode)}`, partnerOrderNos: [partner], status: 'failed', note: S(fail.failMessage) || S(fail.failCode) }
    }
    // Lowest status across the platform orders: the order is only as far as its slowest part.
    const statuses = infos.map((i) => N(i.orderStatus)).filter((n) => !Number.isNaN(n))
    const allCancelled = statuses.length > 0 && statuses.every((s) => s === 8)
    const open = statuses.filter((s) => s !== 8)
    const rank = (s: number) => BD_STATUS_RANK[ORDER_STATUS[s] ?? ''] ?? 0
    const lowest = open.sort((a, b) => rank(a) - rank(b))[0]
    const status = allCancelled ? 'cancelled' : lowest === undefined ? '' : ORDER_STATUS[lowest] ?? ''
    return { ...base, key: `10:${partner}:${event}:${codes}`, partnerOrderNos: [partner], status }
  }

  if (type === '11') {
    const partners = A(data.partnerOrderNoList).map(S).filter(Boolean)
    const order = S(data.orderCode)
    if (event === 'logistics.forecast.failed') {
      const fail = O(data.forecastFailInfo)
      return { ...base, key: `11:${order}:${event}:${S(fail.failureCode)}`, partnerOrderNos: partners, note: `Logistika: ${S(fail.failureReason) || S(fail.failureCode) || 'neuspjelo'}` }
    }
    const waybill = S(data.logisticsOrder)
    const turn = S(data.turnOrder)
    const tracking = turn || waybill
    return {
      ...base,
      key: `11:${order}:${event}:${waybill}:${turn}:${S(data.totalFee)}`,
      partnerOrderNos: partners,
      status: event === 'logistics.forecast.success' ? 'parcel' : '',
      ...(tracking ? { tracking } : {}),
    }
  }

  if (type === '16') {
    const pkg = S(data.packageCode)
    const st = N(data.status)
    const status = Number.isNaN(st) ? '' : PARCEL_STATUS[st] ?? ''
    return {
      ...base,
      key: `16:${pkg}:${S(data.status)}`,
      partnerOrderNos: A(data.partnerOrderNoList).map(S).filter(Boolean),
      status,
      note: st === 5 ? 'Paket otkazan u BuckyDropu.' : st === 7 ? 'Paket odbijen na pregledu u BuckyDropu.' : '',
      ...(pkg ? { packageCode: pkg } : {}),
    }
  }

  if (type === '18') {
    const partner = S(data.thirdOrderNo)
    const fs = N(data.fulfillmentStatus)
    const status = fs === 3 ? 'fulfilled' : fs === 4 ? 'cancelled' : ''
    return {
      ...base,
      key: `18:${S(data.openOrderNo) || partner}:${S(data.fulfillmentStatus)}`,
      partnerOrderNos: partner ? [partner] : [],
      status,
      note: fs === 4 ? `Otkazano (${S(data.operator) || '?'}): ${S(data.cancelReason)}`.trim() : '',
      ...(S(data.openOrderNo) ? { shopOrderNo: S(data.openOrderNo) } : {}),
    }
  }

  // 9, 12-15, 17, 19, 20: logged only. Key from the identifiers the body carries.
  const id = S(data.orderCode) || S(data.packageCode) || S(data.poOrderCode) || S(body.orderNo) || S(data.orderNo) || S(data.partnerOrderNo)
  const partners = [S(data.partnerOrderNo), ...A(data.partnerOrderNoList).map(S)].filter(Boolean)
  return { ...base, key: `${type}:${id}:${event}:${S(body.tradeType)}:${S(body.feeType)}:${S(data.status)}`, partnerOrderNos: partners }
}

/** 17track link for a tracking number. */
export function trackingUrl(tracking: string) {
  const t = tracking.trim()
  return t ? `https://t.17track.net/en#nums=${encodeURIComponent(t)}` : ''
}
