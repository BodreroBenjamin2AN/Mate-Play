// Toda la plata se guarda y se calcula en centavos enteros. Sólo la API habla en pesos con decimales.

export function toCents(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) {
    throw new RangeError('Monto inválido');
  }
  return Math.round(value * 100);
}

export function fromCents(cents) {
  return Number(cents) / 100;
}

export function hasAtMostTwoDecimals(amount) {
  const value = Number(amount);
  return Number.isFinite(value) && Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

// Promedio que combina las reseñas de ejemplo del catálogo con las reales de los usuarios.
export function combinedRating({ baseAverage = 0, baseCount = 0, sum = 0, count = 0 }) {
  const total = baseCount + count;
  return {
    average: total ? (baseAverage * baseCount + sum) / total : 0,
    totalRatings: total
  };
}
