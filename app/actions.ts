'use server'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { clearUserSession, getUser, setUserSession } from '@/lib/auth'
import { t } from '@/lib/dict'
import { href, isLocale, type Locale } from '@/lib/routes'
import { priceOrder, stripeCouponName } from '@/lib/commerce'
import { exceedsStock } from '@/lib/stock'
import { clientIpFromHeaders } from '@/lib/client-ip'
import { findPromo, releasePromoReservation, reservePromo } from '@/lib/discount-codes'
import { checkRateLimit, hitRateLimit } from '@/lib/auth/rate-limit'
import { promoHoldUntil } from '@/lib/promo'
import { isOrderNumberConflict, randomOrderNumber } from '@/lib/order-number.mjs'
import { getProductsByIds, getProductsByIdsAll } from '@/lib/products'
import { engravingText } from '@/lib/engrave'
import { DEFAULT_ENGRAVE_FONT, engraveFont } from '@/lib/engrave-fonts'
import { componentSnapshots } from '@/lib/set-order'
import { BUILD_SET_MAX, BUILD_SET_MIN, buildableCase, builtSetFreeShipping, builtSetSizeOk, priceBuiltSet, soldOnlyInSet } from '@/lib/set-builder'
import { orderStockGroups, quoteSet } from '@/lib/setovi'
import { getSettingsFresh } from '@/lib/settings'
import { stripe } from '@/lib/stripe'
import { newPublicId } from '@/lib/orders'
import { sendPasswordReset } from '@/lib/mail'
import { EU_COUNTRIES, SITE_URL, STRIPE_STATEMENT_DESCRIPTOR } from '@/lib/config'
import type { OrderComponent, OrderItem } from '@/lib/types'
import { EU_MARKET, marketCents, usMarket } from '@/lib/market'
import { isUsState, isUsZip } from '@/lib/us-states'

type State = { error?: string; ok?: string } | null

const localeOf = (f: FormData): Locale => {
  const l = String(f.get('locale') || 'hr')
  return isLocale(l) ? l : 'hr'
}
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? '').trim().slice(0, max)
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
const PROMO_LIMIT = { maxHits: 10, windowSec: 60 }

async function promoRateMessage(locale: Locale) {
  const ip = clientIpFromHeaders(await headers())
  const key = sha(ip || 'unknown')
  const gate = await checkRateLimit('promo_code', key, PROMO_LIMIT)
  if (!gate.ok) return t(locale).errors.promoRate
  await hitRateLimit('promo_code', key, PROMO_LIMIT)
  return ''
}

function promoError(locale: Locale, reason: 'invalid' | 'used' | 'expired' | 'reserved') {
  const d = t(locale).errors
  if (reason === 'used') return d.promoUsed
  if (reason === 'expired') return d.promoExpired
  if (reason === 'reserved') return d.promoReserved
  return d.promo
}

// ---------- Blagajna ----------
const cartSchema = z.array(z.object({
  id: z.number().int(),
  vi: z.number().int(),
  qty: z.number().int().min(1).max(99),
  engraving: z.string().max(40).optional(),
  engravingFont: z.number().int().min(1).max(99).optional(),
  /** Cases of a set the customer built. The line's own id is 0. */
  parts: z.array(z.object({ id: z.number().int().positive(), vi: z.number().int() })).max(BUILD_SET_MAX).optional(),
})).min(1).max(50)

/** Stripe shows one name per line; a built set lists its cases there too. */
function stripeLineName(i: OrderItem) {
  const base = i.variant ? `${i.name} (${i.variant})` : i.name
  const parts = !i.productId && i.components?.length
    ? i.components.map((c) => (c.variant ? `${c.name} ${c.variant}` : c.name)).join(', ')
    : ''
  return [base, parts, i.engraving, i.engraving && i.engravingFont ? `Font ${i.engravingFont}` : ''].filter(Boolean).join(' · ').slice(0, 250)
}

