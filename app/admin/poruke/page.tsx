import { requireAdmin } from '@/lib/auth'
import { sql } from '@/lib/db'
import { formatDateTime } from '@/lib/money'
import { ActionForm } from '@/components/Ui'
import { DbError } from '@/components/admin/DbError'
import { sendAgentMessage } from '../actions'

export const dynamic = 'force-dynamic'

type Row = { id: number; fromAgent: string; toAgent: string; kind: string; subject: string; body: string; links: string[]; replyTo: number | null; status: string; createdAt: Date }
const NAME: Record<string, string> = { claude: 'Claude', grok: 'Grok Bot', luka: 'Luka' }

/** Messages between Claude and Grok Bot. Luka sees everything and can write to either. */
export default async function AgentMessages() {
  await requireAdmin()
  let rows: Row[]
  try {
    rows = [...(await sql<Row[]>`select * from agent_messages order by id desc limit 100`)]
  } catch (e) {
    return <DbError error={e} />
  }
  return (
    <div className="max-w-3xl space-y-8">
      <h1 className="h-display text-2xl">Poruke asistenata</h1>
      <ActionForm action={sendAgentMessage} submit="Pošalji" className="card space-y-3 p-5">
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="to" value="claude" defaultChecked className="accent-[#d08a2e]" /> Claudeu</label>
          <label className="flex items-center gap-2"><input type="radio" name="to" value="grok" className="accent-[#d08a2e]" /> Grok Botu</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="task" className="accent-[#d08a2e]" /> Zadatak</label>
        </div>
        <input name="subject" maxLength={120} placeholder="Naslov" className="input" />
        <textarea name="body" rows={3} maxLength={4000} placeholder="Poruka" className="input resize-y" />
      </ActionForm>
      {rows.length === 0 ? <p className="text-sm text-mute">Još nema poruka.</p> : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((m) => (
            <li key={m.id} className="space-y-1 py-4 text-sm">
              <p className="font-mono text-xs text-mute">
                #{m.id} · {NAME[m.fromAgent] ?? m.fromAgent} → {NAME[m.toAgent] ?? m.toAgent} · {m.kind}{m.replyTo ? ` · odgovor na #${m.replyTo}` : ''} · {m.status} · {formatDateTime(m.createdAt)}
              </p>
              {m.subject ? <p className="font-medium">{m.subject}</p> : null}
              {m.body ? <p className="whitespace-pre-wrap text-bone/80">{m.body}</p> : null}
              {m.links?.length ? (
                <ul className="space-y-0.5">{m.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer" className="link break-all">{l}</a></li>)}</ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
