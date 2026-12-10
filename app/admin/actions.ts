'use server'
import crypto from 'node:crypto'
import { redirect } from 'next/navigation'
import { revalidatePath, updateTag } from 'next/cache'
import { sql } from '@/lib/db'
import { clearAdminSession, isAdmin, requireAdmin, setAdminSession } from '@/lib/auth'
import { stripe } from '@/lib/stripe'
import { ensureOrderInvoice, getInvoicesForOrder, retryIssueInvoice, stornoOrderInvoice } from '@/lib/invoice'
import { adjustOrderStock } from '@/lib/stock-db'
import { sendRefunded, sendShipped } from '@/lib/mail'
import { deliverReviewRequest } from '@/lib/review-mail'
import { logShippedEmail } from '@/lib/mail/order-email-log'
import { saveSettings, type Settings } from '@/lib/settings'
import { SCHEMA } from '@/lib/schema.mjs'
import { parseProposalImageList } from '@/lib/proposal-images'
import { deleteOpenProposal, getProposal, replacePendingProposalImages, setProposalBucket } from '@/lib/proposals'
import { chooseSlug, ensureSlugAliases, syncProductSlugs } from '@/lib/product-slug.mjs'
import { deleteOpenSetProposal, getSetProposal, publishInactiveAcceptedSet, publishInactiveAcceptedSets, replacePendingSetProposalImages, setSetProposalBucket } from '@/lib/set-proposals'
import { SET_ADMIN_HREF } from '@/lib/setovi'
import { isProposalListBucket, type ProposalListBucket } from '@/lib/proposal-bucket'
import type { Invoice, Order, ProposalStatus, Variant } from '@/lib/types'
import { keepVariantImages, variantsFromAdminForm } from '@/lib/variants'
import { buildManualSet, parsePicks, type SetCase } from '@/lib/manual-set'
import { not1688Hr, setPartsNot1688 } from '@/lib/only-1688'
import { setNot1688, setNot1688Hr } from '@/lib/only-1688-db'

type State = { error?: string; ok?: string } | null
const str = (f: FormData, k: string, max = 5000) => String(f.get(k) ?? '').trim().slice(0, max)
const cents = (v: string) => {
  const n = parseFloat(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : null
}
async function slugFromCroatianName(nameHr: string, selfId: number | null) {
  await ensureSlugAliases(sql)
  const products = selfId
    ? await sql<{ slug: string }[]>`select slug from products where id <> ${selfId}`
    : await sql<{ slug: string }[]>`select slug from products`
  const aliases = selfId
    ? await sql<{ slug: string }[]>`select slug from product_slug_aliases where product_id <> ${selfId}`
    : await sql<{ slug: string }[]>`select slug from product_slug_aliases`
  const taken = new Set([...products, ...aliases].map((row) => row.slug).filter(Boolean))
  return chooseSlug(nameHr, selfId, taken)
}

async function rememberPreviousSlug(productId: number, previous: string, next: string) {
  if (!previous || previous === next) return
  await sql`delete from product_slug_aliases where slug = ${next} and product_id = ${productId}`
  await sql`
    insert into product_slug_aliases (slug, product_id) values (${previous}, ${productId})
    on conflict (slug) do update set product_id = excluded.product_id
    where product_slug_aliases.product_id = ${productId}`
}

function refresh() {
  updateTag('products')
  revalidatePath('/[locale]', 'layout')
}

export async function adminLogin(_: State, f: FormData): Promise<State> {
  const expected = process.env.ADMIN_PASSWORD
  const given = str(f, 'password')
  const ok = !!expected && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600))
    return { error: expected ? 'Pogrešna lozinka.' : 'ADMIN_PASSWORD nije postavljen u Vercelu.' }
  }
  await setAdminSession()
  redirect('/admin')
}

export async function adminLogout() {
  await clearAdminSession()
  redirect('/admin/login')
}

