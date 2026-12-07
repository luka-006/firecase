import type { Locale } from './routes'

// sup = točan tekst opcije kod dobavljača (npr. "No2 silver grey")
// supplierSku / supplierNote = neobavezno, samo admin
export type Variant = {
  hr: string
  en: string
  sup?: string
  supplierSku?: string
  supplierNote?: string
  stock?: number | null
  /** One of the product photos that shows this colour. The shop switches to it when the colour is picked. */
  image?: string
}

export type ProposalStatus = 'draft' | 'review' | 'rejected' | 'accepted'

export const QUALITY_TAGS = ['Premium', 'Metal', 'Leather', 'Quality', 'Heavy', 'Luxury'] as const
export type QualityTag = (typeof QUALITY_TAGS)[number]

export type ProductProposal = {
  id: number
  status: ProposalStatus
  nameHr: string
  nameEn: string
  shortHr: string
  shortEn: string
  descHr: string
  descEn: string
  images: string[]
  variants: Variant[]
  supplierUrl: string
  costCents: number | null
  estDeliveryHr: string
  estDeliveryEn: string
  weightDims: string
  materialHr: string
  materialEn: string
  manufacturer: string
  euResponsible: string
  safetyHr: string
  safetyEn: string
  qualityTags: QualityTag[]
  notes: string
  sources: string
  rejectReason: string | null
  productId: number | null
  createdAt: Date
  updatedAt: Date
}

export type Product = {
  id: number
  slug: string
  nameHr: string
  nameEn: string
  shortHr: string
  shortEn: string
  descHr: string
  descEn: string
  priceCents: number
  compareCents: number | null
  images: string[]
  variants: Variant[]
  fits: string
  stock: number | null
  active: boolean
  featured: boolean
  sort: number
  sku: string
  materialHr: string
  materialEn: string
  manufacturer: string
  euResponsible: string
  safetyHr: string
  safetyEn: string
  supplierUrl: string
  costCents: number | null
  proposalId?: number | null
  lowest30?: number | null
  /** product = a single case. set = a bundle of existing cases. */
  kind?: 'product' | 'set'
  /** Case can be engraved. Independent of the display name. */
  engrave?: boolean
  setItems?: { productId: number; slug: string; colour?: string }[]
  freeShipping?: boolean
  sizeMix?: string
  setProposalId?: number | null
}

type LocalizedField = 'name' | 'short' | 'desc' | 'material' | 'safety'
export function loc(p: Product, field: LocalizedField, locale: Locale): string {
  const en = p[`${field}En` as keyof Product] as string
  const hr = p[`${field}Hr` as keyof Product] as string
  return locale === 'en' && en ? en : hr
}

export type OrderComponent = {
  productId: number
  slug: string
  name: string
  qty: number
  image?: string
  unitCents: number
  supplierUrl?: string
  supplierOption?: string
  supplierSku?: string
  supplierNote?: string
  costCents?: number | null
  variant?: string
  variantIndex?: number
}

export type OrderItem = {
  productId: number
  slug: string
  name: string
  variant: string
  variantIndex?: number
  qty: number
  unitCents: number
  image?: string
  supplierUrl?: string
  supplierOption?: string
  supplierSku?: string
  supplierNote?: string
  costCents?: number | null
  /** Included cases, snapshotted when a set is ordered. */
  components?: OrderComponent[]
  sizeMix?: string
  engraving?: string
  /** Font id from lib/engrave-fonts.ts, set whenever engraving is. */
  engravingFont?: number
}

