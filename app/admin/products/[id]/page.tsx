import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/auth'
import { getProposal, proposalToProductDefaults } from '@/lib/proposals'
import { sql } from '@/lib/db'
import { money } from '@/lib/money'
import { getProductsByIdsAll } from '@/lib/products'
import { quoteSet, SET_ADMIN_HREF, SET_ENTITY_ONE } from '@/lib/setovi'
import { ProductForm } from '@/components/admin/ProductForm'
import { SetComposer } from '@/components/admin/SetComposer'
import { composerCases } from '@/lib/composer-cases'
import { pickedVariantIndex, setRefColourMissing } from '@/lib/manual-set'
import { deleteProduct } from '../../actions'
import type { Product } from '@/lib/types'
import { DbError } from '@/components/admin/DbError'
import { WarehouseRow } from '@/components/admin/WarehouseRow'
import { warehouseRows } from '@/lib/warehouse-db'
import { wkey } from '@/lib/warehouse'

export const dynamic = 'force-dynamic'

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; proposal?: string }> }) {
  await requireAdmin()
  const { id } = await params
  const { saved, proposal: proposalParam } = await searchParams
  let p: Product | null = null
  let proposalId: number | null = null
  if (id !== 'new') {
    try {
      ;[p] = await sql<Product[]>`select * from products where id = ${Number(id) || 0}`
    } catch (e) {
      return <DbError error={e} />
    }
    if (!p) notFound()
  }
  let included: Awaited<ReturnType<typeof getProductsByIdsAll>> = []
  if (p?.kind === 'set' && p.setItems?.length) {
    included = await getProductsByIdsAll(p.setItems.map((item) => item.productId))
  }
  const cases = p?.kind === 'set' ? await composerCases() : null
  const stockRows = p && p.kind !== 'set' ? await warehouseRows([p.id]).catch(() => []) : []
  const stockOf = new Map(stockRows.map((r) => [wkey(r.productId, r.variant), r.qty]))
  const setQuote = p?.kind === 'set'
    ? quoteSet(p.priceCents, (p.setItems ?? []).map((ref) => {
      const item = included.find((row) => row.id === ref.productId)
      return item ? { priceCents: item.priceCents, costCents: item.costCents ?? null } : { priceCents: 0, costCents: null, missing: true }
    }))
    : null
  let initial: ReturnType<typeof proposalToProductDefaults> | undefined
  if (id === 'new' && proposalParam) {
    const prop = await getProposal(Number(proposalParam))
    if (prop) {
      proposalId = prop.id
      initial = proposalToProductDefaults(prop)
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/admin/products" className="text-sm text-mute hover:text-bone">← Proizvodi</Link>
          <h1 className="h-display text-2xl">{p ? p.nameHr : 'Novi proizvod'}</h1>
        </div>
        {p && <Link href={`/proizvod/${p.slug}`} target="_blank" className="text-sm text-mute hover:text-bone">Pogledaj na stranici ↗</Link>}
      </div>
      {saved && <p className="text-sm text-emerald-400">Proizvod je kreiran.</p>}
      {proposalId && <p className="text-sm text-flame-2">Podaci su prefilled iz prijedloga #{proposalId}. Upišite prodajnu cijenu prije objave.</p>}
      {p?.kind === 'set' && (
        <section className="card space-y-3 p-5 text-sm">
          <p>Ovo je {SET_ENTITY_ONE}. {p.freeShipping ? 'Dostava je besplatna.' : 'Dostava ide po cjeniku.'} {p.active ? 'Vidljiv je na stranici.' : 'Još nije objavljen.'}</p>
          {p.sizeMix ? <p>Veličine (J5/J6): {p.sizeMix}</p> : null}
          {setQuote?.separateCents != null && <p>Zasebno {money(setQuote.separateCents)} · ušteda {money(setQuote.savingsCents ?? 0)}</p>}
          <ul className="divide-y divide-line">
            {(p.setItems ?? []).map((ref, index) => {
              const item = included.find((row) => row.id === ref.productId)
              return (
                <li key={`${ref.productId}-${index}`} className="flex justify-between gap-3 py-2">
                  <span>
                    {item ? item.nameHr : ref.slug}
                    {item && pickedVariantIndex(item.variants, ref) >= 0 && <span className="text-mute"> · {item.variants[pickedVariantIndex(item.variants, ref)].hr}</span>}
                    {item && setRefColourMissing(item.variants, ref) && <span className="ml-2 text-xs text-flame">{ref.colour ? `boja „${ref.colour}” više ne postoji` : 'boja nije odabrana'}</span>}
                  </span>
                  <span className="font-mono">{item ? money(item.priceCents) : '—'}</span>
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-mute">Stara cijena je prethodna cijena seta. Kad je upisana, na stranici se pokazuje najniža cijena u zadnjih 30 dana. „Zasebno” se računa iz trenutnih cijena uključenih futrola.</p>
          {p.setProposalId ? <p><Link href={`${SET_ADMIN_HREF}/${p.setProposalId}`} className="link">Prijedlog #{p.setProposalId}</Link></p> : null}
        </section>
      )}
      {p?.kind === 'set' && cases && (
        <details className="card p-5">
          <summary className="cursor-pointer font-medium">Uredi sadržaj seta</summary>
          <div className="mt-4">
            <SetComposer
              mode="edit"
              cases={cases}
              setId={p.id}
              priceCents={p.priceCents}
              initial={(p.setItems ?? []).map((ref) => ({ productId: ref.productId, colour: ref.colour ?? '' }))}
            />
          </div>
        </details>
      )}
      {p && p.kind !== 'set' && (
        <section className="card p-5">
          <h2 className="font-medium">Zaliha u Hrvatskoj</h2>
          <p className="mt-1 text-xs text-mute">Komadi u skladištu u Hrvatskoj, po boji. To nije „Zaliha” u obrascu ispod, koja samo označava rasprodano. <Link href="/admin/zalihe" className="link">Sve zalihe</Link></p>
          <ul className="mt-2 divide-y divide-line">
            {(p.variants.length ? p.variants.map((v) => v.hr) : ['']).map((v) => (
              <WarehouseRow key={v || '-'} productId={p.id} variant={v} label={v || 'Bez boje'} qty={stockOf.get(wkey(p.id, v)) ?? 0} />
            ))}
          </ul>
        </section>
      )}
      <ProductForm p={p} proposalId={proposalId} initial={initial} />
      {p && (
        <form action={deleteProduct} className="border-t border-line pt-6">
          <input type="hidden" name="id" value={p.id} />
          <button className="text-sm text-red-400 hover:text-red-300">Obriši proizvod trajno</button>
          <span className="ml-3 text-xs text-mute">(ili ga samo sakrij isključivanjem „Vidljiv na stranici”)</span>
        </form>
      )}
    </div>
  )
}