// ---------- Automatski prijevod HR -> EN (DeepL) ----------
export async function translateToEn(text: string): Promise<{ ok: true; text: string } | { ok: false; error: string; disabled?: boolean }> {
  if (!(await isAdmin())) return { ok: false, error: 'Niste prijavljeni.' }
  const key = process.env.DEEPL_API_KEY
  if (!key) return { ok: false, error: 'Automatski prijevod nije uključen (DEEPL_API_KEY).', disabled: true }
  if (!text.trim()) return { ok: true, text: '' }
  const url = key.endsWith(':fx') ? 'https://api-free.deepl.com/v2/translate' : 'https://api.deepl.com/v2/translate'
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: [text.slice(0, 5000)], source_lang: 'HR', target_lang: 'EN-GB', preserve_formatting: true }),
    })
    if (!res.ok) return { ok: false, error: `DeepL ${res.status}: ${(await res.text()).slice(0, 160)}` }
    const data = (await res.json()) as { translations?: { text: string }[] }
    return { ok: true, text: data.translations?.[0]?.text ?? '' }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// ---------- Baza ----------
export async function runMigrations() {
  await requireAdmin()
  await sql.unsafe(SCHEMA)
  revalidatePath('/admin', 'layout')
}

// ---------- Proizvodi ----------
export async function saveProduct(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const id = Number(f.get('id')) || null
  const nameHr = str(f, 'nameHr')
  const priceRaw = str(f, 'price')
  const price = priceRaw === '' ? 0 : cents(priceRaw)
  const wantActive = f.get('active') === 'on'
  if (!nameHr || price === null || price < 0) return { error: 'Naziv (HR) i cijena su obavezni.' }
  if (price <= 0 && wantActive) return { error: 'Prije objave upišite prodajnu cijenu veću od 0 €.' }
  if (price === 0 && !wantActive) {
    /* neobjavljeni proizvod iz prijedloga */
  } else if (price <= 0) return { error: 'Neispravna cijena.' }
  const compare = str(f, 'compare') ? cents(str(f, 'compare')) : null
  if (compare !== null && compare <= price) return { error: 'Stara cijena mora biti veća od nove (ili ostavi prazno).' }
  let images: string[] = []
  try { images = JSON.parse(str(f, 'images') || '[]') } catch {}
  const variantsRaw = String(f.get('variants') ?? '')
  if (variantsRaw.length > 100_000) return { error: 'Previše veličina.' }
  let variants
  try {
    variants = keepVariantImages(variantsFromAdminForm(variantsRaw), images)
  } catch {
    return { error: 'Neispravne veličine.' }
  }
  const stockRaw = str(f, 'stock')
  const proposalId = Number(f.get('proposalId')) || null
  const slug = await slugFromCroatianName(nameHr, id)
  const [kindRow] = id ? await sql<{ kind: string }[]>`select kind from products where id = ${id}` : []
  const data = {
    slug,
    nameHr, nameEn: str(f, 'nameEn'),
    shortHr: str(f, 'shortHr'), shortEn: str(f, 'shortEn'),
    descHr: str(f, 'descHr'), descEn: str(f, 'descEn'),
    priceCents: price, compareCents: compare,
    images: sql.json(images), variants: sql.json(variants as never),
    stock: stockRaw === '' ? null : Math.max(0, parseInt(stockRaw, 10) || 0),
    active: f.get('active') === 'on', featured: f.get('featured') === 'on', sort: parseInt(str(f, 'sort'), 10) || 0,
    engrave: kindRow?.kind === 'set' ? false : f.get('engrave') === 'on',
    // Sets can switch free delivery on and off, e.g. while a set is on promotion.
    ...(kindRow?.kind === 'set' ? { freeShipping: f.get('freeShipping') === 'on' } : {}),
    sku: str(f, 'sku'), materialHr: str(f, 'materialHr'), materialEn: str(f, 'materialEn'),
    manufacturer: str(f, 'manufacturer'), euResponsible: str(f, 'euResponsible'),
    supplierUrl: str(f, 'supplierUrl'), costCents: str(f, 'cost') ? cents(str(f, 'cost')) : null,
    safetyHr: str(f, 'safetyHr'), safetyEn: str(f, 'safetyEn'),
    ...(proposalId ? { proposalId } : {}),
  }
  if (!data.slug) return { error: 'Neispravan URL (slug).' }
  if (data.active) {
    const problem = kindRow?.kind === 'set' && id ? setNot1688Hr(await setNot1688(id)) : not1688Hr({ supplierUrl: data.supplierUrl, variants })
    if (problem) return { error: problem }
  }
  try {
    if (id) {
      const [old] = await sql<{ priceCents: number; slug: string }[]>`select price_cents, slug from products where id = ${id}`
      if (old) await rememberPreviousSlug(id, old.slug, data.slug)
      await sql`update products set ${sql(data)}, updated_at = now() where id = ${id}`
      if (old && old.priceCents !== price) await sql`insert into price_history (product_id, price_cents) values (${id}, ${price})`
    } else {
      const [row] = await sql<{ id: number }[]>`insert into products ${sql(data)} returning id`
      await sql`insert into price_history (product_id, price_cents) values (${row.id}, ${price})`
      if (proposalId) {
        await sql`update product_proposals set status = 'accepted', product_id = ${row.id}, updated_at = now() where id = ${proposalId}`
      }
      refresh()
      redirect(`/admin/products/${row.id}?saved=1`)
    }
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e
    if ((e as { code?: string }).code === '23505') return { error: 'Proizvod s tim URL-om (slug) već postoji.' }
    return { error: `Baza: ${(e as Error).message}` }
  }
  refresh()
  return { ok: 'Spremljeno.' }
}

