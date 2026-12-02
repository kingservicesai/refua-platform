    // Configuración oficial de Supabase para REFUA
    const SUPABASE_URL = 'https://lgbiulmpxqkneulkxbfs.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_NFdQ-I1JvvUnxrQG1idZQQ_x2LN582b';
    const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    const $ = id => document.getElementById(id);
let toastT = null;
    async function mostrarApp(email) {
        const { data: sessionData } = await _supabase.auth.getSession();
        const user = sessionData && sessionData.session && sessionData.session.user;
        const { data: membership, error: accessError } = user ? await _supabase.from('refua_admins').select('user_id').eq('user_id', user.id).maybeSingle() : { data: null };
        if (accessError || !membership) {
            await _supabase.auth.signOut();
            $('login-error').textContent = 'Esta cuenta no tiene permisos de administración o no se pudo verificar el acceso. Contacta con REFUA.';
            $('login-error').hidden = false;
            return;
        }
        $('section-login').hidden = true;
        $('section-app').hidden = false;
        $('session-bar').hidden = false;
        if (email) $('user-email').textContent = email;
        if (window.initAdminPage) await window.initAdminPage();
    }

    // Si ya hay sesión iniciada, no pedir login de nuevo al recargar
    document.addEventListener('DOMContentLoaded', () => {
        _supabase.auth.getSession().then(({ data }) => {
            if (data && data.session) mostrarApp(data.session.user.email);
        });
    });

    async function login() {
        const email = $('login-email').value.trim();
        const password = $('login-pass').value;
        const err = $('login-error');
        err.hidden = true;
        if (!email || !password) {
            err.textContent = 'Escribe tu correo y tu contraseña.';
            err.hidden = false;
            return;
        }
        const key = 'refua_admin_attempts_v1';
        let attempts;
        try { attempts = JSON.parse(localStorage.getItem(key)); } catch { attempts = null; }
        if (!attempts || Date.now() - attempts.start >= 300000) attempts = { start: Date.now(), count: 0 };
        if (attempts.count >= 3) {
            err.textContent = 'Límite de 3 intentos alcanzado en este dispositivo. Espera 5 minutos.';
            err.hidden = false;
            return;
        }
        attempts.count++;
        try { localStorage.setItem(key, JSON.stringify(attempts)); } catch {}
        const btn = $('btn-login');
        btn.disabled = true; btn.textContent = 'Entrando…';
        try {
            const response = await fetch('/api/admin-login', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }), cache: 'no-store'
            });
            const result = await response.json();
            if (!response.ok) throw Error(result.error || 'No se pudo iniciar sesión.');
            const { data, error } = await _supabase.auth.setSession({ access_token: result.access_token, refresh_token: result.refresh_token });
            if (error) throw error;
            $('login-pass').value = '';
            await mostrarApp((data && data.user && data.user.email) || email);
        } catch (error) {
            err.textContent = error.message || 'No se pudo iniciar sesión. Intenta de nuevo más tarde.';
            err.hidden = false;
        } finally {
            btn.disabled = false; btn.textContent = 'Iniciar sesión';
        }
    }

    function mostrarMensaje(txt, tipo) {
        const t = $('msg');
        t.textContent = txt;
        t.className = 'toast show ' + (tipo === 'success' ? 'ok' : 'er');
        clearTimeout(toastT);
        toastT = setTimeout(() => { t.className = 'toast'; }, tipo === 'success' ? 4500 : 7000);
    }

    async function logout() {
        await _supabase.auth.signOut();
        location.reload();
    }
