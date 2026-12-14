(() => {
  const types = { pulsera: 'Pulsera', sticker: 'Sticker', tarjeta: 'Tarjeta' };
  const states = { activo: 'Activo', inactivo: 'Inactivo', bloqueado: 'Bloqueado' };
  const numbers = new Intl.NumberFormat('es-VE');
  const dateShort = new Intl.DateTimeFormat('es-VE', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const dateTime = new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas', dateStyle: 'short', timeStyle: 'short',
  });
  const pageSize = 25;
  let page = 0;
  let sequence = 0;
  let filters;

  function renderChart(days) {
    const peak = Math.max(...days.map(day => day.openings));
    $('metrics-chart-empty').hidden = peak > 0;
    $('metrics-chart-scroll').hidden = peak === 0;
    const chart = $('metrics-chart');
    chart.replaceChildren();
    chart.style.setProperty('--days', days.length);

    if (!peak) return;
    const tick = Math.ceil(days.length / 6);
    days.forEach(({ day, openings }, index) => {
      const label = dateShort.format(new Date(day + 'T00:00:00Z'));
      const item = document.createElement('li');
      const description = label + ': ' + numbers.format(openings) + (openings === 1 ? ' apertura' : ' aperturas');
      item.title = description;
      const accessible = document.createElement('span');
      accessible.className = 'sr-only';
      accessible.textContent = description;
      const bar = document.createElement('span');
      bar.className = 'metrics-bar';
      bar.style.height = 100 * openings / peak + '%';
      bar.setAttribute('aria-hidden', 'true');
      const axis = document.createElement('span');
      axis.className = 'metrics-axis';
      axis.setAttribute('aria-hidden', 'true');
      if (index % tick === 0 || index === days.length - 1) axis.textContent = label;
      item.append(accessible, bar, axis);
      chart.append(item);
    });
  }

  function renderDevices(devices, count) {
    const table = $('metrics-devices');
    table.replaceChildren();
    for (const device of devices) {
      const row = table.insertRow();
      const values = [
        device.code, types[device.type] || 'Sin clasificar', states[device.state] || '—',
        numbers.format(device.openings), numbers.format(device.contact_taps),
        device.last_opening ? dateTime.format(new Date(device.last_opening)) : '—',
      ];
      for (const value of values) row.insertCell().textContent = value;
    }

    const first = page * pageSize + 1;
    const last = first + devices.length - 1;
    $('metrics-device-count').textContent = count
      ? 'IDs ' + numbers.format(first) + ' a ' + numbers.format(last) + ' de ' + numbers.format(count)
      : 'No hay IDs con estos filtros.';
    $('metrics-table-wrap').hidden = !count;
    $('metrics-pagination').hidden = count <= pageSize;
    $('metrics-prev').disabled = page === 0;
    $('metrics-next').disabled = last >= count;
  }

  async function load() {
    const request = ++sequence;
    $('metrics-status').textContent = 'Cargando estadísticas…';
    $('metrics-prev').disabled = $('metrics-next').disabled = true;
    $('metrics-results').hidden = true;
    try {
      const { data, error } = await _supabase.rpc('get_ficha_metrics', { ...filters, p_page: page });
      if (request !== sequence) return;
      if (error || !data) throw error || new Error();
      if (page && !data.devices.length) {
        page = Math.max(0, Math.ceil(data.device_count / pageSize) - 1);
        return load();
      }
      $('active-holders').textContent = numbers.format(data.active_holders);
      $('active-ids').textContent = numbers.format(data.active_ids);
      $('openings').textContent = numbers.format(data.openings);
      $('opened-ids').textContent = numbers.format(data.opened_ids);
      $('contact-taps').textContent = numbers.format(data.contact_taps);
      $('practice-openings').textContent = numbers.format(data.practice_openings);
      $('practice-contact-taps').textContent = numbers.format(data.practice_contact_taps);
      $('metrics-incidents').textContent = numbers.format(data.incidents);
      $('metrics-confirmed-contacts').textContent = numbers.format(data.confirmed_contacts);
      const note = $('metrics-document-note');
      note.hidden = !data.active_without_document;
      note.textContent = 'IDs activos sin documento registrado: ' + numbers.format(data.active_without_document) +
        '. Se incluyen en los IDs activos. El número de titulares se calcula a partir de los documentos registrados.';
      renderChart(data.days);
      renderDevices(data.devices, data.device_count);
      $('metrics-results').hidden = false;
      $('metrics-status').textContent = '';
    } catch {
      if (request === sequence) {
        $('metrics-status').textContent = 'No se pudieron cargar las estadísticas. Vuelve a pulsar Consultar.';
      }
    }
  }

  function applyFilters() {
    filters = {
      p_days: Number($('metrics-period').value),
      p_type: $('metrics-type').value || null,
      p_code: $('metrics-code').value.trim() || null,
    };
    page = 0;
    return load();
  }

  $('metrics-filter').addEventListener('submit', event => {
    event.preventDefault();
    applyFilters();
  });
  $('metrics-prev').addEventListener('click', () => { page--; load(); });
  $('metrics-next').addEventListener('click', () => { page++; load(); });
  document.addEventListener('refua:incident-recorded', load);
  window.initAdminPage = () => Promise.all([applyFilters(), window.loadRefuaActivity?.()]);
})();
