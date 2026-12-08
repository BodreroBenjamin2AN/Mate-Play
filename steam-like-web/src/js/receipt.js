// This file generates and displays purchase receipts to users after a successful transaction.

import { escapeHtml } from './api.js';

export function generateReceipt(purchaseDetails) {
    let receiptOverlay = document.getElementById('receipt-overlay');
    let receiptCard;

    if (!receiptOverlay) {
        receiptOverlay = document.createElement('div');
        receiptOverlay.id = 'receipt-overlay';
        receiptOverlay.className = 'receipt-overlay';

        receiptCard = document.createElement('div');
        receiptCard.id = 'receipt-card';
        receiptCard.className = 'receipt-card';
        receiptOverlay.appendChild(receiptCard);

        receiptOverlay.addEventListener('click', () => {
            receiptOverlay.classList.remove('receipt-visible');
            setTimeout(() => {
                receiptOverlay.remove();
            }, 220);
        });

        document.body.appendChild(receiptOverlay);
    } else {
        receiptCard = document.getElementById('receipt-card');
    }

    receiptCard.innerHTML = '';

    const closeButton = document.createElement('button');
    closeButton.className = 'receipt-close-button';
    closeButton.textContent = '×';
    closeButton.title = 'Cerrar comprobante';
    closeButton.addEventListener('click', () => {
        receiptOverlay.classList.remove('receipt-visible');
        setTimeout(() => {
            receiptOverlay.remove();
        }, 220);
    });
    receiptCard.appendChild(closeButton);

    receiptCard.addEventListener('click', (event) => {
        event.stopPropagation();
    });

    const title = document.createElement('h2');
    title.textContent = 'Comprobante de compra';
    receiptCard.appendChild(title);

    const separator = document.createElement('div');
    separator.className = 'receipt-separator';
    separator.textContent = '***********************';
    receiptCard.appendChild(separator);

    const itemList = document.createElement('div');
    itemList.className = 'receipt-items';
    itemList.innerHTML = `
        <div class="receipt-item-row">
            <span>Juego</span>
            <strong>${escapeHtml(purchaseDetails.gameTitle)}</strong>
        </div>
        <div class="receipt-item-row">
            <span>ID</span>
            <strong>${escapeHtml(purchaseDetails.gameId)}</strong>
        </div>
        <div class="receipt-item-row">
            <span>Precio</span>
            <strong>$${purchaseDetails.price.toFixed(2)}</strong>
        </div>
    `;
    receiptCard.appendChild(itemList);

    const detailsBlock = document.createElement('div');
    detailsBlock.className = 'receipt-details';
    detailsBlock.innerHTML = `
        <div class="receipt-detail-row"><span>Fecha:</span><strong>${purchaseDetails.issueDate.toLocaleDateString('es-AR')}</strong></div>
        <div class="receipt-detail-row"><span>Hora:</span><strong>${purchaseDetails.issueDate.toLocaleTimeString('es-AR')}</strong></div>
        <div class="receipt-detail-row"><span>Referencia:</span><strong>${escapeHtml(purchaseDetails.referenceNumber)}</strong></div>
        <div class="receipt-detail-row"><span>ID comprobante:</span><strong>${escapeHtml(purchaseDetails.receiptId)}</strong></div>
    `;
    receiptCard.appendChild(detailsBlock);

    const footerText = document.createElement('p');
    footerText.className = 'receipt-footer-text';
    footerText.textContent = 'Gracias por comprar en MatePlay';
    receiptCard.appendChild(footerText);

    const downloadButton = document.createElement('button');
    downloadButton.className = 'receipt-download-button';
    downloadButton.textContent = 'Descargar PNG';
    downloadButton.addEventListener('click', () => downloadReceiptAsPng(receiptCard, purchaseDetails.receiptId));
    receiptCard.appendChild(downloadButton);

    setTimeout(() => {
        receiptOverlay.classList.add('receipt-visible');
    }, 20);
}

function downloadReceiptAsPng(receiptCard, receiptId) {
    const { width, height } = receiptCard.getBoundingClientRect();
    const clonedCard = receiptCard.cloneNode(true);
    clonedCard.querySelector('.receipt-close-button')?.remove();
    clonedCard.querySelector('.receipt-download-button')?.remove();
    clonedCard.style.boxSizing = 'border-box';
    clonedCard.style.width = `${width}px`;
    clonedCard.style.height = 'auto';

    const styleBlock = `
      .receipt-card { box-sizing: border-box; width: ${width}px; padding: 2rem 1.75rem 1.75rem; background: linear-gradient(180deg, #f8fafc 0%, #e7eef7 100%); border: 1px solid rgba(207, 216, 220, 0.9); border-radius: 28px; font-family: 'Segoe UI', Arial, sans-serif; color: #1f3249; }
      .receipt-card h2 { margin: 0; color: #2b3f56; font-size: 1.35rem; letter-spacing: 0.12em; text-align: center; }
      .receipt-separator { margin: 1rem auto; color: #7d8b9a; text-align: center; letter-spacing: 0.25em; }
      .receipt-items, .receipt-details { background: rgba(255, 255, 255, 0.85); border: 1px dashed rgba(112, 122, 141, 0.55); border-radius: 18px; padding: 1rem 1.1rem; margin-top: 1rem; color: #1f3249; }
      .receipt-item-row, .receipt-detail-row { display: flex; justify-content: space-between; gap: 1rem; padding: 0.55rem 0; font-size: 0.98rem; }
      .receipt-item-row strong, .receipt-detail-row strong { color: #102030; font-weight: 700; }
      .receipt-footer-text { margin: 1.5rem 0 0; color: #415768; text-align: center; letter-spacing: 0.08em; font-size: 0.95rem; }
    `;

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <foreignObject width="100%" height="100%">
          <div xmlns="http://www.w3.org/1999/xhtml">
            <style>${styleBlock}</style>
            ${clonedCard.outerHTML}
          </div>
        </foreignObject>
      </svg>`;

    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d');
      ctx.scale(2, 2);
      ctx.drawImage(image, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `comprobante-${receiptId}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      alert('No se pudo generar la imagen del comprobante.');
    };
    image.src = url;
}

// Example usage
// generateReceipt({ gameTitle: 'Example Game', price: 19.99, paymentMethod: 'Credit Card' });