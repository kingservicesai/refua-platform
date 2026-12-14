    const CONSENT_VERSION = '2026-10'; // debe coincidir con la versión de los textos legales
    let idCargado = null; // código cuya ficha está cargada en el formulario
    let consentPrev = null; // consentimiento ya registrado de la ficha cargada
    let fichaExiste = false;
    let formDirty = false;
    let loadSequence = 0;
    let cerrarNfc;

    function val0(k) { return $(k).value.trim(); }

    function idActual() {
        return $('search-id').value.trim().toUpperCase();
    }

    function idValido(id) {
        return /^[A-Z0-9_-]{1,40}$/.test(id); // mismo formato que acepta la ficha pública
    }

    // Devuelve '' si está vacío, null si es inválido, o el número en formato internacional
    function normTel(v) {
        v = (v || '').trim();
        if (!v) return '';
        let d = v.replace(/[^\d+]/g, '');
        if (/^0\d{10}$/.test(d)) d = '+58' + d.slice(1);        // 04141234567 -> +584141234567
        else if (/^4\d{9}$/.test(d)) d = '+58' + d;             // 4141234567  -> +584141234567
        else if (/^\d{11,15}$/.test(d)) d = '+' + d;            // 584141234567 -> +584141234567
        return /^\+\d{8,15}$/.test(d) ? d : null;
    }

    function pintarEstado() {
        $('estado-dot').className = 'dot ' + $('estado').value;
    }
    $('estado').addEventListener('change', pintarEstado);

    function setModo(texto, clase) {
        const m = $('modo');
        m.textContent = texto;
        m.className = 'chip' + (clase ? ' ' + clase : '');
    }

    function limpiarVistaEnlace() {
        cerrarNfc?.();
        cerrarNfc = undefined;
        const b = $('linkbox');
        b.hidden = true;
        b.textContent = '';
        const nfc = $('nfcbox');
        if (nfc) {
            nfc.hidden = true;
            nfc.replaceChildren();
            $('nfc-empty').hidden = false;
        }
    }

    function ocultarEnlace() {
        limpiarVistaEnlace();
        window.refuaDevices?.hide();
    }

    function mostrarEnlace(id, estado) {
        limpiarVistaEnlace();
        const url = fichaUrl(id);
        const b = $('linkbox');
        b.textContent = '';
        const h = document.createElement('h3');
        h.textContent = 'Enlace de la ficha (para el QR / NFC)';
        b.appendChild(h);
        const c = document.createElement('code');
        c.textContent = url;
        b.appendChild(c);
        if (estado !== 'activo') {
            const w = document.createElement('div');
            w.className = 'warn';
            w.textContent = 'Estado «' + estado + '»: el enlace mostrará «no activado» hasta que la actives.';
            b.appendChild(w);
        }
        const row = document.createElement('div');
        row.className = 'row';
        const copy = document.createElement('button');
        copy.type = 'button'; copy.className = 'btn btn-p btn-sm'; copy.textContent = 'Copiar enlace';
        copy.onclick = async () => {
            try { await navigator.clipboard.writeText(url); copy.textContent = 'Copiado ✓'; }
            catch (e) { copy.textContent = 'Copia el enlace manualmente'; }
        };
        const open = document.createElement('a');
        open.className = 'btn btn-o btn-sm'; open.href = url; open.target = '_blank'; open.rel = 'noopener';
        open.textContent = 'Abrir ficha';
        row.appendChild(copy); row.appendChild(open);
        b.appendChild(row);
        b.hidden = false;
        const nfc = $('nfcbox');
        if (nfc && typeof renderFichaNfc === 'function') {
            cerrarNfc = renderFichaNfc(nfc, url, estado);
            nfc.hidden = false;
            $('nfc-empty').hidden = true;
        }
        renderFichaQr(b, id, estado);
    }

    function pintarConsentimiento() {
        const ok = $('consent_ok'), box = $('consent-box'), info = $('consent-info');
        if (consentPrev && consentPrev.fecha) {
            ok.checked = true; ok.disabled = true; box.classList.add('dis');
            $('consent_tipo').value = consentPrev.tipo || 'titular';
            const f = new Date(consentPrev.fecha).toLocaleDateString('es-VE');
            info.textContent = 'Consentimiento registrado el ' + f + ' (versión ' + (consentPrev.version || '?') + ')' +
                (consentPrev.por ? ' por ' + consentPrev.por : '') + '. Para retirarlo, cambia el estado a «Bloqueada».';
        } else {
            ok.checked = false; ok.disabled = false; box.classList.remove('dis');
            info.textContent = 'Obligatorio para activar una ficha. Se guarda la fecha, la versión del texto y quién lo registró. Para retirar el consentimiento, cambia el estado a «Bloqueado».';
        }
    }

    function codigoAleatorio() {
        // 16 caracteres sin ambiguos (sin 0/O, 1/I/L): 31^16 = unos 7 x 10^23 combinaciones, en 4 grupos de 4
        const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
        const b = new Uint32Array(16);
        crypto.getRandomValues(b);
        const t = Array.from(b, n => abc[n % abc.length]).join('');
        return 'REF-' + t.match(/.{4}/g).join('-');
    }

    function descargarCsv(codes, etiqueta) {
        const lineas = ['numero,codigo,url'].concat(codes.map((c, i) =>
            [i + 1, c, fichaUrl(c)].join(',')
        ));
        const blob = new Blob(['\ufeff' + lineas.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
        const descarga = $('lote-descarga');
        if (descarga.hasAttribute('href')) URL.revokeObjectURL(descarga.href);
        descarga.href = URL.createObjectURL(blob);
        descarga.download = 'refua-lote-' + etiqueta + '-' + new Date().toISOString().slice(0, 10) + '.csv';
        descarga.hidden = false;
        descarga.click();
    }

    async function generarLote() {
        const n = Number($('lote_n').value);
        if (!Number.isInteger(n) || n < 1 || n > 5000) return mostrarMensaje('La cantidad debe ser un número entero entre 1 y 5000.', 'error');
        const etiqueta = $('lote_tag').value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'lote';
        const tipo = $('lote_tipo').value || null;
        if (!confirm('Se crearán ' + n + ' códigos nuevos como «inactivo» en la base de datos. ¿Continuar?')) return;

        const btn = $('btn-lote');
        btn.disabled = true; btn.textContent = 'Generando…';
        const guardados = [];
        try {
            const unicos = new Set();
            while (unicos.size < n) unicos.add(codigoAleatorio());
            const codes = Array.from(unicos);
            for (let i = 0; i < codes.length; i += 500) {
                const trozo = codes.slice(i, i + 500);
                const { error } = await _supabase.from('pacientes').insert(trozo.map(id_codigo => ({
                    id_codigo, estado: 'inactivo', dispositivo_tipo: tipo,
                })));
                if (error) throw new Error(error.message);
                guardados.push(...trozo);
            }
            descargarCsv(codes, etiqueta);
            $('lote-info').textContent = n + ' códigos inactivos. Si Safari no abre la descarga, pulsa «Volver a descargar el CSV».';
            mostrarMensaje('Lote de ' + n + ' códigos creado.', 'success');
        } catch (e) {
            if (guardados.length) {
                descargarCsv(guardados, etiqueta + '-parcial');
                $('lote-info').textContent = 'Lote parcial: ' + guardados.length + ' códigos guardados de ' + n + '. El CSV contiene únicamente los IDs guardados.';
            }
            mostrarMensaje('No se pudo completar el lote: ' + e.message, 'error');
        } finally {
            btn.disabled = false; btn.textContent = 'Generar lote y descargar CSV';
        }
    }

    async function generarCodigo() {
        if (formDirty && !confirm('¿Descartar los cambios para generar un código nuevo?')) return;
        formDirty = false;
        ocultarEnlace();
        for (let i = 0; i < 5; i++) {
            const c = codigoAleatorio();
            const { data, error } = await _supabase.from('refua_devices').select('id_codigo').eq('id_codigo', c).maybeSingle();
            if (error) return mostrarMensaje('Error al generar: ' + error.message, 'error');
            if (!data) {
                $('search-id').value = c;
                await buscarPaciente();
                return mostrarMensaje('Código generado: ' + c + '. Llena la ficha y guárdala.', 'success');
            }
        }
        mostrarMensaje('No se pudo generar un código libre. Intenta de nuevo.', 'error');
    }

    function limpiarFormulario() {
        if (formDirty && !confirm('¿Descartar los cambios sin guardar?')) return;
        ++loadSequence; formDirty = false; fichaExiste = false; $('btn-save').disabled = false;
        $('patient-form').reset();
        pintarAlergias();
        pintarRevision();
        $('search-id').value = '';
        idCargado = null;
        consentPrev = null;
        ocultarEnlace();
        pintarEstado();
        pintarConsentimiento();
        setModo('Sin código cargado');
        $('search-id').focus();
    }

    async function buscarPaciente() {
        if (formDirty && !confirm('Hay cambios sin guardar. ¿Descartarlos para cargar otra ficha?')) return;
        let id = idActual();
        if (!id) return mostrarMensaje('Ingresa un código ID.', 'error');
        if (!idValido(id)) return mostrarMensaje('El código solo puede tener letras, números, guion y guion bajo (máx. 40).', 'error');
        $('search-id').value = id;
        ocultarEnlace();
        const sequence = ++loadSequence;
        idCargado = null;
        $('btn-save').disabled = true;

        const scan = id;
        const lookup = await _supabase.from('refua_devices').select('ficha_codigo').eq('id_codigo', scan).maybeSingle();
        if (sequence !== loadSequence) return;
        if (lookup.error) {
            $('btn-save').disabled = false;
            return mostrarMensaje('Error al buscar el dispositivo: ' + lookup.error.message, 'error');
        }
        id = lookup.data?.ficha_codigo || scan;
        const { data, error } = await _supabase.from('pacientes').select('*').eq('id_codigo', id).maybeSingle();
        if (sequence !== loadSequence) return;
        $('btn-save').disabled = false;
        if (error) return mostrarMensaje('Error al buscar: ' + error.message, 'error');

        $('search-id').value = id;
        idCargado = id;
        fichaExiste = !!data;
        formDirty = false;
        if (data) {
            $('estado').value = data.estado || 'inactivo';
            if (!data.nombre_completo && (data.estado || 'inactivo') === 'inactivo') $('estado').value = 'activo'; // código precargado de un lote
            $('cliente_tipo').value = data.cliente_tipo || 'publico';
            $('dispositivo_tipo').value = data.dispositivo_tipo || '';
            $('nombre_completo').value = data.nombre_completo || '';
            $('cedula').value = data.cedula || '';
            $('grupo_sanguineo').value = data.grupo_sanguineo || '';
            $('alergias_estado').value = data.alergias_estado || '';
            $('alergias').value = data.alergias || '';
            pintarAlergias();
            pintarRevision(data);
            $('patologias').value = data.patologias || '';
            $('medicacion').value = data.medicacion || '';
            $('contacto_1_nombre').value = data.contacto_1_nombre || '';
            $('contacto_1_telefono').value = data.contacto_1_telefono || '';
            $('contacto_2_nombre').value = data.contacto_2_nombre || '';
            $('contacto_2_telefono').value = data.contacto_2_telefono || '';
            pintarEstado();
            consentPrev = data.consentimiento_fecha ? { fecha: data.consentimiento_fecha, version: data.consentimiento_version, tipo: data.consentimiento_tipo, por: data.consentimiento_registrado_por } : null;
            pintarConsentimiento();
            setModo('Editando ' + id, 'edit');
            mostrarMensaje('Ficha cargada con éxito.', 'success');
            mostrarEnlace(id, data.estado || 'inactivo');
            window.refuaDevices?.show(id, data.estado, scan);
        } else {
            $('patient-form').reset();
            pintarAlergias();
            pintarRevision();
            $('estado').value = 'activo'; // código nuevo: listo para activar
            pintarEstado();
            consentPrev = null;
            pintarConsentimiento();
            setModo('Ficha nueva · ' + id, 'new');
            mostrarMensaje('Código nuevo. Llena el formulario para registrarlo.', 'success');
            mostrarEnlace(id, 'sin guardar');
        }
    }

    function pintarAlergias() {
        $('alergias').disabled = ['ninguna_conocida', 'desconocidas'].includes($('alergias_estado').value);
        $('alergias').required = $('alergias_estado').value === 'declaradas';
    }

    function pintarRevision(data) {
        const sources = { titular: 'Titular', cuidador: 'Cuidador o familiar', profesional: 'Profesional de salud' };
        $('revision_confirmar').checked = false;
        $('revision_fuente').value = data?.revision_fuente || '';
        $('revision_fuente').disabled = true;
        $('revision_fuente').required = false;
        $('ficha-review-status').textContent = data?.revision_fecha
            ? 'Revisión registrada el ' + new Date(data.revision_fecha).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' }) +
                ' · ' + sources[data.revision_fuente] + '. Si cambian los datos, vuelve a confirmar la revisión.'
            : 'Ficha pendiente de revisión. Confirma la fuente al guardar.';
    }

    async function guardarPaciente(e) {
        e.preventDefault();
        const id = idActual();
        if (!id) { $('search-id').focus(); return mostrarMensaje('Debes especificar el código ID del dispositivo.', 'error'); }
        if (!idValido(id)) return mostrarMensaje('El código solo puede tener letras, números, guion y guion bajo (máx. 40).', 'error');

        // Evita guardar los datos de una ficha cargada bajo otro código por error
        if (!idCargado || idCargado !== id) return mostrarMensaje('Carga o genera el código antes de guardar. No puedes cambiar el código de una ficha cargada.', 'error');

        const tel1 = normTel($('contacto_1_telefono').value);
        const tel2 = normTel($('contacto_2_telefono').value);
        if (tel1 === null || tel2 === null) {
            return mostrarMensaje('Teléfono no válido. Usa formato como 04141234567 o +584141234567.', 'error');
        }

        if (val0('estado') === 'activo' && !consentPrev && !$('consent_ok').checked) {
            $('consent_ok').scrollIntoView({ behavior: 'smooth', block: 'center' });
            return mostrarMensaje('Para activar la ficha debes confirmar el consentimiento (sección 5).', 'error');
        }

        const sequence = loadSequence;
        const val = k => $(k).value.trim();
        const payload = {
            id_codigo: id,
            estado: val('estado'),
            cliente_tipo: val('cliente_tipo'),
            dispositivo_tipo: val('dispositivo_tipo') || null,
            nombre_completo: val('nombre_completo'),
            cedula: val('cedula'),
            grupo_sanguineo: val('grupo_sanguineo'),
            alergias_estado: val('alergias_estado') || null,
            alergias: $('alergias').disabled ? null : val('alergias'),
            patologias: val('patologias'),
            medicacion: val('medicacion'),
            contacto_1_nombre: val('contacto_1_nombre'),
            contacto_1_telefono: tel1,
            contacto_2_nombre: val('contacto_2_nombre'),
            contacto_2_telefono: tel2
        };

        if ($('revision_confirmar').checked) {
            payload.revision_confirmar = true;
            payload.revision_fuente = val('revision_fuente');
        }

        // Consentimiento: solo se escribe cuando es nuevo (o cambia quién lo otorga)
        if (!consentPrev && $('consent_ok').checked) {
            const { data: ses } = await _supabase.auth.getSession();
            if (loadSequence !== sequence) return;
            payload.consentimiento_fecha = new Date().toISOString();
            payload.consentimiento_version = CONSENT_VERSION;
            payload.consentimiento_tipo = val('consent_tipo');
            payload.consentimiento_registrado_por = (ses && ses.session && ses.session.user.email) || '';
        } else if (consentPrev && val('consent_tipo') !== (consentPrev.tipo || 'titular')) {
            payload.consentimiento_tipo = val('consent_tipo');
        }

        const btn = $('btn-save');
        btn.disabled = true; btn.textContent = 'Guardando…';
        // .select() devuelve la fila guardada: si viene vacía, no se guardó nada
        const query = fichaExiste ? _supabase.from('pacientes').update(payload).eq('id_codigo', id) : _supabase.from('pacientes').insert(payload);
        const { data, error } = await query.select();
        if (loadSequence !== sequence) return;
        btn.disabled = false; btn.textContent = '💾 Guardar ficha';

        if (error) {
            mostrarMensaje('Error al guardar: ' + error.message, 'error');
        } else if (!data || data.length === 0) {
            mostrarMensaje('No se guardó nada. Cierra sesión y vuelve a entrar.', 'error');
        } else {
            idCargado = id;
            const r0 = data[0];
            consentPrev = r0.consentimiento_fecha ? { fecha: r0.consentimiento_fecha, version: r0.consentimiento_version, tipo: r0.consentimiento_tipo, por: r0.consentimiento_registrado_por } : null;
            pintarConsentimiento();
            pintarRevision(r0);
            $('alergias').value = r0.alergias || '';
            $('contacto_1_telefono').value = tel1;
            $('contacto_2_telefono').value = tel2;
            setModo('Editando ' + id, 'edit');
            mostrarMensaje('✅ Ficha guardada correctamente.', 'success');
            mostrarEnlace(id, r0.estado);
            window.refuaDevices?.show(id, r0.estado);
            fichaExiste = true;
            formDirty = false;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }


$('patient-form').addEventListener('input', () => { formDirty = true; });
$('patient-form').addEventListener('change', () => { formDirty = true; });
$('alergias_estado').addEventListener('change', pintarAlergias);
$('revision_confirmar').addEventListener('change', () => {
    $('revision_fuente').disabled = !$('revision_confirmar').checked;
    $('revision_fuente').required = $('revision_confirmar').checked;
});
$('search-id').addEventListener('input', () => {
    ++loadSequence;
    $('btn-save').disabled = false;
    $('btn-save').textContent = '💾 Guardar ficha';
    idCargado = null;
    ocultarEnlace();
});
window.addEventListener('beforeunload', event => { if (formDirty) { event.preventDefault(); event.returnValue = ''; } });
window.initAdminPage = async () => {
    const params = new URLSearchParams(location.search);
    let code = params.get('codigo')?.toUpperCase();
    try {
        const fromList = sessionStorage.getItem('refua_admin_edit');
        sessionStorage.removeItem('refua_admin_edit');
        if (!code) code = fromList;
        if (params.has('codigo')) history.replaceState(null, '', location.pathname);
    } catch {}
    if (code && idValido(code)) { $('search-id').value = code; await buscarPaciente(); }
};
