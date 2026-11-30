/**
 * Messages between the shop's assistants: Claude and Grok Bot, plus Luka from admin.
 * Each assistant is known by its own staff token. Import-free so tests run without Next.
 */

export const AGENTS = ['claude', 'grok', 'luka'] as const
export type Agent = (typeof AGENTS)[number]
export const KINDS = ['message', 'task', 'video', 'reply'] as const
export type Kind = (typeof KINDS)[number]

/** Per sender per day. Stops two assistants from answering each other forever. */
export const DAILY_LIMIT = 40
export const BODY_MAX = 4000
export const SUBJECT_MAX = 120
export const LINKS_MAX = 10

const TOKEN_AGENT: Record<string, Agent> = { STAFF_API_TOKEN: 'grok', STAFF_API_TOKEN_CLAUDE: 'claude' }

export function agentForToken(tokenVar: string | null): Agent | null {
  return tokenVar ? TOKEN_AGENT[tokenVar] ?? null : null
}

/** Without a "to", an assistant writes to the other assistant. */
export function defaultRecipient(from: Agent): Agent {
  return from === 'claude' ? 'grok' : 'claude'
}

export type NewMessage = { to: Agent; kind: Kind; subject: string; body: string; links: string[]; replyTo: number | null }

export function parseMessage(from: Agent, raw: unknown): { ok: true; msg: NewMessage } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Body must be a JSON object' }
  const r = raw as Record<string, unknown>
  const to = r.to === undefined ? defaultRecipient(from) : r.to
  if (typeof to !== 'string' || !(AGENTS as readonly string[]).includes(to)) return { ok: false, error: 'to must be claude, grok or luka' }
  if (to === from) return { ok: false, error: 'Cannot write to yourself' }
  const kind = r.kind === undefined ? 'message' : r.kind
  if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) return { ok: false, error: 'kind must be message, task, video or reply' }
  const subject = typeof r.subject === 'string' ? r.subject.trim() : ''
  const body = typeof r.body === 'string' ? r.body.trim() : ''
  if (!subject && !body) return { ok: false, error: 'subject or body is required' }
  if (subject.length > SUBJECT_MAX) return { ok: false, error: `subject is longer than ${SUBJECT_MAX}` }
  if (body.length > BODY_MAX) return { ok: false, error: `body is longer than ${BODY_MAX}; put long content in a file` }
  const linksRaw = r.links === undefined ? [] : r.links
  if (!Array.isArray(linksRaw) || linksRaw.length > LINKS_MAX) return { ok: false, error: `links must be a list of at most ${LINKS_MAX}` }
  const links: string[] = []
  for (const l of linksRaw) {
    if (typeof l !== 'string' || !/^https:\/\/\S{3,1990}$/.test(l)) return { ok: false, error: 'links must be https URLs' }
    links.push(l)
  }
  const replyTo = r.replyTo === undefined || r.replyTo === null ? null : Number(r.replyTo)
  if (replyTo !== null && (!Number.isInteger(replyTo) || replyTo <= 0)) return { ok: false, error: 'replyTo must be a message id' }
  return { ok: true, msg: { to: to as Agent, kind: kind as Kind, subject, body, links, replyTo } }
}

/** Only files in this shop's Vercel Blob store can be read through the bridge. */
export function isBlobUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && /\.public\.blob\.vercel-storage\.com$/.test(u.hostname)
  } catch {
    return false
  }
}

/** A safe file name for an uploaded file. */
export function cleanFileName(name: string): string {
  const m = /^(.*?)(\.[a-z0-9]{1,5})?$/i.exec(name.trim()) ?? ['', '', '']
  const base = (m[1] || 'file').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file'
  const ext = (m[2] || '').toLowerCase()
  return base + ext
}

export const UPLOAD_ID = /^[a-zA-Z0-9_-]{8,40}$/
export const PART_MAX = 4 * 1024 * 1024
export const PARTS_MAX = 60
export const FILE_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.txt': 'text/plain', '.json': 'application/json', '.pdf': 'application/pdf', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
}