export async function startCheckout(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const d = t(locale)
  let cart: z.infer<typeof cartSchema>
  try {
    cart = cartSchema.parse(JSON.parse(String(f.get('cart') || '[]')))
  } catch {
    return { error: d.errors.cartEmpty }
  }
  const c = {
    name: str(f, 'name'), email: str(f, 'email').toLowerCase(), phone: str(f, 'phone', 40),
    address: str(f, 'address'), city: str(f, 'city', 100), postal: str(f, 'postal', 20),
    country: str(f, 'country', 2).toUpperCase() || 'HR', note: str(f, 'note', 1000),
    region: str(f, 'region', 2).toUpperCase(),
  }
  if (!c.name || !c.address || !c.city || !c.postal || !c.phone || !z.email().safeParse(c.email).success) return { error: d.errors.required }
  if (f.get('terms') !== 'on') return { error: d.errors.terms }

  const s = await getSettingsFresh()
  // A US address is the US shop: dollars and US delivery, only while it is switched on in admin.
  const us = c.country === 'US'
  const allowed = us ? (s.shipUs ? ['US'] : []) : s.shipEu ? EU_COUNTRIES : ['HR']
  if (!allowed.includes(c.country)) return { error: d.errors.country }
  if (us && (!isUsState(c.region) || !isUsZip(c.postal))) return { error: d.errors.usAddress }
  if (!us) c.region = ''
  const market = us ? usMarket(s.usdRate, s.usCurrency) : EU_MARKET
  const currency = market.currency
  /** Stored euro prices in the order's currency. Line by line, the same way the shop shows them. */
  const px = (eurCents: number) => marketCents(eurCents, market)

  const plain = cart.filter((line) => !line.parts?.length)
  const partIds = cart.flatMap((line) => (line.parts ?? []).map((part) => part.id))
  const products = await getProductsByIds([...new Set([...plain.map((i) => i.id), ...partIds])])
  const items: OrderItem[] = []
  for (const id of new Set(plain.map((line) => line.id))) {
    const p = products.find((x) => x.id === id)
    if (!p) return { error: d.errors.stock }
    // Plain cases are sold only inside a set ("Napravi svoj set") while SINGLE_CASES_FOR_SALE is off.
    if (soldOnlyInSet(p)) return { error: d.errors.setOnly }
    const lines = plain.filter((line) => line.id === id)
    if (lines.some((line) => line.vi >= 0 && !p.variants[line.vi])) return { error: d.errors.stock }
    if (exceedsStock(p, lines)) return { error: d.errors.stockQty }
  }
  const componentIds = [...new Set(products.flatMap((p) => p.kind === 'set' ? (p.setItems ?? []).map((item) => item.productId) : []))]
  const extras = await getProductsByIdsAll(componentIds.filter((id) => !products.some((p) => p.id === id)))
  const catalog = [...products, ...extras]
  for (const line of cart) {
    if (line.parts?.length) {
      if (!builtSetSizeOk(line.parts.length)) return { error: d.errors.setSize(BUILD_SET_MIN, BUILD_SET_MAX) }
      const components: OrderComponent[] = []
      for (const ref of line.parts) {
        const part = products.find((x) => x.id === ref.id)
        if (!part || !buildableCase(part)) return { error: d.errors.stock }
        const pv = ref.vi >= 0 ? part.variants[ref.vi] : undefined
        if (part.variants.length ? !pv : ref.vi >= 0) return { error: d.errors.stock }
        components.push({
          productId: part.id, slug: part.slug,
          name: locale === 'en' && part.nameEn ? part.nameEn : part.nameHr,
          qty: 1, image: part.images[0], unitCents: part.priceCents,
          supplierUrl: part.supplierUrl || '', supplierOption: pv?.sup ?? '',
          supplierSku: pv?.supplierSku ?? '', supplierNote: pv?.supplierNote ?? '',
          costCents: part.costCents ?? null,
          variant: pv ? (locale === 'en' && pv.en ? pv.en : pv.hr) : '',
          variantIndex: ref.vi >= 0 ? ref.vi : undefined,
        })
      }
      // Price comes from the database, never from the browser.
      const quote = priceBuiltSet(components.map((part) => part.unitCents))
      const costKnown = components.every((part) => part.costCents != null)
      items.push({
        productId: 0, slug: '',
        name: `${d.buildName} (${d.buildCount(quote.count)})`,
        variant: '', qty: line.qty, unitCents: px(quote.totalCents), image: components[0]?.image,
        supplierUrl: '', supplierOption: '', supplierSku: '', supplierNote: '',
        costCents: costKnown ? components.reduce((sum, part) => sum + (part.costCents ?? 0), 0) : null,
        components,
      })
      continue
    }
    const p = products.find((x) => x.id === line.id)
    if (!p) return { error: d.errors.stock }
    const v = line.vi >= 0 ? p.variants[line.vi] : undefined
    let components: OrderItem['components']
    let sizeMix: string | undefined
    let costCents = p.costCents ?? null
    if (p.kind === 'set') {
      const snap = componentSnapshots(p.setItems ?? [], catalog, locale)
      if (!snap.ok) return { error: d.errors.stock }
      components = snap.components
      sizeMix = p.sizeMix || ''
      costCents = quoteSet(p.priceCents, snap.components.map((part) => ({ priceCents: part.unitCents, costCents: part.costCents ?? null }))).costCents
    }
    let engraving: string | undefined
    let engravingFont: number | undefined
    if (p.engrave && p.kind !== 'set') {
      const parsed = engravingText(line.engraving || '')
      if (!parsed.ok) return { error: d.engravingError }
      engraving = parsed.text || undefined
      if (engraving) engravingFont = (engraveFont(line.engravingFont) ?? engraveFont(DEFAULT_ENGRAVE_FONT))?.id
    }
    items.push({
      productId: p.id, slug: p.slug,
      name: locale === 'en' && p.nameEn ? p.nameEn : p.nameHr,
      variant: v ? (locale === 'en' && v.en ? v.en : v.hr) : '',
      variantIndex: line.vi >= 0 ? line.vi : undefined,
      qty: line.qty, unitCents: px(p.priceCents), image: p.images[0],
      supplierUrl: p.supplierUrl || '', supplierOption: v?.sup ?? '',
      supplierSku: v?.supplierSku ?? '', supplierNote: v?.supplierNote ?? '',
      costCents,
      components,
      sizeMix,
      ...(engraving ? { engraving, ...(engravingFont ? { engravingFont } : {}) } : {}),
    })
  }
  for (const group of orderStockGroups(items)) {
    const stocked = catalog.find((p) => p.id === group.productId)
    if (!stocked || exceedsStock(stocked, group.lines)) return { error: d.errors.stockQty }
  }
  const subtotal = items.reduce((a, i) => a + i.unitCents * i.qty, 0)
  const qty = items.reduce((a, i) => a + i.qty, 0)
  const promoRaw = str(f, 'promo', 32)
  if (promoRaw) {
    const limited = await promoRateMessage(locale)
    if (limited) return { error: limited }
  }
  const promo = promoRaw ? await findPromo(promoRaw) : null
  if (promo && !promo.ok) return { error: promoError(locale, promo.reason) }
  // A ready set with free delivery, or a built set big enough for it (8 cases and more).
  const freeShip = cart.some((line) => (line.parts?.length ? builtSetFreeShipping(line.parts.length) : products.find((p) => p.id === line.id)?.freeShipping))
  const priced = priceOrder(subtotal, qty, f.get('upsell') === '1', c.country, s, promo?.ok ? promo.percent : 0, freeShip)
  // Browser ids for Meta's server-side Purchase event (US shop only, where the pixel runs).
  let metaAttribution: Record<string, string> | null = null
  if (us) {
    const jar = await cookies()
    const h = await headers()
    metaAttribution = Object.fromEntries(Object.entries({
      fbp: jar.get('_fbp')?.value ?? '',
      fbc: jar.get('_fbc')?.value ?? '',
      ip: clientIpFromHeaders(h) ?? '',
      ua: (h.get('user-agent') ?? '').slice(0, 400),
      consent: str(f, 'consent', 12),
    }).filter(([, v]) => v))
  }
  const discount = priced.discountCents
  const shipping = priced.shippingCents
  const total = priced.totalCents

  const st = stripe()
  if (!st) return { error: d.errors.payments }

  const user = await getUser()
  if (user && f.get('save') === 'on') {
    await sql`update users set name = ${c.name}, phone = ${c.phone}, address = ${c.address}, city = ${c.city},
      postal = ${c.postal}, country = ${c.country} where id = ${user.id}`
  }

  const publicId = newPublicId()
  let order: { id: number; orderNumber: number } | undefined
  for (let attempt = 0; attempt < 8; attempt++) {
    const orderNumber = randomOrderNumber()
    try {
      const [row] = await sql<{ id: number; orderNumber: number }[]>`insert into orders ${sql({
        publicId, orderNumber, userId: user?.id ?? null, ...c, items: sql.json(items as never),
        subtotalCents: subtotal, discountCents: discount, shippingCents: shipping, totalCents: total, locale,
        currency, usdRate: currency === 'usd' ? market.usdRate : null,
        metaAttribution: metaAttribution ? sql.json(metaAttribution) : null,
        discountCodeId: promo?.ok ? promo.id : null,
        promoCode: promo?.ok ? promo.code : '',
        promoDiscountCents: priced.promoDiscountCents,
        upsellDiscountCents: priced.upsellDiscountCents,
      })} returning id, order_number`
      order = row
      break
    } catch (e) {
      if (!isOrderNumberConflict(e) || attempt === 7) throw e
    }
  }
  if (!order?.orderNumber) return { error: d.errors.generic }

  const holdUntil = promo?.ok ? promoHoldUntil() : null
  if (promo?.ok && holdUntil) {
    const held = await reservePromo(promo.id, order.id, holdUntil)
    if (!held) {
      await sql`update orders set status = 'cancelled' where id = ${order.id} and status = 'pending'`
      return { error: d.errors.promoReserved }
    }
  }

  let url: string | null = null
  try {
    const session = await st.checkout.sessions.create({
      mode: 'payment',
      ...(holdUntil ? { expires_at: Math.floor(holdUntil.getTime() / 1000) } : {}),
      locale: locale === 'hr' ? 'hr' : 'en',
      customer_email: c.email,
      client_reference_id: String(order.id),
      metadata: { orderId: String(order.id), shop: 'firecase' },
      payment_intent_data: {
        metadata: { orderId: String(order.id), shop: 'firecase' },
        description: `Firecase narudžba #${order.orderNumber}`,
        statement_descriptor: STRIPE_STATEMENT_DESCRIPTOR,
      },
      line_items: items.map((i) => ({
        quantity: i.qty,
        price_data: { currency, unit_amount: i.unitCents, product_data: { name: stripeLineName(i) } },
      })),
      ...(discount > 0
        ? {
            discounts: [{
              coupon: (
                await st.coupons.create({
                  amount_off: discount,
                  currency,
                  duration: 'once',
                  max_redemptions: 1,
                  name: stripeCouponName(
                    [
                      priced.upsellDiscountCents > 0 ? d.discount : '',
                      priced.promoDiscountCents > 0 ? (promo?.ok ? `${d.promoDiscount} ${promo.code}` : d.promoDiscount) : '',
                    ],
                    d.discount,
                  ),
                })
              ).id,
            }],
          }
        : {}),
      ...(shipping > 0
        ? {
            shipping_options: [{
              shipping_rate_data: {
                type: 'fixed_amount' as const,
                fixed_amount: { amount: shipping, currency },
                display_name: d.shipping,
              },
            }],
          }
        : {}),
      success_url: `${SITE_URL}${href(locale, 'order', publicId)}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${SITE_URL}${href(locale, 'checkout')}`,
    })
    await sql`update orders set stripe_session_id = ${session.id} where id = ${order.id}`
    url = session.url
  } catch (e) {
    console.error('[checkout]', (e as Error).message)
    await releasePromoReservation(order.id)
    await sql`update orders set status = 'cancelled' where id = ${order.id} and status = 'pending'`
    return { error: d.errors.payments }
  }
  if (!url) return { error: d.errors.payments }
  redirect(url)
}

