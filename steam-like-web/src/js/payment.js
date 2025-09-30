function processPayment(paymentDetails) {
    // Simulate payment processing
    return new Promise((resolve, reject) => {
        setTimeout(() => {
            const success = Math.random() > 0.1; // 90% chance of success
            if (success) {
                resolve("Payment successful!");
            } else {
                reject("Payment failed. Please try again.");
            }
        }, 2000); // Simulate a 2-second payment processing time
    });
}

function handlePayment() {
    const paymentDetails = {
        cardNumber: document.getElementById("cardNumber").value,
        cardExpiry: document.getElementById("cardExpiry").value,
        cardCVC: document.getElementById("cardCVC").value,
    };

    processPayment(paymentDetails)
        .then((message) => {
            alert(message);
            // Redirect to receipt page or update UI accordingly
        })
        .catch((error) => {
            alert(error);
        });
}

document.getElementById("paymentForm").addEventListener("submit", function(event) {
    event.preventDefault(); // Prevent form submission
    handlePayment();
});