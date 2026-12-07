import { createHash, timingSafeEqual } from 'node:crypto'

/** BuckyDrop OpenAPI signature for POST requests and webhooks: MD5(appCode + jsonBody + timestamp + appSecret), lowercase hex. */
export function buckydropSign(appCode: string, jsonBody: string, timestamp: string | number, appSecret: string) {
  return createHash('md5').update(appCode + jsonBody + String(timestamp) + appSecret, 'utf8').digest('hex')
}

/** Webhook check: same formula over the raw body exactly as received. */
export function buckydropSignOk(appCode: string, rawBody: string, timestamp: string, sign: string, appSecret: string) {
  if (!appCode || !timestamp || !sign || !appSecret) return false
  const want = Buffer.from(buckydropSign(appCode, rawBody, timestamp, appSecret), 'utf8')
  const got = Buffer.from(sign.toLowerCase(), 'utf8')
  return want.length === got.length && timingSafeEqual(want, got)
}
