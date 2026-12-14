/**
 * Origins of the web clients, from the comma-separated `FRONTEND_ORIGIN`. Empty
 * when unset (local dev): CORS then allows any origin and Clerk tokens are not
 * checked against an authorized party.
 */
export function frontendOrigins(): string[] {
    return (process.env.FRONTEND_ORIGIN ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}
