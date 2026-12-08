// Error con código HTTP y mensaje pensado para mostrarse al usuario. Cualquier otro error responde 500 sin detalles.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
