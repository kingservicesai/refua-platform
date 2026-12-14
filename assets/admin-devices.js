window.refuaDevices = (() => {
    const kinds = { pulsera: 'Pulsera', sticker: 'Sticker', tarjeta: 'Tarjeta' };
    const root = $('ficha-devices');
    const status = $('ficha-device-status');
    const list = $('ficha-device-list');
    const add = $('ficha-device-add');
    const start = $('ficha-practice-start');
    const open = $('ficha-practice-open');
    const stop = $('ficha-practice-stop');
    const storageKey = 'refua_ficha_practice';
    let current;
    let selected;
    let devices = [];
    let pending = false;
    let openedPractice;

    function ownPractice() {
        try {
            const practice = JSON.parse(localStorage.getItem(storageKey));
            if (practice?.code === selected && Date.parse(practice.expires) > Date.now()) return practice;
        } catch {}
        return openedPractice?.code === selected && Date.parse(openedPractice.expires) > Date.now()
            ? openedPractice : null;
    }

    function controls() {
        const item = devices.find(device => device.id_codigo === selected);
        const practice = ownPractice();
        start.disabled = pending || !item || item.bloqueado || current?.state !== 'activo';
        add.disabled = pending;
        stop.hidden = !practice;
        open.hidden = !practice;
        if (practice) open.href = fichaUrl(practice.code) + '#prueba=' + encodeURIComponent(practice.practice);
        else open.removeAttribute('href');
    }

    function button(text, action) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-o btn-sm';
        btn.textContent = text;
        btn.disabled = pending;
        btn.onclick = action;
        return btn;
    }

    function render() {
        list.replaceChildren();
        for (const device of devices) {
            const row = document.createElement('div');
            row.className = 'device-row';
            const label = document.createElement('span');
            const main = device.id_codigo === current.code ? ' · Principal' : '';
            label.textContent = device.id_codigo + ' · ' + (kinds[device.dispositivo_tipo] || 'Sin clasificar') +
                main + (device.bloqueado ? ' · Bloqueado' : '');
            const choose = button('Ver enlace y NFC', () => select(device));
            choose.setAttribute('aria-pressed', String(selected === device.id_codigo));
            const block = button(device.bloqueado ? 'Desbloquear' : 'Bloquear código', () => changeState(device));
            row.append(label, choose, block);
            list.appendChild(row);
        }
        controls();
    }

    function select(device) {
        selected = device.id_codigo;
        mostrarEnlace(selected, device.bloqueado ? 'bloqueado' : current.state);
        render();
    }

    async function show(code, state, preferred = code) {
        const record = { code, state: state || 'inactivo' };
        current = record;
        selected = preferred;
        devices = [];
        pending = true;
        root.hidden = false;
        status.textContent = 'Cargando dispositivos…';
        render();
        try {
            const { data, error } = await _supabase.from('refua_devices')
                .select('id_codigo,dispositivo_tipo,bloqueado').eq('ficha_codigo', code).order('id_codigo');
            if (current !== record) return;
            if (error) throw error;
            devices = data;
            pending = false;
            const choice = devices.find(d => d.id_codigo === preferred) || devices.find(d => d.id_codigo === code);
            if (choice) select(choice);
            status.textContent = devices.length ? '' : 'No hay dispositivos vinculados.';
        } catch {
            if (current === record) {
                pending = false;
                controls();
                status.textContent = 'No se pudieron cargar los dispositivos. Vuelve a cargar la ficha.';
            }
        }
    }

    async function changeState(device) {
        const record = current;
        if (pending || !record) return;
        const block = !device.bloqueado;
        if (!confirm((block ? '¿Bloquear ' : '¿Desbloquear ') + device.id_codigo + '?')) return;
        pending = true;
        render();
        try {
            const { data, error } = await _supabase.from('refua_devices')
                .update({ bloqueado: block }).eq('id_codigo', device.id_codigo).select('id_codigo').single();
            if (current !== record) return;
            if (error || !data) throw error || new Error();
            device.bloqueado = block;
            pending = false;
            if (selected === device.id_codigo) select(device);
            status.textContent = block ? 'Código bloqueado.' : 'Código desbloqueado.';
        } catch {
            if (current === record) status.textContent = 'No se pudo cambiar el estado del código.';
        } finally {
            if (current === record) {
                pending = false;
                render();
            }
        }
    }

    add.onclick = async () => {
        const record = current;
        if (!record || pending) return;
        pending = true;
        render();
        const device = { id_codigo: codigoAleatorio(), ficha_codigo: record.code, dispositivo_tipo: $('ficha-device-type').value };
        try {
            const { data, error } = await _supabase.from('refua_devices').insert(device)
                .select('id_codigo,dispositivo_tipo,bloqueado').single();
            if (current !== record) return;
            if (error || !data) throw error || new Error();
            devices.push(data);
            pending = false;
            select(data);
            status.textContent = 'Dispositivo vinculado a la ficha.';
        } catch {
            if (current === record) status.textContent = 'No se pudo vincular el dispositivo. Intenta de nuevo.';
        } finally {
            if (current === record) {
                pending = false;
                render();
            }
        }
    };

    start.onclick = async () => {
        const record = current;
        const code = selected;
        if (!record || pending || start.disabled) return;
        pending = true;
        render();
        try {
            const { data, error } = await _supabase.rpc('start_ficha_practice', { p_code: code });
            if (current !== record || code !== selected) return;
            if (error || !data?.[0]) throw error || new Error();
            const practice = { code, practice: data[0].practice_id, expires: data[0].expires_at };
            openedPractice = practice;
            let stored = false;
            try {
                localStorage.setItem(storageKey, JSON.stringify(practice));
                stored = true;
            } catch {}
            status.textContent = stored
                ? 'Prueba disponible durante 20 minutos para este código en este navegador. Puedes escanear el dispositivo o abrir la prueba.'
                : 'Prueba disponible durante 20 minutos. Usa el enlace para abrirla.';
        } catch {
            if (current === record) status.textContent = 'No se pudo preparar el simulacro. Verifica que el código esté activo.';
        } finally {
            if (current === record && pending) {
                pending = false;
                render();
            }
        }
    };

    stop.onclick = () => {
        openedPractice = undefined;
        try { localStorage.removeItem(storageKey); } catch {}
        status.textContent = 'Modo de prueba desactivado en este navegador.';
        render();
    };

    return {
        show,
        hide() {
            current = undefined;
            selected = undefined;
            devices = [];
            root.hidden = true;
            list.replaceChildren();
        },
    };
})();
