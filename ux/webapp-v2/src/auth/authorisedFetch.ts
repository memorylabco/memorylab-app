/** A request to the content API as the signed-in user, by its path after `/api`. */
export type AuthorisedFetch = (path: string, init: RequestInit) => Promise<Response>;

/** Sends the user's ID token, and on a 401 sends it once more with a fresh one. */
export function authorisedFetch(baseUrl: string, idToken: (forceRefresh?: boolean) => Promise<string>): AuthorisedFetch {
  return async (path, init) => {
    const send = async (token: string) =>
      // Firefox otherwise keeps each answer, and the notes in it, on disk past signing out.
      fetch(`${baseUrl}${path}`, { ...init, cache: 'no-store', headers: { ...(init.headers as Record<string, string>), 'X-USER-AUTH': token } });
    const response = await send(await idToken());
    return response.status === 401 ? send(await idToken(true)) : response;
  };
}
