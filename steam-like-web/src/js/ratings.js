// This file handles the rating system for games, allowing users to submit and view ratings.

const ratings = {};

// Function to submit a rating for a game
function submitRating(gameId, userId, rating) {
    if (!ratings[gameId]) {
        ratings[gameId] = [];
    }
    ratings[gameId].push({ userId, rating });
    updateAverageRating(gameId);
}

// Function to update the average rating for a game
function updateAverageRating(gameId) {
    const gameRatings = ratings[gameId];
    if (gameRatings && gameRatings.length > 0) {
        const total = gameRatings.reduce((acc, curr) => acc + curr.rating, 0);
        const average = total / gameRatings.length;
        document.getElementById(`average-rating-${gameId}`).innerText = `Average Rating: ${average.toFixed(1)}`;
    }
}

// Function to get ratings for a game
function getRatings(gameId) {
    return ratings[gameId] || [];
}

// Function to display ratings for a game
function displayRatings(gameId) {
    const gameRatings = getRatings(gameId);
    const ratingsContainer = document.getElementById(`ratings-container-${gameId}`);
    ratingsContainer.innerHTML = '';

    gameRatings.forEach(({ userId, rating }) => {
        const ratingElement = document.createElement('div');
        ratingElement.innerText = `User ${userId}: ${rating}`;
        ratingsContainer.appendChild(ratingElement);
    });
}

// Example usage
// submitRating('game1', 'user1', 5);
// displayRatings('game1');