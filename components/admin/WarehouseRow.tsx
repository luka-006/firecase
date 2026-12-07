import { bumpWarehouseAction, setWarehouseAction } from '@/app/admin/zalihe/actions'

/** One case and colour in the Croatian warehouse: − / + and an exact number. Plain forms, no client code. */
export function WarehouseRow({ productId, variant, label, qty, note }: { productId: number; variant: string; label: string; qty: number; note?: string }) {
  const hidden = (
    <>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="variant" value={variant} />
    </>
  )
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
      <span className="min-w-0 flex-1">
        {label}
        {note ? <span className="ml-2 text-xs text-flame">{note}</span> : null}
      </span>
      <form action={bumpWarehouseAction}>
        {hidden}
        <input type="hidden" name="delta" value="-1" />
        <button className="btn-ghost btn-sm w-9 px-0" disabled={qty <= 0} aria-label={`${label}: jedan manje`}>−</button>
      </form>
      <form action={setWarehouseAction} className="flex items-center gap-2">
        {hidden}
        <input name="qty" type="number" min={0} step={1} defaultValue={qty} key={qty} inputMode="numeric" className="input w-20 py-1.5 text-center font-mono tabular-nums" aria-label={`${label}: komada`} />
        <button className="btn-ghost btn-sm">Spremi</button>
      </form>
      <form action={bumpWarehouseAction}>
        {hidden}
        <input type="hidden" name="delta" value="1" />
        <button className="btn-ghost btn-sm w-9 px-0" aria-label={`${label}: jedan više`}>+</button>
      </form>
    </li>
  )
}
