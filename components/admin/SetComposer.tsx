'use client'
import Image from 'next/image'
import { useActionState, useMemo, useState } from 'react'
import { createManualSet, saveSetContents } from '@/app/admin/actions'
import { MANUAL_SET_MAX, MANUAL_SET_MIN, sizeMixOf, type SetPick } from '@/lib/manual-set'
import { priceBuiltSet } from '@/lib/set-builder'
import { money } from '@/lib/money'

export type ComposerCase = {
  id: number
  nameHr: string
  fits: string
  priceCents: number
  costCents: number | null
  image: string
  active: boolean
  variants: { hr: string; image?: string; soldOut: boolean }[]
}

type Props =
  | { mode: 'create'; cases: ComposerCase[] }
  | { mode: 'edit'; cases: ComposerCase[]; setId: number; priceCents: number; initial: SetPick[] }

const toCents = (v: string) => {
  const n = parseFloat(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

function firstColour(c: ComposerCase) {
  if (c.variants.length <= 1) return c.variants[0]?.hr ?? ''
  return (c.variants.find((v) => !v.soldOut) ?? c.variants[0]).hr
}

function photo(c: ComposerCase | undefined, colour: string) {
  if (!c) return ''
  return c.variants.find((v) => v.hr === colour)?.image || c.image
}

function ColourSelect({ c, value, onChange }: { c: ComposerCase; value: string; onChange: (v: string) => void }) {
  if (c.variants.length <= 1) return c.variants[0] ? <span className="text-xs text-mute">{c.variants[0].hr}</span> : null
  const known = c.variants.some((v) => v.hr === value)
  return (
    <select value={known ? value : ''} onChange={(e) => onChange(e.target.value)} className="input min-h-11 w-auto min-w-0 flex-1 py-1 text-base sm:flex-none sm:text-sm" style={{ fontSize: 16 }}>
      {!known && <option value="">Odaberite boju</option>}
      {c.variants.map((v) => (
        <option key={v.hr} value={v.hr}>{v.hr}{v.soldOut ? ' (nema na zalihi)' : ''}</option>
      ))}
    </select>
  )
}

export function SetComposer(props: Props) {
  const { cases, mode } = props
  const [picks, setPicks] = useState<SetPick[]>(mode === 'edit' ? props.initial : [])
  const [query, setQuery] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [rowColour, setRowColour] = useState<Record<number, string>>({})
  const [price, setPriceText] = useState('')
  const [state, formAction, pending] = useActionState(mode === 'create' ? createManualSet : saveSetContents, null)

  const byId = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases])
  const list = cases.filter((c) => (showHidden || c.active) && c.nameHr.toLowerCase().includes(query.trim().toLowerCase()))

  const chosen = picks.map((pick) => ({ pick, c: byId.get(pick.productId) }))
  const known = chosen.filter((row): row is { pick: SetPick; c: ComposerCase } => !!row.c)
  const separate = known.reduce((sum, { c }) => sum + c.priceCents, 0)
  const costKnown = known.length > 0 && known.every(({ c }) => c.costCents != null)
  const cost = known.reduce((sum, { c }) => sum + (c.costCents ?? 0), 0)
  const setCents = mode === 'edit' ? props.priceCents : toCents(price)
  const builder = known.length ? priceBuiltSet(known.map(({ c }) => c.priceCents)) : null
  const sizes = sizeMixOf(known.map(({ c }) => c.fits))
  const countOk = picks.length >= MANUAL_SET_MIN && picks.length <= MANUAL_SET_MAX

  const add = (c: ComposerCase) => {
    if (picks.length >= MANUAL_SET_MAX) return
    setPicks((cur) => [...cur, { productId: c.id, colour: rowColour[c.id] ?? firstColour(c) }])
  }
  const move = (i: number, d: number) => setPicks((cur) => {
    const j = i + d
    if (j < 0 || j >= cur.length) return cur
    const next = [...cur]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="picks" value={JSON.stringify(picks)} />
      {mode === 'edit' && <input type="hidden" name="id" value={props.setId} />}

      {mode === 'create' && (
        <section className="card grid gap-4 p-5 md:grid-cols-2">
          <label className="block md:col-span-2">
            <span className="label">Naziv seta *</span>
            <input name="nameHr" required className="input text-base" style={{ fontSize: 16 }} placeholder="npr. Set Zima" />
          </label>
          <label className="block md:col-span-2">
            <span className="label">Kratki opis</span>
            <textarea name="shortHr" rows={2} className="input text-base" style={{ fontSize: 16 }} />
          </label>
          <label className="block">
            <span className="label">Cijena seta (€) *</span>
            <input name="price" required inputMode="decimal" value={price} onChange={(e) => setPriceText(e.target.value)} className="input text-base" style={{ fontSize: 16 }} placeholder="24,99" />
          </label>
          <label className="block">
            <span className="label">Stara cijena (€)</span>
            <input name="compare" inputMode="decimal" className="input text-base" style={{ fontSize: 16 }} placeholder="Neobavezno" />
            <span className="mt-1 block text-xs text-mute">Samo ako je set već bio skuplji. Na stranici se tada pokazuje najniža cijena u zadnjih 30 dana.</span>
          </label>
          <div className="flex flex-wrap gap-6 text-sm md:col-span-2">
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="freeShipping" defaultChecked className="size-4 accent-[#d08a2e]" /> Besplatna dostava</label>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="active" className="size-4 accent-[#d08a2e]" /> Objavi odmah</label>
          </div>
        </section>
      )}

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-medium">U setu ({picks.length})</h2>
          <span className="text-xs text-mute">Od {MANUAL_SET_MIN} do {MANUAL_SET_MAX} futrola. Ista futrola može više puta, npr. u dvije boje.</span>
        </div>
        {picks.length === 0 && <p className="text-sm text-mute">Dodajte futrole s popisa ispod.</p>}
        <ol className="divide-y divide-line">
          {chosen.map(({ pick, c }, i) => (
            <li key={`${pick.productId}-${i}`} className="flex flex-wrap items-center gap-3 py-2">
              <span className="w-5 text-xs text-mute">{i + 1}.</span>
              <span className="relative size-12 shrink-0 overflow-hidden rounded-sm bg-ink-3">
                {photo(c, pick.colour) && <Image src={photo(c, pick.colour)} alt="" fill sizes="48px" className="object-cover" />}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                {c ? c.nameHr : `#${pick.productId} (ne postoji)`}
                {c && !c.active && <span className="ml-2 text-xs text-flame">skrivena</span>}
                {c && <span className="block text-xs text-mute">{c.fits || 'bez veličine'} · {money(c.priceCents)}</span>}
              </span>
              <span className="flex w-full items-center gap-1 sm:w-auto">
                {c && <ColourSelect c={c} value={pick.colour} onChange={(v) => setPicks((cur) => cur.map((row, k) => (k === i ? { ...row, colour: v } : row)))} />}
                <button type="button" onClick={() => move(i, -1)} className="btn-ghost btn-sm ml-auto min-h-11 px-3" aria-label="Gore">↑</button>
                <button type="button" onClick={() => move(i, 1)} className="btn-ghost btn-sm min-h-11 px-3" aria-label="Dolje">↓</button>
                <button type="button" onClick={() => setPicks((cur) => cur.filter((_, k) => k !== i))} className="btn-ghost btn-sm min-h-11 px-3 text-red-300" aria-label="Makni">✕</button>
              </span>
            </li>
          ))}
        </ol>

        {known.length > 0 && (
          <div className="space-y-1 border-t border-line pt-3 text-sm">
            <p>Zasebno: {money(separate)}</p>
            {setCents != null && setCents > 0 && (
              <p>
                Cijena seta: {money(setCents)}
                {separate > 0 && <> · {setCents <= separate ? `ušteda ${money(separate - setCents)} (${Math.round((separate - setCents) / separate * 100)}%)` : `skuplje od zasebno za ${money(setCents - separate)}`}</>}
              </p>
            )}
            {builder && (
              <p className="text-mute">
                Iste futrole u „Složi svoj set”: {money(builder.totalCents)}{builder.percent ? ` (−${builder.percent}%)` : ''}{builder.freeShipping ? ', besplatna dostava' : ''}
                {setCents != null && setCents > builder.totalCents && <span className="text-flame"> · set je skuplji za {money(setCents - builder.totalCents)}</span>}
              </p>
            )}
            {costKnown && <p className="text-mute">Nabava futrola: {money(cost)} (bez dostave){setCents != null && setCents > 0 ? ` · razlika ${money(setCents - cost)}` : ''}</p>}
            {sizes && <p className="text-mute">Veličine: {sizes}</p>}
          </div>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Traži futrolu" className="input min-w-0 flex-1 text-base" style={{ fontSize: 16 }} />
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} className="size-4 accent-[#d08a2e]" /> Prikaži i skrivene</label>
        </div>
        <ul className="divide-y divide-line">
          {list.map((c) => {
            const colour = rowColour[c.id] ?? firstColour(c)
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-sm bg-ink-3">
                  {photo(c, colour) && <Image src={photo(c, colour)} alt="" fill sizes="48px" className="object-cover" />}
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  {c.nameHr}{!c.active && <span className="ml-2 text-xs text-flame">skrivena</span>}
                  <span className="block text-xs text-mute">{c.fits || 'bez veličine'} · {money(c.priceCents)}</span>
                </span>
                <span className="flex w-full items-center gap-2 sm:w-auto">
                  <ColourSelect c={c} value={colour} onChange={(v) => setRowColour((cur) => ({ ...cur, [c.id]: v }))} />
                  <button type="button" onClick={() => add(c)} disabled={picks.length >= MANUAL_SET_MAX} className="btn btn-sm ml-auto min-h-11">Dodaj</button>
                </span>
              </li>
            )
          })}
          {list.length === 0 && <li className="py-2 text-sm text-mute">Nema futrola za taj upit.</li>}
        </ul>
      </section>

      {state?.error && <p role="alert" className="text-sm text-red-400">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-400">{state.ok}</p>}
      <button className="btn min-h-11 w-full touch-manipulation sm:w-auto" disabled={pending || !countOk}>
        {pending ? '…' : mode === 'create' ? 'Napravi set' : 'Spremi sadržaj seta'}
      </button>
      {mode === 'create'
        ? <p className="text-xs text-mute">Slike se uzimaju od futrola u odabranim bojama. Nakon spremanja otvara se obrazac seta gdje možete dodati svoje slike, opis i engleski tekst.</p>
        : <p className="text-xs text-mute">Mijenja se samo sadržaj, veličine i nabavna cijena. Naziv, cijena, opis i slike ostaju.</p>}
    </form>
  )
}
