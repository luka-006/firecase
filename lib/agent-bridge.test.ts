import assert from 'node:assert/strict'
import test from 'node:test'
import { agentForToken, cleanFileName, defaultRecipient, isBlobUrl, parseMessage } from './agent-bridge.ts'

test('each staff token is one assistant', () => {
  assert.equal(agentForToken('STAFF_API_TOKEN'), 'grok')
  assert.equal(agentForToken('STAFF_API_TOKEN_CLAUDE'), 'claude')
  assert.equal(agentForToken(null), null)
  assert.equal(defaultRecipient('claude'), 'grok')
  assert.equal(defaultRecipient('grok'), 'claude')
})

test('messages are checked before they are stored', () => {
  const ok = parseMessage('claude', { subject: 'Video', body: 'Objavi na TikTok', links: ['https://x.public.blob.vercel-storage.com/bridge/a.mp4'] })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.deepEqual(ok.msg, { to: 'grok', kind: 'message', subject: 'Video', body: 'Objavi na TikTok', links: ['https://x.public.blob.vercel-storage.com/bridge/a.mp4'], replyTo: null })
  assert.equal(parseMessage('grok', { to: 'luka', kind: 'reply', body: 'Gotovo', replyTo: 4 }).ok, true)
  assert.equal(parseMessage('claude', { to: 'claude', body: 'x' }).ok, false)
  assert.equal(parseMessage('claude', { to: 'boss', body: 'x' }).ok, false)
  assert.equal(parseMessage('claude', { kind: 'spam', body: 'x' }).ok, false)
  assert.equal(parseMessage('claude', {}).ok, false)
  assert.equal(parseMessage('claude', { body: 'x'.repeat(4001) }).ok, false)
  assert.equal(parseMessage('claude', { body: 'x', links: ['http://insecure'] }).ok, false)
  assert.equal(parseMessage('claude', { body: 'x', links: Array(11).fill('https://a.b/c') }).ok, false)
  assert.equal(parseMessage('claude', { body: 'x', replyTo: -1 }).ok, false)
  assert.equal(parseMessage('claude', null).ok, false)
})

test('files: only our blob store, clean names', () => {
  assert.equal(isBlobUrl('https://fzkdxcbx7juw2kkp.public.blob.vercel-storage.com/bridge/a.mp4'), true)
  assert.equal(isBlobUrl('https://evil.example/a.mp4'), false)
  assert.equal(isBlobUrl('http://x.public.blob.vercel-storage.com/a'), false)
  assert.equal(isBlobUrl('https://public.blob.vercel-storage.com.evil.example/a'), false)
  assert.equal(cleanFileName('Firecase Friend Lighter EN.MP4'), 'firecase-friend-lighter-en.mp4')
  assert.equal(cleanFileName('../../etc/passwd'), 'etc-passwd')
  assert.equal(cleanFileName(''), 'file')
})