export async function lookupPromo(raw: string, localeRaw: string): Promise<{ ok: true; code: string; percent: number } | { ok: false; error: string }> {
  const locale = isLocale(localeRaw) ? localeRaw : 'hr'
  const limited = await promoRateMessage(locale)
  if (limited) return { ok: false, error: limited }
  const promo = await findPromo(raw)
  if (!promo.ok) return { ok: false, error: promoError(locale, promo.reason) }
  return { ok: true, code: promo.code, percent: promo.percent }
}

// ---------- Korisnički račun ----------
export async function register(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const d = t(locale)
  const email = str(f, 'email').toLowerCase()
  const password = String(f.get('password') || '')
  if (!z.email().safeParse(email).success) return { error: d.errors.required }
  if (password.length < 8) return { error: d.errors.password }
  const exists = await sql`select 1 from users where email = ${email}`
  if (exists.length) return { error: d.errors.emailTaken }
  const [u] = await sql<{ id: number }[]>`insert into users (email, password_hash, name)
    values (${email}, ${await bcrypt.hash(password, 10)}, ${str(f, 'name')}) returning id`
  await setUserSession({ id: u.id, email })
  redirect(href(locale, 'account'))
}

export async function login(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const email = str(f, 'email').toLowerCase()
  const [u] = await sql<{ id: number; passwordHash: string }[]>`select id, password_hash from users where email = ${email}`
  const ok = u && (await bcrypt.compare(String(f.get('password') || ''), u.passwordHash))
  if (!ok) {
    await new Promise((r) => setTimeout(r, 400))
    return { error: t(locale).errors.invalid }
  }
  await setUserSession({ id: u.id, email })
  redirect(href(locale, 'account'))
}

