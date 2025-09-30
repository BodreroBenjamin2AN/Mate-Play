// This file manages the user's library, allowing users to view and access their purchased games.

document.addEventListener('DOMContentLoaded', () => {
    const libraryContainer = document.getElementById('library-container');
    const games = JSON.parse(localStorage.getItem('purchasedGames')) || [];

    function displayLibrary() {
        libraryContainer.innerHTML = '';
        if (games.length === 0) {
            libraryContainer.innerHTML = '<p>Your library is empty. Purchase games to see them here.</p>';
            return;
        }

        games.forEach(game => {
            const gameElement = document.createElement('div');
            gameElement.classList.add('game-item');
            gameElement.innerHTML = `
                <h3>${game.title}</h3>
                <p>${game.description}</p>
                <p>Price: $${game.price}</p>
                <button onclick="launchGame('${game.id}')">Play</button>
            `;
            libraryContainer.appendChild(gameElement);
        });
    }

    window.launchGame = function(gameId) {
        alert(`Launching game with ID: ${gameId}`);
        // Here you would add the logic to launch the game
    };

    displayLibrary();
});