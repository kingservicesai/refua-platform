function renderFichaNfc(container, goal, state) {
    const fragment = $('nfc-template').content.cloneNode(true);
    const item = name => fragment.querySelector('[data-nfc-' + name + ']');
    const read = item('read');
    const write = item('write');
    const cancel = item('cancel');
    const overwrite = item('overwrite');
    const shortcut = item('shortcut');
    const paste = item('paste');
    const status = item('status');
    const instructions = item('instructions');
    const saved = state !== 'sin guardar';
    let pending;

    function report(text, tone = '') {
        status.textContent = text;
        status.dataset.tone = tone;
        status.hidden = false;
    }

    function compare(link) {
        let url;
        try { url = new URL(link.trim()); } catch {}
        if (!url || !['https:', 'http:'].includes(url.protocol)) {
            return report('Pega el enlace completo que leíste del chip.', 'error');
        }
        const matches = url.href === goal;
        report(matches ? 'El enlace del chip coincide con esta ficha.' : 'El chip apunta a un enlace distinto. Revisa el dispositivo y el código antes de entregarlo.', matches ? 'success' : 'error');
    }

    function end(operation) {
        if (pending !== operation) return;
        pending = undefined;
        clearTimeout(operation.timer);
        operation.controller.abort();
        read.disabled = write.disabled = false;
        cancel.hidden = true;
    }

    function start(message) {
        const operation = { controller: new AbortController() };
        operation.timer = setTimeout(() => {
            end(operation);
            report('Tiempo de espera agotado. Acerca el chip al teléfono e inténtalo de nuevo.', 'error');
        }, 30000);
        pending = operation;
        read.disabled = write.disabled = true;
        cancel.hidden = false;
        report(message);
        return operation;
    }

    function fail(operation, error) {
        if (pending !== operation) return;
        end(operation);
        if (error.name === 'NotAllowedError') {
            return report('Permite el acceso a NFC en Chrome para continuar.', 'error');
        }
        if (error.name === 'InvalidModificationError' || error.name === 'NotReadableError' || error.name === 'NetworkError') {
            return report('No se pudo completar la operación. Revisa que el NFC esté encendido, acerca un solo chip y, para grabar, verifica que sea regrabable.', 'error');
        }
        report('La operación NFC no está disponible en este dispositivo.', 'error');
    }

    read.onclick = async () => {
        if (pending) return;
        const operation = start('Acerca el chip al teléfono para leerlo.');
        try {
            const reader = new NDEFReader();
            reader.addEventListener('reading', ({ message }) => {
                if (pending !== operation) return;
                end(operation);
                const record = message.records.find(entry => entry.recordType === 'url');
                const url = record?.data ? new TextDecoder().decode(record.data) : '';
                paste.value = url;
                if (!url) return report('El chip no contiene un enlace NFC.');
                compare(url);
            });
            reader.addEventListener('readingerror', () => {
                if (pending === operation) report('No se pudo leer el chip. Aléjalo unos segundos y vuelve a acercarlo.', 'error');
            });
            await reader.scan({ signal: operation.controller.signal });
        } catch (error) {
            fail(operation, error);
        }
    };

    write.onclick = async () => {
        if (pending || !saved) return;
        const replace = overwrite.checked;
        if (replace && !confirm('Vas a reemplazar el contenido del próximo chip que acerques con el enlace de esta ficha. ¿Continuar?')) return;
        const operation = start('Acerca el chip al teléfono para grabar este enlace.');
        try {
            const reader = new NDEFReader();
            await reader.write({ records: [{ recordType: 'url', data: goal }] }, {
                overwrite: replace, signal: operation.controller.signal,
            });
            if (pending !== operation) return;
            end(operation);
            overwrite.checked = false;
            paste.value = '';
            report('Enlace grabado. Separa el chip y pulsa «Leer chip» para confirmar el enlace.', 'success');
        } catch (error) {
            fail(operation, error);
        }
    };

    cancel.onclick = () => {
        if (!pending) return;
        end(pending);
        report('Operación cancelada.');
    };

    const supportsNfc = window.isSecureContext && typeof window.NDEFReader === 'function';
    const onAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    item('android').hidden = !supportsNfc || !saved;
    item('iphone').hidden = !onAppleMobile || !saved;
    item('manual').hidden = supportsNfc || onAppleMobile || !saved;
    instructions.hidden = saved;
    instructions.textContent = 'Guarda la ficha antes de grabar el dispositivo.';
    shortcut.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('Grabar NFC REFUA') +
        '&input=text&text=' + encodeURIComponent(goal);
    item('verify').onclick = () => compare(paste.value);
    paste.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            compare(paste.value);
        }
    });
    container.append(fragment);
    return () => { if (pending) end(pending); };
}
