// This file handles the store functionality, including displaying available games, managing the shopping cart, and processing purchases.

const store = {
    games: [],
    cart: [],

    init: function() {
        this.loadGames();
        this.renderGames();
        this.setupEventListeners();
    },

    loadGames: function() {
        fetch('../assets/games.json')
            .then(response => response.json())
            .then(data => {
                this.games = data;
                this.renderGames();
            })
            .catch(error => console.error('Error loading games:', error));
    },

    renderGames: function() {
        const gameContainer = document.getElementById('game-list');
        gameContainer.innerHTML = '';

        this.games.forEach(game => {
            const gameElement = document.createElement('div');
            gameElement.className = 'game-item';
            gameElement.innerHTML = `
                <h3>${game.title}</h3>
                <p>${game.description}</p>
                <p>Price: $${game.price}</p>
                <button class="add-to-cart" data-id="${game.id}">Add to Cart</button>
            `;
            gameContainer.appendChild(gameElement);
        });
    },

    setupEventListeners: function() {
        document.getElementById('game-list').addEventListener('click', (event) => {
            if (event.target.classList.contains('add-to-cart')) {
                const gameId = event.target.getAttribute('data-id');
                this.addToCart(gameId);
            }
        });
    },

    addToCart: function(gameId) {
        const game = this.games.find(g => g.id === gameId);
        if (game) {
            this.cart.push(game);
            alert(`${game.title} has been added to your cart.`);
        }
    },

    checkout: function() {
        if (this.cart.length === 0) {
            alert('Your cart is empty.');
            return;
        }
        // Proceed to payment process
        console.log('Proceeding to checkout with:', this.cart);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    store.init();
});