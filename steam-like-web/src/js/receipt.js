// This file generates and displays purchase receipts to users after a successful transaction.

function generateReceipt(purchaseDetails) {
    const receiptContainer = document.getElementById('receipt-container');
    receiptContainer.innerHTML = '';

    const title = document.createElement('h2');
    title.textContent = 'Purchase Receipt';
    receiptContainer.appendChild(title);

    const gameTitle = document.createElement('p');
    gameTitle.textContent = `Game: ${purchaseDetails.gameTitle}`;
    receiptContainer.appendChild(gameTitle);

    const purchaseDate = document.createElement('p');
    purchaseDate.textContent = `Purchase Date: ${new Date().toLocaleString()}`;
    receiptContainer.appendChild(purchaseDate);

    const price = document.createElement('p');
    price.textContent = `Price: $${purchaseDetails.price.toFixed(2)}`;
    receiptContainer.appendChild(price);

    const paymentMethod = document.createElement('p');
    paymentMethod.textContent = `Payment Method: ${purchaseDetails.paymentMethod}`;
    receiptContainer.appendChild(paymentMethod);

    const thankYouMessage = document.createElement('p');
    thankYouMessage.textContent = 'Thank you for your purchase!';
    receiptContainer.appendChild(thankYouMessage);
}

// Example usage
// generateReceipt({ gameTitle: 'Example Game', price: 19.99, paymentMethod: 'Credit Card' });