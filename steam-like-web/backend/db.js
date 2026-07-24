const users = [];
const refreshTokens = [];
let nextUserId = 1;

function findUserByEmail(email) {
  return users.find((user) => user.email === email);
}

function findUserByUsername(username) {
  return users.find((user) => user.username === username);
}

export function findUserByEmailOrUsername(value) {
  const normalized = String(value).trim().toLowerCase();
  return users.find((user) => user.email.toLowerCase() === normalized || user.username.toLowerCase() === normalized);
}

export function findUserById(id) {
  return users.find((user) => user.id === id);
}

export function createUser({ email, username, passwordHash }) {
  const user = {
    id: nextUserId++,
    email,
    username,
    password_hash: passwordHash
  };
  users.push(user);
  return { id: user.id, email: user.email, username: user.username };
}

export function storeRefreshToken(userId, token, expiresAt) {
  refreshTokens.push({ user_id: userId, token, expires_at: expiresAt });
}

export function findRefreshToken(token) {
  return refreshTokens.find((entry) => entry.token === token);
}

export function revokeRefreshToken(token) {
  const index = refreshTokens.findIndex((entry) => entry.token === token);
  if (index >= 0) {
    refreshTokens.splice(index, 1);
  }
}

export function revokeRefreshTokensByUserId(userId) {
  const filtered = refreshTokens.filter((entry) => entry.user_id !== userId);
  refreshTokens.splice(0, refreshTokens.length, ...filtered);
}

export function revokeExpiredRefreshTokens() {
  const now = Date.now();
  const filtered = refreshTokens.filter((entry) => entry.expires_at >= now);
  refreshTokens.splice(0, refreshTokens.length, ...filtered);
}

export { findUserByEmail, findUserByUsername };
