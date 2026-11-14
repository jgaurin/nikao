/** Erreur attendue, avec un message en français destiné à l'utilisateur. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message: string, code = 'bad_request') => new HttpError(400, code, message);
export const unauthorized = (message = 'Connecte-toi pour continuer.') => new HttpError(401, 'unauthorized', message);
export const forbidden = (message = "Tu n'as pas accès à cette page.") => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Introuvable.') => new HttpError(404, 'not_found', message);
export const conflict = (message: string, code = 'conflict') => new HttpError(409, code, message);
