# Steam-like Web Project

This project is a web application that resembles a Steam-like platform, featuring a library, a store with games, ratings, purchasing, payment, receipt generation, and a workshop for user-generated content.

## Project Structure

```
steam-like-web
├── src
│   ├── index.html          # Main HTML file
│   ├── css
│   │   └── styles.css      # Styles for the web application
│   ├── js
│   │   ├── main.js         # Initializes the application
│   │   ├── store.js        # Handles store functionality
│   │   ├── library.js      # Manages user library
│   │   ├── ratings.js      # Handles game ratings
│   │   ├── purchase.js     # Manages purchase process
│   │   ├── payment.js      # Handles payment processing
│   │   ├── receipt.js      # Generates purchase receipts
│   │   └── workshop.js     # Manages workshop section
│   └── assets
│       └── games.json      # List of available games
├── README.md               # Project documentation
```

## Features

- **Library**: Users can view and access their purchased games.
- **Store**: A marketplace to browse and purchase games.
- **Ratings**: Users can submit and view ratings for games.
- **Purchasing**: A streamlined process for buying games.
- **Payment**: Simulated payment processing for transactions.
- **Receipts**: Generation and display of purchase receipts.
- **Workshop**: A section for creating, sharing, and browsing user-generated content.

## Setup Instructions

Requisitos: Node.js 22.13 o superior (usa la base SQLite incluida en Node, `node:sqlite`).

1. `cd backend && npm install`
2. Copia `backend/.env.example` como `backend/.env` y completa:
   - `JWT_ACCESS_SECRET`: mínimo 32 caracteres aleatorios. El servidor no arranca con un valor por defecto.
   - `AUDIT_HMAC_SECRET`: otro secreto distinto, también de 32 caracteres o más. Firma la cadena de auditoría; no lo cambies después, o los registros viejos dejan de poder verificarse.
   - `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`: el administrador inicial. Se crea una sola vez.
3. `npm start` y abre http://localhost:4000. El backend sirve también el frontend.
4. `npm test` corre los tests del backend.

Los datos (usuarios, roles, juegos, saldo, compras y reseñas) se guardan en `backend/data/mateplay.sqlite`, que no se sube al repositorio. La primera vez se carga el catálogo de `src/assets/games.json`.

## Seguridad

- Usuarios, roles y permisos viven en el servidor. El frontend no puede darse permisos a sí mismo.
- Contraseñas con scrypt, bloqueo de cuenta tras 5 intentos fallidos y rate limit por IP.
- Sesión: access token JWT de 15 minutos en memoria y refresh token opaco en cookie httpOnly, rotado en cada uso y con detección de reutilización.
- Cambiar la contraseña cierra todas las demás sesiones.
- Auditoría de sólo escritura con cadena HMAC verificable, consultable y exportable desde el panel (permiso `ver_auditoria`).
- Dashboard de ventas, usuarios y seguridad por período (7, 30 o 90 días) con comparación contra el período anterior (permiso `ver_reportes`).
- Backups: automáticos con retención, manuales desde el panel o con `npm run backup`, firmados y verificados, y restauración que se aplica al reiniciar (permiso `gestionar_backups`).
- El plan para los módulos de administración está en [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Usage Guidelines

- Navigate through the store to find games.
- Add games to your cart and proceed to checkout.
- Rate games after purchase to help other users.
- Explore the workshop for user-generated content related to your favorite games.

## Contributing

Feel free to contribute to this project by submitting issues or pull requests. Your feedback and contributions are welcome!