export async function deleteProduct(f: FormData) {
  await requireAdmin()
  await sql`delete from products where id = ${Number(f.get('id'))}`
  refresh()
  redirect('/admin/products')
}

// ---------- Prijedlozi proizvoda ----------
type ImageState = { error?: string; ok?: string } | null

export async function saveProposalImages(_prev: ImageState, f: FormData): Promise<ImageState> {
  await requireAdmin()
  const id = Number(f.get('id'))
  const parsed = parseProposalImageList(String(f.get('images') || '[]'), 0, 20)
  if (!parsed.ok) return { error: parsed.error }
  const result = await replacePendingProposalImages(id, parsed.images)
  if (!result.ok) return { error: 'Slike se mogu mijenjati samo dok je prijedlog na čekanju.' }
  revalidateProposal(id)
  return { ok: 'Slike su spremljene.' }
}

export async function saveSetProposalImages(_prev: ImageState, f: FormData): Promise<ImageState> {
  await requireAdmin()
  const id = Number(f.get('id'))
  const parsed = parseProposalImageList(String(f.get('images') || '[]'), 1, 12)
  if (!parsed.ok) return { error: parsed.error }
  const result = await replacePendingSetProposalImages(id, parsed.images)
  if (!result.ok) return { error: 'Slike se mogu mijenjati samo dok je prijedlog na čekanju.' }
  revalidateSetProposal(id)
  return { ok: 'Slike su spremljene.' }
}

function revalidateProposal(id: number) {
  revalidatePath('/admin/prijedlozi')
  revalidatePath(`/admin/prijedlozi/${id}`)
  revalidatePath('/staff/proposals')
  revalidatePath(`/staff/proposals/${id}`)
  revalidatePath('/admin/products')
}

export async function moveProposalStatus(id: number, bucket: ProposalListBucket, reason?: string): Promise<
  | { ok: true; status: ProposalStatus; productId: number | null }
  | { ok: false; error: string }
