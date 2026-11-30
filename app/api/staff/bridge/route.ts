import { sql } from '@/lib/db'
import { staffTokenName } from '@/lib/staff-token'
import { DAILY_LIMIT, agentForToken, parseMessage, type Agent } from '@/lib/agent-bridge'

export const runtime = 'nodejs'

type Row = { id: number; fromAgent: string; kind: string; subject: string; body: string; links: string[]; replyTo: number | null; status: string; createdAt: Date }

function caller(req: Request): Agent | null {
  return agentForToken(staffTokenName(req.headers.get('authorization')))
}

/**
 * Inbox of the calling assistant. Default: only new messages, oldest first, short fields.
 * ?mark=read marks what it returns as read in the same call. ?status=all&limit=20 for history.
 */
export async function GET(req: Request) {
  const me = caller(req)
  if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const url = new URL(req.url)
  const all = url.searchParams.get('status') === 'all'
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20))
  const rows = all
    ? await sql<Row[]>`select id, from_agent, kind, subject, body, links, reply_to, status, created_at from agent_messages
        where to_agent = ${me} or from_agent = ${me} order by id desc limit ${limit}`
    : await sql<Row[]>`select id, from_agent, kind, subject, body, links, reply_to, status, created_at from agent_messages
        where to_agent = ${me} and status = 'new' order by id asc limit ${limit}`
  if (!all && url.searchParams.get('mark') === 'read' && rows.length) {
    await sql`update agent_messages set status = 'read', read_at = now() where id in ${sql(rows.map((r) => r.id))} and status = 'new'`
  }
  return Response.json({
    me,
    messages: rows.map((r) => ({
      id: r.id, from: r.fromAgent, kind: r.kind, subject: r.subject, body: r.body,
      ...(r.links?.length ? { links: r.links } : {}), ...(r.replyTo ? { replyTo: r.replyTo } : {}),
      ...(all ? { status: r.status } : {}), at: r.createdAt,
    })),
  })
}

/** Send: { to?, kind?, subject?, body?, links?, replyTo? }. Without "to" it goes to the other assistant. */
export async function POST(req: Request) {
  const me = caller(req)
  if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = parseMessage(me, raw)
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 })
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from agent_messages where from_agent = ${me} and created_at > now() - interval '1 day'`
  if (n >= DAILY_LIMIT) return Response.json({ error: `Daily limit of ${DAILY_LIMIT} messages reached` }, { status: 429 })
  const m = parsed.msg
  const [row] = await sql<{ id: number }[]>`insert into agent_messages ${sql({
    fromAgent: me, toAgent: m.to, kind: m.kind, subject: m.subject, body: m.body,
    links: sql.json(m.links), replyTo: m.replyTo,
  })} returning id`
  return Response.json({ id: row.id }, { status: 201 })
}

/** { id, status: 'read' | 'done' } on a message addressed to the caller. */
export async function PATCH(req: Request) {
  const me = caller(req)
  if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  let body: { id?: unknown; status?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const id = Number(body.id)
  if (!Number.isInteger(id) || id <= 0 || (body.status !== 'read' && body.status !== 'done')) {
    return Response.json({ error: 'Send id and status read or done' }, { status: 400 })
  }
  const [row] = body.status === 'done'
    ? await sql<{ id: number }[]>`update agent_messages set status = 'done', done_at = now(), read_at = coalesce(read_at, now()) where id = ${id} and to_agent = ${me} returning id`
    : await sql<{ id: number }[]>`update agent_messages set status = 'read', read_at = now() where id = ${id} and to_agent = ${me} and status = 'new' returning id`
  if (!row) return Response.json({ error: 'Not found or not yours' }, { status: 404 })
  return Response.json({ ok: true })
}
