// All reads and writes are additionally enforced by the database's admin RLS policy.
let recordsPage = 0, recordsVersion = 0, recordsBusy = false;
const recordsSize = 20;
let recordsFilter = { query: '', state: '' };
function recordsControls(busy, count = 0) {
    $('records-prev').disabled = busy || recordsPage === 0;
    $('records-next').disabled = busy || (recordsPage + 1) * recordsSize >= count;
}
async function cargarListado() {
    const version = ++recordsVersion;
    $('records-body').replaceChildren();
    $('records-status').textContent = 'Cargando fichas…';
    recordsControls(true);
    try {
        let query = _supabase.from('pacientes').select('id_codigo,nombre_completo,estado', { count: 'exact' })
            .order('id_codigo', { ascending: true }).range(recordsPage * recordsSize, (recordsPage + 1) * recordsSize - 1);
        if (recordsFilter.state) query = query.eq('estado', recordsFilter.state);
        // Restrict PostgREST filter syntax and wildcard characters to literal search terms.
        const term = recordsFilter.query.replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/_/g, '\\_').trim();
        if (term) query = query.or(`nombre_completo.ilike.%${term}%,cedula.ilike.%${term}%,id_codigo.ilike.%${term}%`);
        const { data, error, count } = await query;
        if (version !== recordsVersion) return;
        if (error) throw error;
        if (!data.length && recordsPage > 0) { recordsPage--; return cargarListado(); }
        for (const record of data) {
            const row = document.createElement('tr');
            for (const value of [record.id_codigo, record.nombre_completo || 'Sin nombre registrado', record.estado]) {
                const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell);
            }
            const actions = document.createElement('td');
            const view = document.createElement('button'); view.type = 'button'; view.className = 'btn btn-o btn-sm'; view.textContent = 'Ver ficha';
            view.onclick = () => verFicha(record.id_codigo);
            const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn-o btn-sm'; edit.textContent = 'Editar / QR';
            edit.setAttribute('aria-label', 'Editar ficha ' + record.id_codigo);
            edit.onclick = () => editarFicha(record.id_codigo);
            const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-o btn-sm danger'; remove.textContent = 'Eliminar';
            remove.setAttribute('aria-label', 'Eliminar ficha ' + record.id_codigo);
            remove.onclick = () => eliminarFicha(record, remove);
            actions.append(view, edit, remove); row.appendChild(actions); $('records-body').appendChild(row);
        }
        $('records-status').textContent = count ? `${count} fichas encontradas. Mostrando ${recordsPage * recordsSize + 1}–${recordsPage * recordsSize + data.length}.` : 'No hay fichas para esta búsqueda.';
        $('records-page').textContent = `Página ${recordsPage + 1} de ${Math.max(1, Math.ceil(count / recordsSize))}`;
        recordsControls(false, count);
    } catch (error) {
        if (version !== recordsVersion) return;
        $('records-status').textContent = 'No se pudo cargar el listado. Revisa tu conexión y los permisos de tu cuenta. Pulsa Buscar para reintentar.';
        $('records-page').textContent = ''; recordsControls(true);
    }
}
async function eliminarFicha(record, button) {
    if (recordsBusy) return;
    if (prompt(`Eliminará permanentemente la ficha de ${record.nombre_completo || 'Sin nombre'} (${record.id_codigo}). Su QR dejará de funcionar. Para conservar los datos, cancela y cambia su estado a bloqueado. Para eliminar, escribe el código exacto:`) !== record.id_codigo) return;
    recordsBusy = true; button.disabled = true;
    try {
        const { data, error } = await _supabase.from('pacientes').delete().eq('id_codigo', record.id_codigo).select('id_codigo');
        if (error || !data || data.length !== 1) throw error || new Error('Sin permiso o ficha ya eliminada');
        if (detailId === record.id_codigo) cerrarDetalle();
        mostrarMensaje('Ficha eliminada. El código ya no muestra información.', 'success');
        await cargarListado();
    } catch (error) {
        mostrarMensaje('No se pudo eliminar la ficha. Revisa la conexión y los permisos; vuelve a buscar para comprobar su estado.', 'error');
    } finally { recordsBusy = false; button.disabled = false; }
}
$('records-search').addEventListener('submit', event => {
    event.preventDefault(); recordsPage = 0;
    recordsFilter = { query: $('records-query').value.trim(), state: $('records-state').value };
    cargarListado();
});
$('records-prev').onclick = () => { if (recordsPage) { recordsPage--; cargarListado(); } };
$('records-next').onclick = () => { recordsPage++; cargarListado(); };

let detailId = null, detailVersion = 0;
function editarFicha(id) {
    try { sessionStorage.setItem('refua_admin_edit', id); location.assign('/admin-ficha.html'); }
    catch { mostrarMensaje('No se pudo abrir el editor. Permite el almacenamiento de sesión del navegador.', 'error'); }
}
function cerrarDetalle() { ++detailVersion; detailId = null; $('detail-body').replaceChildren(); $('patient-detail').hidden = true; }
async function verFicha(id) {
    const version = ++detailVersion; detailId = null;
    $('patient-detail').hidden = false; $('detail-body').textContent = 'Cargando ficha…'; $('detail-edit').disabled = true;
    $('patient-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
        const { data, error } = await _supabase.from('pacientes').select('*').eq('id_codigo', id).maybeSingle();
        if (version !== detailVersion) return;
        if (error || !data) throw error || Error('Ficha inexistente');
        const dl = document.createElement('dl');
        for (const [field, title] of Object.entries({id_codigo:'Código',estado:'Estado',nombre_completo:'Nombre',cedula:'Cédula',grupo_sanguineo:'Grupo sanguíneo',alergias:'Alergias',patologias:'Patologías',medicacion:'Medicación',contacto_1_nombre:'Contacto 1',contacto_1_telefono:'Teléfono 1',contacto_2_nombre:'Contacto 2',contacto_2_telefono:'Teléfono 2',consentimiento_fecha:'Consentimiento registrado'})) {
            const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = title; dd.textContent = data[field] || 'Sin datos registrados'; dl.append(dt,dd);
        }
        $('detail-body').replaceChildren(dl); detailId = id; $('detail-edit').disabled = false;
    } catch { if (version === detailVersion) $('detail-body').textContent = 'No se pudo cargar esta ficha. Vuelve a seleccionarla para reintentar.'; }
}
$('detail-edit').onclick = () => { if (detailId) editarFicha(detailId); };
$('detail-close').onclick = cerrarDetalle;
window.initAdminPage = cargarListado;
