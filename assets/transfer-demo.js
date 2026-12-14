(() => {
  const key = 'refua_transfer_demo';
  const send = document.getElementById('transfer-send');
  const receive = document.getElementById('transfer-receive');
  const reset = document.getElementById('transfer-reset');
  const recap = document.getElementById('transfer-recap');
  const message = document.getElementById('transfer-message');
  const labels = {
    ready: 'Esperando el resumen.',
    sent: 'Resumen disponible. Urgencias puede confirmar la recepción.',
    received: 'Recepción confirmada. El equipo prehospitalario ya puede ver la confirmación en esta simulación.',
  };
  let state = 'ready';

  try {
    const saved = sessionStorage.getItem(key);
    if (saved === 'sent' || saved === 'received') state = saved;
  } catch {}

  function render() {
    send.disabled = state !== 'ready';
    send.textContent = state === 'ready' ? 'Simular envío' : 'Resumen enviado';
    recap.hidden = state === 'ready';
    receive.disabled = state !== 'sent';
    reset.hidden = state === 'ready';
    message.textContent = labels[state];
  }

  function change(next) {
    state = next;
    try { sessionStorage.setItem(key, next); } catch {}
    render();
  }

  send.onclick = () => { if (state === 'ready') change('sent'); };
  receive.onclick = () => { if (state === 'sent') change('received'); };
  reset.onclick = () => change('ready');
  render();
})();
