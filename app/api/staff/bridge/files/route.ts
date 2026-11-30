import { del, list, put } from '@vercel/blob'
import { staffTokenName } from '@/lib/staff-token'
import { FILE_TYPES, PARTS_MAX, PART_MAX, UPLOAD_ID, agentForToken, cleanFileName, isBlobUrl } from '@/lib/agent-bridge'

export const runtime = 'nodejs'
export const maxDuration = 300

function authorized(req: Request) {
  return !!agentForToken(staffTokenName(req.headers.get('authorization')))
}

/**
 * Files for the bridge, in pieces of at most 4 MB (the request limit):
 *   POST ?id=<upload id>&part=<1..60>   raw bytes of one piece
 *   POST ?id=<upload id>&complete=1&parts=<n>&name=<file.mp4>   joins the pieces, answers { url, size }
 * The URL is public and unguessable; Grok Bot can download it directly.
 */
export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const q = new URL(req.url).searchParams
  const id = q.get('id') ?? ''
  if (!UPLOAD_ID.test(id)) return Response.json({ error: 'id: 8 to 40 letters, digits, - or _' }, { status: 400 })

  if (q.get('complete') !== '1') {
    const part = Number(q.get('part'))
    if (!Number.isInteger(part) || part < 1 || part > PARTS_MAX) return Response.json({ error: `part must be 1 to ${PARTS_MAX}` }, { status: 400 })
    const bytes = new Uint8Array(await req.arrayBuffer())
    if (!bytes.length || bytes.length > PART_MAX) return Response.json({ error: 'A piece must be 1 byte to 4 MB' }, { status: 413 })
    await put(`bridge-tmp/${id}/${String(part).padStart(3, '0')}`, Buffer.from(bytes), {
      access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/octet-stream',
    })
    return Response.json({ ok: true, part, size: bytes.length })
  }

  const parts = Number(q.get('parts'))
  const name = cleanFileName(q.get('name') ?? '')
  const ext = /\.[a-z0-9]+$/.exec(name)?.[0] ?? ''
  const type = FILE_TYPES[ext]
  if (!type) return Response.json({ error: `File type not allowed: ${Object.keys(FILE_TYPES).join(' ')}` }, { status: 400 })
  if (!Number.isInteger(parts) || parts < 1 || parts > PARTS_MAX) return Response.json({ error: 'parts is wrong' }, { status: 400 })
  const { blobs } = await list({ prefix: `bridge-tmp/${id}/`, limit: 100 })
  const sorted = blobs.sort((a, b) => a.pathname.localeCompare(b.pathname))
  if (sorted.length !== parts) return Response.json({ error: `Expected ${parts} pieces, found ${sorted.length}` }, { status: 400 })
  const chunks: Buffer[] = []
  for (const b of sorted) {
    const res = await fetch(b.url, { cache: 'no-store' })
    if (!res.ok) return Response.json({ error: `Piece ${b.pathname} could not be read` }, { status: 502 })
    chunks.push(Buffer.from(await res.arrayBuffer()))
  }
  const file = Buffer.concat(chunks)
  const blob = await put(`bridge/${name}`, file, { access: 'public', addRandomSuffix: true, contentType: type })
  await del(sorted.map((b) => b.url))
  return Response.json({ url: blob.url, size: file.length })
}

/**
 * Read a bridge file in 4 MB pieces: GET ?url=<blob url>&offset=<byte>.
 * Answers the bytes; headers X-Total-Size and X-Next-Offset (empty at the end).
 */
export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const q = new URL(req.url).searchParams
  const url = q.get('url') ?? ''
  const offset = Math.max(0, Number(q.get('offset')) || 0)
  if (!isBlobUrl(url)) return Response.json({ error: 'Only Vercel Blob files of this shop' }, { status: 400 })
  const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + PART_MAX - 1}` }, cache: 'no-store' })
  if (!res.ok && res.status !== 206) return Response.json({ error: `File ${res.status}` }, { status: 502 })
  const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] ?? res.headers.get('content-length') ?? 0)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const next = offset + bytes.length < total ? String(offset + bytes.length) : ''
  return new Response(bytes, {
    headers: { 'Content-Type': 'application/octet-stream', 'X-Total-Size': String(total), 'X-Next-Offset': next, 'Cache-Control': 'no-store' },
  })
}
