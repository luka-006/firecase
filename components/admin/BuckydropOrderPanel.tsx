'use client'

import { useActionState, useMemo, useState } from 'react'
import { cancelBuckydrop, prepareBuckydrop, refreshBuckydrop, sendBuckydrop, type PrepareState } from '@/app/admin/buckydrop/order-actions'
import { BD_STATUS_LABEL, canCancel } from '@/lib/buckydrop-order'
import type { BdPreview } from '@/lib/buckydrop-orders'

type Sent = {
  status: string
  shopOrderNo: string
  partnerNo: string
  note: string
  channel: string
  estimateFen: number | null
  sentAt: string | null
  packageCode: string
  tracking: string
}

type R = { ok?: string; error?: string } | null

const yuan = (n: number | null | undefined) => (typeof n === 'number' ? `¥${n.toFixed(2)}` : '—')

function Msg({ s }: { s: R | PrepareState }) {
  if (!s) return null
  return (
    <>
      {s.error ? <p role="alert" className="text-sm text-red-400">{s.error}</p> : null}
      {'ok' in s && s.ok ? <p role="status" className="text-sm text-emerald-400">{s.ok}</p> : null}
    </>
  )
}

function Preview({ p }: { p: BdPreview }) {
  const [skus, setSkus] = useState<string[]>(p.lines.map((l) => l.skuCode))
  const [channel, setChannel] = useState(p.channel)
  const [state, action, pending] = useActionState<R, FormData>(sendBuckydrop, null)
  const goods = useMemo(() => p.lines.reduce((a, l, i) => a + (l.skus.find((s) => s.skuCode === skus[i])?.priceCny ?? 0) * l.qty, 0), [p.lines, skus])
  const ship = p.channels.find((c) => c.serviceCode === channel)?.totalPrice ?? 0
  const total = goods + ship
  const blocked = p.problems.length > 0 || skus.some((s) => !s) || !channel
  if (state?.ok) return <Msg s={state} />
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="id" value={p.orderId} />
      {p.sandbox ? <p className="border border-amber-700 p-2 text-sm text-amber-300">Testni BuckyDrop (sandbox): ništa se ne kupuje.</p> : null}

      <ul className="divide-y divide-line border-y border-line">
        {p.lines.map((l, i) => (
          <li key={i} className="space-y-2 py-3 text-sm">
            <p><span className="font-mono text-flame">{l.qty} ×</span> {l.name}{l.variant ? <span className="text-mute"> · {l.variant}</span> : null}</p>
            {l.option ? <p className="text-mute">Opcija u shopu: {l.option}</p> : null}
            {l.error ? <p className="text-red-400">{l.error}</p> : (
              <label className="block">
                <span className="label">Varijanta u BuckyDropu</span>
                <select
                  name={`sku-${i}`}
                  value={skus[i]}
                  onChange={(e) => setSkus((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                  className="input"
                >
                  <option value="">Odaberi…</option>
                  {l.skus.map((s) => (
                    <option key={s.skuCode} value={s.skuCode}>
                      {s.label || s.skuCode} · {yuan(s.priceCny)}{s.stock !== null ? ` · zaliha ${s.stock}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!l.error && !l.skuCode ? <p className="text-amber-300">Varijanta nije prepoznata, odaberi je ručno.</p> : null}
          </li>
        ))}
      </ul>

      <fieldset className="space-y-2">
        <legend className="label">Dostavna linija</legend>
        {p.channels.length ? p.channels.map((c) => (
          <label key={c.serviceCode} className="flex items-start gap-3 text-sm">
            <input type="radio" name="channel" value={c.serviceCode} checked={channel === c.serviceCode} onChange={() => setChannel(c.serviceCode)} className="mt-1 accent-[#d08a2e]" />
            <span>
              {c.serviceName} · <span className="font-mono">{yuan(c.totalPrice)}</span>
              {c.minDays !== null && c.maxDays !== null ? <span className="text-mute"> · {c.minDays} do {c.maxDays} dana</span> : null}
              {c.tariff ? <span className="text-emerald-400"> · carina uključena</span> : null}
            </span>
          </label>
        )) : <p className="text-sm text-red-400">BuckyDrop nije vratio nijednu dostavnu liniju.</p>}
      </fieldset>

      <div className="space-y-1 border border-line p-3 text-sm">
        <p>Roba: <span className="font-mono">{yuan(goods)}</span> · Dostava: <span className="font-mono">{yuan(ship)}</span></p>
        <p className="font-medium">Procjena ukupno: <span className="font-mono">{yuan(total)}</span></p>
        <p className="text-mute">Stanje računa u BuckyDropu: <span className="font-mono">{yuan(p.balanceCny)}</span></p>
        <p className="text-xs text-mute">Dostava je procjena uz 45 g po futroli. Točan iznos BuckyDrop javi kad složi paket.</p>
      </div>

      <div className="space-y-1 text-sm">
        <p className="label mb-0">Šalje se na</p>
        {p.address.map((a) => <p key={a.label}><span className="text-mute">{a.label}:</span> {a.value || '—'}</p>)}
        <p className="text-mute">Broj za BuckyDrop: <span className="font-mono">{p.partnerOrderNo}</span></p>
      </div>

      {p.warnings.map((w) => <p key={w} className="text-sm text-amber-300">{w}</p>)}
      {p.problems.map((w) => <p key={w} className="text-sm text-red-400">{w}</p>)}

      <p className="text-xs text-mute">
        API nema plaćanje. Ako BuckyDrop ne naplati automatski s računa, plati narudžbu u BuckyDropu (Orders).
        Otkazati se može samo dok je BuckyDrop ne preda na kupnju, obično nekoliko minuta.
      </p>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="confirm" className="mt-1 accent-[#d08a2e]" required />
        <span>Razumijem: BuckyDrop kupuje robu i naplaćuje robu i dostavu, procjena {yuan(total)}.</span>
      </label>
      <Msg s={state} />
      <button className="btn btn-sm" disabled={pending || blocked}>{pending ? '…' : 'Pošalji u BuckyDrop'}</button>
    </form>
  )
}

function Prepare({ orderId, label }: { orderId: number; label: string }) {
  const [state, action, pending] = useActionState<PrepareState, FormData>(prepareBuckydrop, null)
  return (
    <div className="space-y-4">
      <form action={action}>
        <input type="hidden" name="id" value={orderId} />
        <button className="btn-ghost btn-sm" disabled={pending}>{pending ? 'Pitam BuckyDrop…' : label}</button>
      </form>
      {state?.error ? <Msg s={state} /> : null}
      {state?.preview ? <Preview key={JSON.stringify(state.preview.lines.map((l) => l.skuCode))} p={state.preview} /> : null}
    </div>
  )
}

function SmallAction({ orderId, action, label, danger }: { orderId: number; action: (s: R, f: FormData) => Promise<R>; label: string; danger?: boolean }) {
  const [state, run, pending] = useActionState<R, FormData>(action, null)
  return (
    <form action={run} className="space-y-1">
      <input type="hidden" name="id" value={orderId} />
      <button className={danger ? 'btn-ghost btn-sm border-red-900 text-red-300' : 'btn-ghost btn-sm'} disabled={pending}>{pending ? '…' : label}</button>
      <Msg s={state} />
    </form>
  )
}

export function BuckydropOrderPanel({ orderId, sent }: { orderId: number; sent: Sent }) {
  const active = Boolean(sent.partnerNo) && sent.status !== ''
  const resend = sent.status === 'cancelled' || sent.status === 'failed'
  return (
    <div className="space-y-4 border border-line p-4">
      <p className="label mb-0">Preko BuckyDrop API-ja</p>
      {active ? (
        <div className="space-y-1 text-sm">
          <p>Status: <span className="font-medium">{BD_STATUS_LABEL[sent.status] ?? sent.status}</span></p>
          {sent.shopOrderNo ? <p className="font-mono">BuckyDrop {sent.shopOrderNo}</p> : null}
          <p className="text-mute">Naš broj: <span className="font-mono">{sent.partnerNo}</span>{sent.sentAt ? ` · poslano ${new Date(sent.sentAt).toLocaleString('hr-HR')}` : ''}</p>
          {sent.channel ? <p className="text-mute">Dostava: {sent.channel}{sent.estimateFen !== null ? ` · procjena ${yuan(sent.estimateFen / 100)}` : ''}</p> : null}
          {sent.packageCode ? <p className="text-mute">Paket: <span className="font-mono">{sent.packageCode}</span></p> : null}
          {sent.tracking ? <p>Broj za praćenje: <span className="font-mono">{sent.tracking}</span></p> : null}
          {sent.note ? <p className="text-amber-300">{sent.note}</p> : null}
          <div className="flex flex-wrap gap-3 pt-2">
            <SmallAction orderId={orderId} action={refreshBuckydrop} label="Osvježi status" />
            {canCancel(sent.status, sent.shopOrderNo) ? <SmallAction orderId={orderId} action={cancelBuckydrop} label="Otkaži u BuckyDropu" danger /> : null}
          </div>
        </div>
      ) : null}
      {!active || resend ? <Prepare orderId={orderId} label={resend ? 'Pripremi ponovno za BuckyDrop' : 'Pripremi za BuckyDrop'} /> : null}
    </div>
  )
}