export type Order = {
  id: number
  /** Customer-facing 6-digit number. Internal `id` stays sequential. */
  orderNumber: number
  publicId: string
  userId: number | null
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled' | 'refunded'
  email: string
  name: string
  phone: string
  address: string
  city: string
  postal: string
  country: string
  note: string
  items: OrderItem[]
  subtotalCents: number
  discountCents: number
  /** 10% extra-case discount, separate from a promo code. */
  upsellDiscountCents?: number
  /** 5% review code, separate from the upsell discount. */
  promoDiscountCents?: number
  promoCode?: string | null
  discountCodeId?: number | null
  promoWarning?: string | null
  shippingCents: number
  totalCents: number
  locale: Locale
  /** All amounts of the order are in this currency. Old orders are euros. */
  currency: 'eur' | 'usd'
  /** Dollars per euro the prices used (US orders only). */
  usdRate: number | null
  /** US state for US orders. */
  region: string
  /** Browser ids for Meta; consent is the cookie choice at checkout ('all' or 'necessary'). */
  metaAttribution: { fbp?: string; fbc?: string; ip?: string; ua?: string; consent?: string } | null
  metaCapiSentAt: Date | null
  metaCapiError: string | null
  stripeSessionId: string | null
  stripePaymentIntent: string | null
  paymentMethod: string | null
  tracking: string
  carrier: string
  trackingUrl: string
  confirmationEmailSentAt: Date | null
  confirmationEmailError: string | null
  invoiceEmailSentAt: Date | null
  invoiceEmailError: string | null
  invoiceAdminNotifiedAt: Date | null
  shippedEmailSentAt: Date | null
  shippedEmailError: string | null
  reviewRequestSentAt: Date | null
  reviewRequestError: string | null
  supplierOrder: string
  /** BuckyDrop Order API: partner order number we sent (empty when not sent through the API). */
  bdPartnerNo?: string
  bdShopOrderNo?: string
  /** Short status from lib/buckydrop-order.ts (BD_STATUS_LABEL). */
  bdStatus?: string
  bdNote?: string
  bdChannel?: string
  bdEstimateFen?: number | null
  bdPackageCode?: string
  bdAttempt?: number
  bdSentAt?: Date | null
  bdUpdatedAt?: Date | null
  paidAt: Date | null
  shippedAt: Date | null
  createdAt: Date
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

export type Review = {
  id: number
  orderId: number
  productId: number | null
  itemIndex: number
  productName: string
  variant: string
  rating: number
  body: string
  displayName: string
  locale: Locale
  status: ReviewStatus
  createdAt: Date
  moderatedAt: Date | null
}

export type DiscountCode = {
  id: number
  code: string
  percent: number
  email: string
  issuedOrderId: number | null
  singleUse: boolean
  expiresAt: Date
  createdAt: Date
  usedAt: Date | null
  usedOrderId: number | null
  reservedOrderId?: number | null
  reservedUntil?: Date | null
}

export type InvoiceData = {
  seller: { legalName: string; address: string; postal: string; city: string; oib: string; email: string }
  buyer: { name: string; email: string; address: string; postal: string; city: string; country: string }
  items: { name: string; variant?: string; qty: number; unitCents: number; totalCents: number }[]
  shippingCents: number
  discountCents: number
  upsellDiscountCents?: number
  promoDiscountCents?: number
  promoCode?: string
  totalCents: number
  paymentLabel: string
  orderPublicId: string
  orderId: number
  orderNumber?: number
  operatorOib: string
  premises: string
  device: string
  seqMode: 'P' | 'N'
  locale: Locale
  stornoOfNumber?: string
  /** Invoice currency; missing on old invoices (euros). */
  currency?: 'eur' | 'usd'
  /** USD invoices: HNB middle rate (dollars for 1 €) and its date, used for the euro amount. */
  hnbUsdPerEur?: number
  hnbDate?: string
}

export type Invoice = {
  id: number
  orderId: number
  year: number
  seq: number
  number: string
  issuedAt: Date
  totalCents: number
  paymentCode: string
  stornoOf: number | null
  zki: string | null
  jir: string | null
  fiscalStatus: 'off' | 'ok' | 'pending' | 'error'
  fiscalError: string | null
  fiscalAttempts: number
  lastAttemptAt: Date | null
  soloId: string | null
  soloNumber: string | null
  soloPdfUrl: string | null
  soloStornoAt: Date | null
  data: InvoiceData
}