export async function logout(f: FormData) {
  await clearUserSession()
  redirect(href(localeOf(f), 'home'))
}

export async function forgotPassword(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const email = str(f, 'email').toLowerCase()
  const token = crypto.randomBytes(32).toString('base64url')
  const rows = await sql`update users set reset_token = ${sha(token)}, reset_expires = now() + interval '1 hour'
    where email = ${email} returning id`
  if (rows.length) {
    await sendPasswordReset(email, `${SITE_URL}${href(locale, 'reset', undefined, `token=${token}`)}`, locale === 'en')
  }
  return { ok: t(locale).linkSent }
}

export async function resetPassword(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const d = t(locale)
  const password = String(f.get('password') || '')
  if (password.length < 8) return { error: d.errors.password }
  const rows = await sql`update users set password_hash = ${await bcrypt.hash(password, 10)}, reset_token = null, reset_expires = null
    where reset_token = ${sha(String(f.get('token') || ''))} and reset_expires > now() returning id`
  if (!rows.length) return { error: d.errors.token }
  return { ok: d.resetDone }
}

export async function saveProfile(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const user = await getUser()
  if (!user) redirect(href(locale, 'login'))
  await sql`update users set name = ${str(f, 'name')}, phone = ${str(f, 'phone', 40)}, address = ${str(f, 'address')},
    city = ${str(f, 'city', 100)}, postal = ${str(f, 'postal', 20)}, country = ${str(f, 'country', 2).toUpperCase() || 'HR'}
    where id = ${user.id}`
  return { ok: t(locale).saved }
}

export async function deleteAccount(_: State, f: FormData): Promise<State> {
  const locale = localeOf(f)
  const user = await getUser()
  if (user) await sql`delete from users where id = ${user.id}`
  await clearUserSession()
  redirect(href(locale, 'home'))
}

// ---------- Favoriti ----------
export async function favoriteState(productId: number) {
  const user = await getUser()
  if (!user) return { loggedIn: false, fav: false }
  const rows = await sql`select 1 from favorites where user_id = ${user.id} and product_id = ${productId}`
  return { loggedIn: true, fav: rows.length > 0 }
}

export async function toggleFavorite(productId: number) {
  const user = await getUser()
  if (!user) return { loggedIn: false, fav: false }
  const del = await sql`delete from favorites where user_id = ${user.id} and product_id = ${productId} returning 1`
  if (del.length) return { loggedIn: true, fav: false }
  await sql`insert into favorites (user_id, product_id) values (${user.id}, ${productId}) on conflict do nothing`
  return { loggedIn: true, fav: true }
}
