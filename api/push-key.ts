// GET /api/push-key — the public VAPID key the app needs to subscribe to push notifications.
export function GET(): Response {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? ''
  return new Response(JSON.stringify({ publicKey, configured: Boolean(publicKey && process.env.VAPID_PRIVATE_KEY) }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
