(() => {
    const pageSize = 25;
    const states = { activo: 'Activa', inactivo: 'Inactiva', bloqueado: 'Bloqueada' };
    const dateTime = new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', dateStyle: 'short', timeStyle: 'short' });
    const dateParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    let page = 0;
    let request = 0;
    let pendingIncident;
    let historyRequest = 0;

    function resetDate() {
        const value = Object.fromEntries(dateParts.formatToParts(new Date()).map(({ type, value }) => [type, value]));
        const date = value.year + '-' + value.month + '-' + value.day + 'T' + value.hour + ':' + value.minute;
        $('incident-time').max = date;
        $('incident-time').value = date;
    }

    function renderReview(data) {
        $('review-active').textContent = data.active;
        $('review-consent-count').textContent = data.consent_missing;
        $('review-due-count').textContent = data.review_due;
        $('review-type-count').textContent = data.type_missing;
        $('review-summary').hidden = false;
        $('review-table').hidden = data.fichas.length === 0;
        $('review-pages').hidden = data.total <= pageSize;
        $('review-prev').disabled = page === 0;
        $('review-next').disabled = (page + 1) * pageSize >= data.total;
        $('review-status').textContent = data.total ? data.total + ' fichas con este filtro.' : 'No hay fichas con este filtro.';
        const rows = $('review-rows');
        rows.replaceChildren();
        for (const ficha of data.fichas) {
            const row = rows.insertRow();
            const issues = [];
            if (ficha.consent_missing) issues.push('Consentimiento sin fecha');
            if (ficha.review_due) issues.push('Revisión pendiente');
            if (ficha.type_missing) issues.push('Dispositivo sin clasificar');
            row.insertCell().textContent = ficha.code;
            row.insertCell().textContent = states[ficha.state] || '—';
            row.insertCell().textContent = issues.join(' · ') || '—';
            row.insertCell().textContent = ficha.checked_at ? dateTime.format(new Date(ficha.checked_at)) : '—';
            const edit = document.createElement('a');
            edit.className = 'btn btn-o btn-sm';
            edit.textContent = 'Abrir ficha';
            edit.href = '/admin-ficha.html?codigo=' + encodeURIComponent(ficha.code);
            edit.referrerPolicy = 'no-referrer';
            row.insertCell().appendChild(edit);
        }
    }

    async function loadReview() {
        const id = ++request;
        $('review-prev').disabled = $('review-next').disabled = true;
        $('review-table').hidden = true;
        $('review-status').textContent = 'Cargando revisión…';
        try {
            const { data, error } = await _supabase.rpc('get_ficha_review', { p_filter: $('review-filter').value, p_page: page });
            if (id !== request) return;
            if (error || !data) throw error || new Error();
            if (page && !data.fichas.length) {
                page = Math.max(0, Math.ceil(data.total / pageSize) - 1);
                return loadReview();
            }
            renderReview(data);
        } catch {
            if (id === request) {
                $('review-status').textContent = 'No se pudieron cargar los pendientes de revisión.';
                $('review-summary').hidden = $('review-pages').hidden = true;
            }
        }
    }

    $('review-filter').onchange = () => { page = 0; loadReview(); };
    $('review-prev').onclick = () => { page--; loadReview(); };
    $('review-next').onclick = () => { page++; loadReview(); };

    async function loadIncidents() {
        const id = ++historyRequest;
        const status = $('incident-list-status');
        try {
            const { data, error } = await _supabase.from('refua_incidents')
                .select('id,device_code,occurred_at,contact_confirmed')
                .order('occurred_at', { ascending: false }).limit(20);
            if (id !== historyRequest) return;
            if (error) throw error;
            const rows = $('incident-rows');
            rows.replaceChildren();
            for (const incident of data) {
                const row = rows.insertRow();
                row.insertCell().textContent = incident.device_code;
                row.insertCell().textContent = dateTime.format(new Date(incident.occurred_at));
                row.insertCell().textContent = incident.contact_confirmed ? 'Confirmado' : 'Sin confirmar';
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-o btn-sm';
                button.textContent = incident.contact_confirmed ? 'Marcar sin confirmar' : 'Confirmar contacto';
                button.onclick = async () => {
                    button.disabled = true;
                    try {
                        const { error } = await _supabase.from('refua_incidents')
                            .update({ contact_confirmed: !incident.contact_confirmed }).eq('id', incident.id)
                            .select('id').single();
                        if (error) throw error;
                        await loadIncidents();
                        document.dispatchEvent(new Event('refua:incident-recorded'));
                    } catch {
                        status.textContent = 'No se pudo actualizar la confirmación.';
                        button.disabled = false;
                    }
                };
                row.insertCell().appendChild(button);
            }
            $('incident-table').hidden = data.length === 0;
            status.textContent = data.length ? '' : 'Todavía no hay incidentes registrados.';
        } catch {
            if (id === historyRequest) status.textContent = 'No se pudieron cargar los incidentes.';
        }
    }

    $('incident-form').onsubmit = async event => {
        event.preventDefault();
        const button = $('incident-save');
        if (button.disabled) return;
        const code = $('incident-id').value.trim().toUpperCase();
        const when = new Date($('incident-time').value + ':00-04:00');
        const status = $('incident-status');
        if (!Number.isFinite(when.valueOf()) || when > new Date()) {
            status.textContent = 'Indica una fecha y hora válidas de Venezuela.';
            return;
        }
        const fields = {
            device_code: code, occurred_at: when.toISOString(),
            contact_confirmed: $('incident-contact').value === 'true',
        };
        const key = JSON.stringify(fields);
        if (pendingIncident?.key !== key) pendingIncident = { key, id: crypto.randomUUID() };
        button.disabled = true;
        status.textContent = 'Guardando incidente…';
        try {
            const { error } = await _supabase.from('refua_incidents').upsert({ id: pendingIncident.id, ...fields }, {
                onConflict: 'id', ignoreDuplicates: true,
            });
            if (error) throw error;
            pendingIncident = undefined;
            $('incident-form').reset();
            resetDate();
            status.textContent = 'Incidente registrado.';
            loadIncidents();
            document.dispatchEvent(new Event('refua:incident-recorded'));
        } catch (error) {
            status.textContent = error.code === '23503'
                ? 'El ID ingresado no corresponde a un dispositivo registrado.'
                : 'No se pudo guardar el incidente. Puedes volver a intentarlo.';
        } finally {
            button.disabled = false;
        }
    };
    $('incident-time').onfocus = () => {
        const previous = $('incident-time').value;
        resetDate();
        if (previous) $('incident-time').value = previous;
    };
    window.loadRefuaActivity = () => { resetDate(); return Promise.all([loadReview(), loadIncidents()]); };
})();
