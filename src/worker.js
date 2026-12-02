const AUTH_URL = 'https://lgbiulmpxqkneulkxbfs.supabase.co/auth/v1/token?grant_type=password';
const PUBLISHABLE_KEY = 'sb_publishable_NFdQ-I1JvvUnxrQG1idZQQ_x2LN582b';
const noStore = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: noStore });

export class AdminAttempts {
  constructor(state) { this.state = state; }
  async fetch() {
    return this.state.blockConcurrencyWhile(async () => {
      const now = Date.now();
      const previous = await this.state.storage.get('window');
      const window = previous && now - previous.start < 300000 ? previous : { start: now, count: 0 };
      if (window.count >= 3) return json({ allowed: false, retry_after: Math.ceil((300000 - (now - window.start)) / 1000) }, 429);
      window.count++;
      await this.state.storage.put('window', window);
      return json({ allowed: true, remaining: 3 - window.count }, 200);
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/admin-login') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return json({ error: 'No se pudo verificar el origen del intento.' }, 503);
    let input;
    try { input = await request.json(); } catch { return json({ error: 'Solicitud inválida.' }, 400); }
    if (typeof input.email !== 'string' || typeof input.password !== 'string' || input.email.length > 254 || input.password.length > 128 || !input.email.includes('@') || !input.password) return json({ error: 'Solicitud inválida.' }, 400);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
    const name = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
    const gate = await env.ADMIN_ATTEMPTS.get(env.ADMIN_ATTEMPTS.idFromName(name)).fetch('https://attempts.internal');
    const limit = await gate.json();
    if (!limit.allowed) return json({ error: 'Límite de 3 intentos alcanzado. Espera 5 minutos antes de volver a intentar.', retry_after: limit.retry_after }, 429);
    try {
      const auth = await fetch(AUTH_URL, {
        method: 'POST',
        headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: input.email.trim(), password: input.password }),
      });
      if (!auth.ok) return json({ error: 'No se pudo iniciar sesión. Revisa las credenciales.' }, 401);
      const data = await auth.json();
      return json({ access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in }, 200);
    } catch { return json({ error: 'Servicio temporalmente no disponible.' }, 503); }
  },
};
