// Minimal Web Push sender (RFC 8291 aes128gcm + RFC 8292 VAPID) using only node:crypto — no npm package needed.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

export interface PushSub {
  endpoint: string
  p256dh: string // base64url, 65-byte uncompressed P-256 point
  auth: string // base64url, 16 bytes
}

const b64u = (b: Buffer) => b.toString('base64url')
const fromB64u = (s: string) => Buffer.from(s, 'base64url')

export function vapidJwt(audience: string, publicKey: string, privateKey: string, subject: string): string {
  const pub = fromB64u(publicKey)
  const key = createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  })
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64u(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })))
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' })
  return `${header}.${claims}.${b64u(signature)}`
}

/** Encrypt a payload for one subscription (aes128gcm content coding). */
export function encryptPayload(sub: PushSub, payload: Buffer, salt = randomBytes(16)): Buffer {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const uaPublic = fromB64u(sub.p256dh)
  const authSecret = fromB64u(sub.auth)
  const shared = ecdh.computeSecret(uaPublic)

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))

  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])

  const rs = Buffer.alloc(4)
  rs.writeUInt32BE(4096)
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body])
}

/** Send one notification. Returns the push service's HTTP status (201 = sent, 404/410 = subscription gone). */
export async function sendPush(
  sub: PushSub,
  message: { title: string; body: string; url?: string; tag?: string },
  vapid: { publicKey: string; privateKey: string; subject: string },
): Promise<number> {
  const audience = new URL(sub.endpoint).origin
  const jwt = vapidJwt(audience, vapid.publicKey, vapid.privateKey, vapid.subject)
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body: new Uint8Array(encryptPayload(sub, Buffer.from(JSON.stringify(message)))),
  })
  return res.status
}