> {
  await requireAdmin()
  if (!Number.isInteger(id) || id <= 0 || !isProposalListBucket(bucket)) return { ok: false, error: 'Prijedlog ne postoji.' }
  try {
    const result = await setProposalBucket(id, bucket, reason)
    if (result.created) refresh()
    revalidateProposal(id)
    if (result.productId) revalidatePath(`/admin/products/${result.productId}`)
    return { ok: true, status: result.status, productId: result.productId }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export async function deletePendingProposal(id: number): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin()
  const result = await deleteOpenProposal(id)
  if (result.ok) {
    revalidateProposal(id)
    return { ok: true }
  }
  if (result.error === 'not_found' || result.error === 'invalid') return { ok: false, error: 'Prijedlog ne postoji.' }
  if (result.error === 'linked') return { ok: false, error: 'Prijedlog je vezan uz proizvod i ne može se obrisati.' }
  return { ok: false, error: 'Može se obrisati samo prijedlog na čekanju.' }
}

function revalidateSetProposal(id: number) {
  revalidatePath(SET_ADMIN_HREF)
  revalidatePath(`${SET_ADMIN_HREF}/${id}`)
  revalidatePath('/admin/products')
}

export async function moveSetProposalStatus(id: number, bucket: ProposalListBucket, reason?: string): Promise<
  | { ok: true; status: ProposalStatus; productId: number | null }
  | { ok: false; error: string }
> {
  await requireAdmin()
  if (!Number.isInteger(id) || id <= 0 || !isProposalListBucket(bucket)) return { ok: false, error: 'Prijedlog ne postoji.' }
  try {
    const result = await setSetProposalBucket(id, bucket, reason)
    if (result.created || result.published) refresh()
    revalidateSetProposal(id)
    if (result.productId) revalidatePath(`/admin/products/${result.productId}`)
    return { ok: true, status: result.status, productId: result.productId }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export async function deletePendingSetProposal(id: number): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin()
  const result = await deleteOpenSetProposal(id)
  if (result.ok) {
    revalidateSetProposal(id)
    return { ok: true }
  }
  if (result.error === 'not_found' || result.error === 'invalid') return { ok: false, error: 'Prijedlog ne postoji.' }
  if (result.error === 'linked') return { ok: false, error: 'Prijedlog je vezan uz proizvod i ne može se obrisati.' }
  return { ok: false, error: 'Može se obrisati samo prijedlog na čekanju.' }
}

export async function rejectSetProposal(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const id = Number(f.get('id'))
  try {
    await setSetProposalBucket(id, 'rejected', str(f, 'reason', 2000))
  } catch (e) {
    return { error: (e as Error).message }
  }
  revalidateSetProposal(id)
  return { ok: 'Prijedlog je odbijen.' }
}

export async function returnSetProposalToPending(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  await setSetProposalBucket(id, 'pending')
  revalidateSetProposal(id)
}

export async function acceptSetProposal(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  const proposal = await getSetProposal(id)
  if (!proposal) redirect(SET_ADMIN_HREF)
  const result = await setSetProposalBucket(id, 'accepted')
  if (result.created || result.published) refresh()
  revalidateSetProposal(id)
  if (result.productId) {
    revalidatePath(`/admin/products/${result.productId}`)
    redirect(`/admin/products/${result.productId}`)
  }
  redirect(`${SET_ADMIN_HREF}/${id}`)
}

type SlugSyncState = { ok: true; changes: { id: number; nameHr: string; from: string; to: string }[] } | { ok: false; error: string } | null

export async function syncCatalogueSlugs(_prev: SlugSyncState, _form: FormData): Promise<SlugSyncState> {
  await requireAdmin()
  try {
    const changes = await syncProductSlugs(sql)
    if (changes.length) refresh()
    return { ok: true, changes }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export async function publishAcceptedSetsNow() {
  await requireAdmin()
  const rows = await publishInactiveAcceptedSets()
  if (rows.length) refresh()
  revalidatePath('/admin/setovi')
  redirect(`/admin/setovi?published=${rows.length}`)
}

export async function publishAcceptedSetNow(f: FormData) {
  await requireAdmin()
  const productId = Number(f.get('productId'))
  const proposalId = Number(f.get('id'))
  const row = await publishInactiveAcceptedSet(productId)
  if (row) refresh()
  revalidateSetProposal(proposalId)
  redirect(proposalId ? `${SET_ADMIN_HREF}/${proposalId}` : SET_ADMIN_HREF)
}

async function casesForPicks(raw: string) {
  const picks = parsePicks(raw)
  if (!picks) return { ok: false as const, error: 'Neispravan popis futrola.' }
  const ids = [...new Set(picks.map((pick) => pick.productId))]
  const cases = ids.length
    ? await sql<(SetCase & { supplierUrl: string })[]>`select id, slug, name_hr, kind, fits, price_cents, cost_cents, images, eu_responsible, variants, supplier_url from products where id in ${sql(ids)}`
    : []
  const not1688 = setPartsNot1688(cases.filter((c) => c.kind !== 'set'))
  if (not1688.length) return { ok: false as const, error: setNot1688Hr(not1688) as string }
  return buildManualSet(picks, [...cases])
}

/** A set put together by hand in admin. Hidden unless "Objavi odmah" is ticked. */
export async function createManualSet(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const nameHr = str(f, 'nameHr', 200)
  const price = cents(str(f, 'price'))
  if (!nameHr) return { error: 'Upišite naziv seta.' }
  if (price === null || price <= 0) return { error: 'Upišite cijenu seta veću od 0 €.' }
  const compare = str(f, 'compare') ? cents(str(f, 'compare')) : null
  if (compare !== null && compare <= price) return { error: 'Stara cijena mora biti veća od cijene seta (ili ostavite prazno).' }
  const built = await casesForPicks(String(f.get('picks') ?? ''))
  if (!built.ok) return { error: built.error }
  const set = built.set
  const shortHr = str(f, 'shortHr', 1000)
  const slug = await slugFromCroatianName(nameHr, null)
  if (!slug) return { error: 'Neispravan naziv za URL.' }
  let id: number
  try {
    const [row] = await sql<{ id: number }[]>`
      insert into products ${sql({
        slug,
        nameHr, nameEn: '',
        shortHr, shortEn: '',
        descHr: [shortHr, set.descHr, set.sizeMix ? `Veličine: ${set.sizeMix}` : ''].filter(Boolean).join('\n\n'),
        descEn: '',
        priceCents: price, compareCents: compare,
        images: sql.json(set.images), variants: sql.json([]),
        stock: null,
        active: f.get('active') === 'on', featured: false, sort: 0,
        sku: '', materialHr: '', materialEn: '',
        manufacturer: '', euResponsible: set.euResponsible,
        safetyHr: '', safetyEn: '',
        supplierUrl: '', costCents: set.costCents,
        kind: 'set',
        setItems: sql.json(set.items as never),
        freeShipping: f.get('freeShipping') === 'on',
        sizeMix: set.sizeMix,
      })} returning id`
    id = row.id
    await sql`insert into price_history (product_id, price_cents) values (${id}, ${price})`
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return { error: 'Set s tim URL-om već postoji. Promijenite naziv.' }
    return { error: `Baza: ${(e as Error).message}` }
  }
  refresh()
  revalidatePath(SET_ADMIN_HREF)
  redirect(`/admin/products/${id}?saved=1`)
}

/** Changes only which cases (and colours) are in a set, plus its size line and cost. Name, price, text and photos stay. */
export async function saveSetContents(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const id = Number(f.get('id'))
  const [cur] = await sql<{ kind: string }[]>`select kind from products where id = ${id || 0}`
  if (!cur || cur.kind !== 'set') return { error: 'Set ne postoji.' }
  const built = await casesForPicks(String(f.get('picks') ?? ''))
  if (!built.ok) return { error: built.error }
  const set = built.set
  await sql`
    update products
    set set_items = ${sql.json(set.items as never)}, size_mix = ${set.sizeMix}, cost_cents = ${set.costCents}, updated_at = now()
    where id = ${id} and kind = 'set'`
  refresh()
  revalidatePath(`/admin/products/${id}`)
  return { ok: 'Sadržaj seta je spremljen.' }
}

export async function rejectProposal(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const id = Number(f.get('id'))
  const reason = str(f, 'reason', 2000)
  try {
    await setProposalBucket(id, 'rejected', reason)
  } catch (e) {
    return { error: (e as Error).message }
  }
  revalidateProposal(id)
  return { ok: 'Prijedlog je odbijen.' }
}

export async function returnProposalToPending(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  await setProposalBucket(id, 'pending')
  revalidateProposal(id)
}

export async function acceptProposal(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  const p = await getProposal(id)
  if (!p) redirect('/admin/prijedlozi')
  if (p.productId) {
    const result = await setProposalBucket(id, 'accepted')
    if (result.created) refresh()
    revalidateProposal(id)
    if (result.productId) revalidatePath(`/admin/products/${result.productId}`)
    redirect(`/admin/prijedlozi/${id}`)
  }
  redirect(`/admin/products/new?proposal=${id}`)
}

export async function toggleProduct(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  const [p] = await sql<{ active: boolean; priceCents: number; kind: string; supplierUrl: string; variants: Variant[] }[]>`
    select active, price_cents, kind, supplier_url, variants from products where id = ${id}`
  if (p && !p.active && p.priceCents <= 0) return
  if (p && !p.active) {
    const problem = p.kind === 'set' ? setNot1688Hr(await setNot1688(id)) : not1688Hr(p)
    if (problem) redirect(`/admin/products?not1688=${id}`)
  }
  await sql`update products set active = not active where id = ${id}`
  refresh()
  revalidatePath('/admin/products')
}

// ---------- Narudžbe ----------
async function orderOf(f: FormData) {
  await requireAdmin()
  const [o] = await sql<Order[]>`select * from orders where id = ${Number(f.get('id'))}`
  if (!o) throw new Error('Narudžba ne postoji')
  return o
}

export async function confirmShipment(f: FormData) {
  const o = await orderOf(f)
  if (o.status !== 'paid') return
  const [u] = await sql<Order[]>`
    update orders set status = 'shipped', shipped_at = now()
    where id = ${o.id} and status = 'paid' returning *`
  if (!u) return
  const mail = await sendShipped(u)
  await logShippedEmail(u.id, mail.ok ? { ok: true } : { ok: false, error: mail.error })
  revalidatePath(`/admin/orders/${o.id}`)
  revalidatePath('/admin/orders')
}

/** Odmah pošalji zahtjev za recenziju (test). Cron inače šalje jednom, 14 dana nakon slanja. */
export async function sendReviewRequestAction(_: State, f: FormData): Promise<State> {
  const o = await orderOf(f)
  const result = await deliverReviewRequest(o, { force: true })
  revalidatePath(`/admin/orders/${o.id}`)
  if (!result.ok) return { error: result.error }
  return { ok: 'Zahtjev za recenziju je poslan.' }
}

export async function moderateReview(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  const op = str(f, 'op')
  if (!id) return
  if (op === 'delete') await sql`delete from reviews where id = ${id}`
  else if (op === 'approve') await sql`update reviews set status = 'approved', moderated_at = now() where id = ${id}`
  else if (op === 'reject') await sql`update reviews set status = 'rejected', moderated_at = now() where id = ${id}`
  else return
  updateTag('reviews')
  revalidatePath('/[locale]', 'layout')
  revalidatePath('/admin/reviews')
}

/** Eksplicitno ponovno slanje e-maila o slanju. */
export async function resendShippedEmail(f: FormData) {
  const o = await orderOf(f)
  if (o.status !== 'shipped') return
  const mail = await sendShipped(o)
  await logShippedEmail(o.id, mail.ok ? { ok: true } : { ok: false, error: mail.error })
  revalidatePath(`/admin/orders/${o.id}`)
}

export async function setSupplierOrder(f: FormData) {
  const o = await orderOf(f)
  await sql`update orders set supplier_order = ${str(f, 'supplierOrder').slice(0, 80)} where id = ${o.id}`
  revalidatePath(`/admin/orders/${o.id}`)
  revalidatePath('/admin/orders')
}

export async function markDelivered(f: FormData) {
  const o = await orderOf(f)
  await sql`update orders set status = 'delivered' where id = ${o.id} and status = 'shipped'`
  revalidatePath(`/admin/orders/${o.id}`)
}

export async function cancelPending(f: FormData) {
  const o = await orderOf(f)
  const [cancelled] = await sql<{ id: number }[]>`update orders set status = 'cancelled' where id = ${o.id} and status = 'pending' returning id`
  if (cancelled) await adjustOrderStock(o.id, 'give')
  revalidatePath(`/admin/orders/${o.id}`)
}

export async function refundOrder(_: State, f: FormData): Promise<State> {
  const o = await orderOf(f)
  if (!['paid', 'shipped', 'delivered'].includes(o.status)) return { error: 'Narudžba nije u statusu za povrat.' }
  const s = stripe()
  if (!s || !o.stripePaymentIntent) return { error: 'Stripe nije postavljen ili nema plaćanja.' }
  try {
    await s.refunds.create({ payment_intent: o.stripePaymentIntent })
  } catch (e) {
    return { error: `Stripe: ${(e as Error).message}` }
  }
  const [u] = await sql<Order[]>`update orders set status = 'refunded' where id = ${o.id} returning *`
  await adjustOrderStock(u.id, 'give')
  const storno = await stornoOrderInvoice(u)
  const mail = await sendRefunded(u)
  if (!mail.ok) console.error('[mail] povrat novca', o.id, mail.error)
  revalidatePath(`/admin/orders/${o.id}`)
  const stornoNote = storno.ok
    ? ' Solo storno je poslan.'
    : storno.manual
      ? ' Storno u Soloa provjerite ručno.'
      : ''
  return { ok: 'Novac je vraćen.' + stornoNote + (mail.ok ? '' : ' (e-mail kupcu nije poslan – provjeri Resend.)') }
}

export async function issueMissingInvoice(f: FormData) {
  const o = await orderOf(f)
  const existing = await getInvoicesForOrder(o.id)
  if (!existing.length && o.status !== 'pending' && o.status !== 'cancelled') await ensureOrderInvoice(o)
  revalidatePath(`/admin/orders/${o.id}`)
}

export async function retryIssueInvoiceAction(f: FormData) {
  await requireAdmin()
  const id = Number(f.get('id'))
  const inv = await retryIssueInvoice(id, { manual: true })
  revalidatePath('/admin/invoices')
  if (inv) revalidatePath(`/admin/orders/${inv.orderId}`)
}

// ---------- Postavke ----------
export async function saveSettingsAction(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const shipping = cents(str(f, 'shipping'))
  const threshold = cents(str(f, 'threshold'))
  const eu = cents(str(f, 'euShipping'))
  if (shipping === null || threshold === null || eu === null) return { error: 'Neispravni iznosi.' }
  const usShipping = cents(str(f, 'usShipping'))
  const usThreshold = cents(str(f, 'usThreshold'))
  const usdRate = Number(str(f, 'usdRate').replace(',', '.'))
  if (usShipping === null || usThreshold === null) return { error: 'Neispravni iznosi za SAD.' }
  if (!Number.isFinite(usdRate) || usdRate < 0.5 || usdRate > 3) return { error: 'Tečaj USD/EUR mora biti između 0,5 i 3 (npr. 1,10).' }
  const s: Settings = {
    shippingCents: shipping, freeThresholdCents: threshold, shipEu: f.get('shipEu') === 'on', euShippingCents: eu,
    deliveryHr: str(f, 'deliveryHr'), deliveryEn: str(f, 'deliveryEn'),
    announcementHr: str(f, 'announcementHr'), announcementEn: str(f, 'announcementEn'),
    autoAcceptProposals: f.get('autoAcceptProposals') === 'on',
    shipUs: f.get('shipUs') === 'on',
    usCurrency: str(f, 'usCurrency') === 'usd' ? 'usd' : 'eur',
    usdRate: Math.round(usdRate * 10000) / 10000,
    usShippingCents: usShipping,
    usFreeThresholdCents: usThreshold,
    deliveryUs: str(f, 'deliveryUs') || '10–20 days',
  }
  try {
    await saveSettings(s)
  } catch (e) {
    return { error: `Baza: ${(e as Error).message}` }
  }
  updateTag('settings')
  revalidatePath('/[locale]', 'layout')
  return { ok: 'Postavke su spremljene.' }
}


// ---------- Poruke asistenata ----------
export async function sendAgentMessage(_: State, f: FormData): Promise<State> {
  await requireAdmin()
  const to = f.get('to') === 'grok' ? 'grok' : 'claude'
  const subject = str(f, 'subject', 120)
  const body = String(f.get('body') ?? '').trim().slice(0, 4000)
  if (!subject && !body) return { error: 'Upišite naslov ili poruku.' }
  await sql`insert into agent_messages ${sql({ fromAgent: 'luka', toAgent: to, kind: f.get('task') === 'on' ? 'task' : 'message', subject, body, links: sql.json([]) })}`
  revalidatePath('/admin/poruke')
  return { ok: 'Poslano.' }
}
