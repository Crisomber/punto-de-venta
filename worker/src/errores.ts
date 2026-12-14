export class HttpError extends Error {
  constructor(public readonly status: number, mensaje?: string) {
    super(mensaje ?? '');
  }
}

export function falla(status: number, mensaje?: string): never {
  throw new HttpError(status, mensaje);
}

const FRASES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

// Misma forma que el JSON de error de Spring Boot: el frontend lee `message`.
export function cuerpoError(status: number, mensaje: string, path: string) {
  return {
    timestamp: new Date().toISOString(),
    status,
    error: FRASES[status] ?? 'Error',
    message: mensaje || 'No message available',
    path,
  };
}
