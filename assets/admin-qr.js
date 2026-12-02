// Local QR generation. No patient links are sent to an external image service.
function fichaUrl(id) { return 'https://refua.com.ve/?id=' + encodeURIComponent(id); }
function renderFichaQr(container, id, state) {
    const qr = qrcode(0, 'M');
    qr.addData(fichaUrl(id), 'Byte');
    qr.make();
    const count = qr.getModuleCount(), margin = 4, size = count + margin * 2;
    let path = '';
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
        }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="1200" height="1200" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path d="${path}" fill="black"/></svg>`;
    const canvas = document.createElement('canvas');
    const scale = Math.floor(1200 / size);
    canvas.width = canvas.height = size * scale;
    canvas.className = 'qr-preview';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'QR de la ficha ' + id);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) ctx.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
    }
    const title = document.createElement('h3'); title.textContent = 'QR exclusivo de esta ficha · ' + id;
    const note = document.createElement('p'); note.className = 'qr-note';
    note.textContent = (state === 'sin guardar' ? 'Guarda la ficha antes de distribuir el sticker. ' : '') + 'El QR conserva el mismo enlace al actualizar los datos. Mantén el margen blanco, no lo recortes y prueba el escaneo antes de imprimir el lote. SVG permite escalar sin perder calidad.';
    const actions = document.createElement('div'); actions.className = 'qr-actions';
    function download(blob, extension) {
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = 'REFUA-' + id + '-QR.' + extension;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    for (const type of ['SVG', 'PNG']) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-p btn-sm';
        button.textContent = 'Descargar QR ' + type;
        button.onclick = () => {
            if (type === 'SVG') download(new Blob([svg], { type: 'image/svg+xml' }), 'svg');
            else canvas.toBlob(blob => { if (blob) download(blob, 'png'); else mostrarMensaje('No se pudo generar la imagen PNG.', 'error'); }, 'image/png');
        };
        actions.appendChild(button);
    }
    container.append(title, canvas, actions, note);
}
