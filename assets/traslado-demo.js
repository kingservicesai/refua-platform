(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const destinations = { bahia: 'Centro Médico Bahía', norte: 'Clínica Costa Norte' };
  const durations = [8, 12, 18, 25];
  const types = ['reset', 'offline', 'online', 'queued', 'discarded', 'sent', 'eta', 'acknowledged', 'arrived'];
  const settings = new URL(location.href);
  const params = settings.searchParams;
  const requestedCase = params.get('caso') || '';
  const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('');
  const caseId = /^[0-9a-f]{24}$/.test(requestedCase) ? requestedCase : makeId();
  const prefix = 'refua.traslado.demo.2:' + caseId + ':';
  const inMemory = new Map();
  let role = params.get('vista') === 'urgencias' ? 'urgencias' : 'calle';
  let draft = { destination: 'bahia', eta: 12 };
  let lastUpdate = '';
  let lastAnnouncement = '';
  let channel;
  try { channel = new BroadcastChannel('refua-traslado-' + caseId); } catch {}

  const destination = $('destination');
  const eta = $('eta');
  const steps = Object.fromEntries([...document.querySelectorAll('[data-step]')].map(node => [node.dataset.step, node]));

  function valid(event) {
    if (!event || !types.includes(event.type) || !Number.isFinite(event.at) || !/^[0-9a-f]{24}$/.test(event.id)) return false;
    if (event.type === 'sent' || event.type === 'queued') {
      return Object.hasOwn(destinations, event.destination) && durations.includes(event.eta);
    }
    if (event.type === 'eta') return durations.includes(event.eta);
    return true;
  }

  function events() {
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(prefix)) continue;
        const event = JSON.parse(localStorage.getItem(key));
        if (valid(event)) inMemory.set(event.id, event);
      }
    } catch {}
    const all = [...inMemory.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    return all.slice(all.findLastIndex(event => event.type === 'reset') + 1);
  }

  function state() {
    const value = { offline: false, queue: null, sent: null, accepted: null, arrived: null, update: null, log: [] };
    for (const event of events()) {
      switch (event.type) {
        case 'offline': value.offline = true; break;
        case 'online': value.offline = false; break;
        case 'queued': if (!value.sent) value.queue = event; break;
        case 'discarded': value.queue = null; break;
        case 'sent':
          if (value.sent) continue;
          value.sent = event;
          value.queue = null;
          break;
        case 'eta': if (value.sent && !value.arrived) value.update = event; else continue; break;
        case 'acknowledged': if (value.sent && !value.accepted) value.accepted = event; else continue; break;
        case 'arrived': if (value.accepted && !value.arrived) value.arrived = event; else continue; break;
      }
      value.log.push(event);
    }
    return value;
  }

  function append(type, extra = {}) {
    const previous = events().at(-1);
    const at = Math.max(Date.now(), previous ? previous.at + 1 : 0);
    const event = { type, at, id: makeId(), ...extra };
    inMemory.set(event.id, event);
    try { localStorage.setItem(prefix + event.id, JSON.stringify(event)); } catch {}
    try { channel?.postMessage(event); } catch {}
  }

  function syncUrl() {
    const url = new URL(location.href);
    url.searchParams.set('caso', caseId);
    url.searchParams.set('vista', role);
    history.replaceState(null, '', url);
    url.searchParams.set('vista', role === 'calle' ? 'urgencias' : 'calle');
    url.hash = '';
    const link = $('open-other');
    link.href = url.href;
    link.textContent = role === 'calle' ? 'Abrir urgencias en otra pestaña ↗' : 'Abrir la unidad en otra pestaña ↗';
  }

  const clock = new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  function time(node, event) {
    node.textContent = event ? clock.format(event.at) : '';
    if (event) node.dateTime = new Date(event.at).toISOString();
    else node.removeAttribute('datetime');
  }

  function showStep(key, event, status, note) {
    const row = steps[key];
    row.dataset.state = status;
    row.querySelector('small').textContent = note;
    time(row.querySelector('time'), event);
    if (status === 'next') row.setAttribute('aria-current', 'step');
    else row.removeAttribute('aria-current');
  }

  function describe(value) {
    if (value.arrived) return ['Paciente recibido', 'Urgencias registró la llegada.'];
    if (value.accepted) return ['Recepción confirmada', 'El centro receptor confirmó el aviso.'];
    if (value.sent) return ['Enviado · sin acuse', 'El equipo receptor puede confirmar la recepción.'];
    if (value.queue) return ['En cola · sin señal', 'El aviso está guardado en la unidad hasta recuperar la señal.'];
    return ['En preparación', 'La unidad está preparando el aviso.'];
  }

  const conciseLog = {
    offline: 'La unidad perdió la señal', online: 'La unidad recuperó la señal',
    queued: 'Aviso guardado en la unidad', discarded: 'Envío pendiente cancelado',
    sent: 'Aviso enviado al centro', eta: 'Llegada estimada actualizada',
    acknowledged: 'Urgencias confirmó la recepción', arrived: 'Urgencias registró la llegada',
  };

  function renderTimeline(value) {
    const { sent, accepted, arrived, queue, update } = value;
    const receiving = role === 'urgencias';
    const [headline, copy] = receiving && !sent
      ? ['Esperando aviso', 'Aquí aparecerá el siguiente traslado enviado a urgencias.']
      : describe(value);
    $('hero-status').textContent = headline;
    $('hero-detail').textContent = copy;
    $('track-note').textContent = queue
      ? 'Si la unidad está sin señal, el aviso queda pendiente. Urgencias aún no lo puede ver.'
      : sent && !accepted
        ? 'El aviso está disponible en urgencias. El equipo receptor todavía debe confirmar.'
        : copy;
    $('route-destination').textContent = receiving && !sent ? 'Por confirmar' : destinations[sent?.destination || queue?.destination || draft.destination];
    const stateOf = (event, waiting) => event ? 'done' : waiting ? 'next' : 'waiting';
    showStep('ready', queue || sent, sent || queue ? 'done' : receiving ? 'waiting' : 'next', 'Equipo prehospitalario');
    showStep('sent', sent, stateOf(sent, queue), queue ? 'En espera de señal' : 'Destino receptor');
    showStep('received', accepted, stateOf(accepted, sent), 'Confirmación manual de urgencias');
    showStep('arrived', arrived, stateOf(arrived, accepted), 'Registro de llegada');
    $('track-result').hidden = !accepted;
    if (accepted) {
      const seconds = Math.max(0, Math.floor((accepted.at - sent.at) / 1000));
      $('ack-time').textContent = seconds === 0 ? 'Menos de 1 s' : seconds < 60
        ? seconds + ' s' : Math.floor(seconds / 60) + ' min ' + (seconds % 60) + ' s';
    }
    const log = (receiving
      ? value.log.filter(event => ['sent', 'eta', 'acknowledged', 'arrived'].includes(event.type))
      : value.log).slice(-6).reverse();
    $('case-log').hidden = !log.length;
    const nodes = log.map(event => {
      const entry = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = conciseLog[event.type] + (event === update ? ' · ' + event.eta + ' min' : '');
      const stamp = document.createElement('time');
      time(stamp, event);
      entry.append(label, stamp);
      return entry;
    });
    $('log-list').replaceChildren(...nodes);

    const announcement = headline + (update ? '. Llegada estimada: ' + update.eta + ' minutos.' : '.');
    if (announcement !== lastAnnouncement) {
      $('announcement').textContent = announcement;
      lastAnnouncement = announcement;
    }
  }

  function resetDraft() {
    draft = { destination: 'bahia', eta: 12 };
    lastUpdate = '';
    destination.value = draft.destination;
    eta.value = String(draft.eta);
  }

  function render() {
    const value = state();
    const { sent, queue, offline, accepted, arrived, update } = value;
    $('sender').hidden = role !== 'calle';
    $('recipient').hidden = role !== 'urgencias';
    for (const option of document.querySelectorAll('.roles [data-role]')) {
      option.setAttribute('aria-pressed', String(option.dataset.role === role));
    }

    const selectedDestination = sent?.destination || queue?.destination || draft.destination;
    destination.value = selectedDestination;
    destination.disabled = Boolean(sent || queue);
    const updatedId = update?.id || sent?.id || '';
    if (lastUpdate !== updatedId || queue) {
      draft.eta = update?.eta || sent?.eta || queue?.eta || draft.eta;
      lastUpdate = updatedId;
    }
    eta.value = String(draft.eta);
    eta.disabled = Boolean(queue || arrived || (sent && offline));
    const send = $('send');
    send.disabled = Boolean(queue || arrived || (sent && (offline || draft.eta === (update?.eta || sent.eta))));
    const label = queue ? 'Aviso pendiente' : arrived ? 'Traslado cerrado' : sent ? 'Actualizar llegada estimada' : offline ? 'Guardar aviso pendiente' : 'Enviar aviso';
    send.firstChild.nodeValue = label + ' ';
    $('signal').setAttribute('aria-pressed', String(offline));
    $('signal-label').textContent = offline ? 'Restablecer señal' : 'Simular falta de señal';
    $('signal').disabled = Boolean(arrived);

    const feedback = $('sender-feedback');
    feedback.hidden = !sent && !offline;
    feedback.dataset.tone = queue || (offline && !sent) ? 'queued' : 'normal';
    $('discard').hidden = !queue;
    $('switch-recipient').hidden = !sent;
    if (!sent && offline) {
      $('sender-feedback-title').textContent = queue ? 'Aviso en cola' : 'Unidad sin señal';
      $('sender-feedback-body').textContent = queue
        ? 'El aviso se enviará al restablecer la conexión.'
        : 'Puedes guardar el aviso y enviarlo cuando vuelva la conexión.';
    } else {
      const [title, body] = describe(value);
      $('sender-feedback-title').textContent = title;
      $('sender-feedback-body').textContent = sent && offline && !arrived
        ? 'El aviso anterior sigue disponible. Restablece la señal para actualizarlo.'
        : body;
    }

    $('inbox-empty').hidden = Boolean(sent);
    $('inbox').hidden = !sent;
    $('receiver-code').hidden = !sent;
    if (sent) {
      $('inbox-destination').textContent = 'Urgencias · ' + destinations[sent.destination];
      $('inbox-eta').textContent = arrived ? 'Ingreso registrado' : (update?.eta || sent.eta) + ' min estimados';
      $('inbox-status').textContent = arrived ? 'Paciente recibido' : accepted ? 'Recepción confirmada' : 'Aviso disponible';
      $('inbox-action-note').textContent = arrived
        ? 'La unidad ya puede ver la llegada registrada.'
        : accepted ? 'Registra la llegada cuando recibas a la paciente.' : 'Confirma que tu equipo vio el aviso de la unidad.';
      $('acknowledge').hidden = Boolean(accepted);
      $('arrive').hidden = !accepted || Boolean(arrived);
    }
    renderTimeline(role === 'urgencias' ? { ...value, offline: false, queue: null } : value);
  }

  for (const button of document.querySelectorAll('[data-role]')) {
    button.onclick = () => {
      role = button.dataset.role;
      syncUrl();
      render();
      if (!button.closest('.roles')) {
        const selected = document.querySelector('.roles [data-role="' + role + '"]');
        selected.focus({ preventScroll: true });
        selected.scrollIntoView({ block: 'nearest' });
      }
    };
  }

  destination.onchange = () => { draft.destination = destination.value; render(); };
  eta.onchange = () => { draft.eta = Number(eta.value); render(); };

  $('send-form').onsubmit = event => {
    event.preventDefault();
    if (role !== 'calle') return;
    const current = state();
    if (current.queue || current.arrived) return;
    const payload = { destination: destination.value, eta: Number(eta.value) };
    if (current.sent) {
      if (!current.offline && payload.eta !== (current.update?.eta || current.sent.eta)) append('eta', { eta: payload.eta });
    } else {
      append(current.offline ? 'queued' : 'sent', payload);
    }
    render();
  };

  $('signal').onclick = () => {
    const current = state();
    if (role !== 'calle' || current.arrived) return;
    append(current.offline ? 'online' : 'offline');
    if (current.offline && current.queue && !state().sent) {
      append('sent', { destination: current.queue.destination, eta: current.queue.eta });
    }
    render();
  };

  $('discard').onclick = () => {
    if (role === 'calle' && state().queue) append('discarded');
    render();
  };

  $('acknowledge').onclick = () => {
    const current = state();
    if (role !== 'urgencias' || !current.sent || current.accepted) return;
    append('acknowledged');
    render();
    $('arrive').focus();
  };

  $('arrive').onclick = () => {
    const current = state();
    if (role !== 'urgencias' || !current.accepted || current.arrived) return;
    append('arrived');
    render();
  };

  function reset() {
    append('reset');
    resetDraft();
    render();
  }

  const dialog = $('reset-dialog');
  $('reset-button').onclick = () => {
    if (typeof dialog.showModal === 'function') {
      dialog.returnValue = 'cancel';
      dialog.showModal();
    } else if (confirm('¿Reiniciar el caso de demostración?')) reset();
  };
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'reset') reset(); });

  function receive(event) {
    if (!valid(event) || inMemory.has(event.id)) return;
    inMemory.set(event.id, event);
    if (event.type === 'reset') resetDraft();
    render();
  }

  window.addEventListener('storage', event => {
    if (!event.key?.startsWith(prefix) || !event.newValue) return;
    try { receive(JSON.parse(event.newValue)); } catch {}
  });
  if (channel) channel.addEventListener('message', event => receive(event.data));

  syncUrl();
  render();
})();
