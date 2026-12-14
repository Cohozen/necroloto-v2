import { toast } from 'sonner';
import { ApiError } from './client';

/**
 * The API's own message for a client error (4xx: refusal, validation, rate limit),
 * else the fallback: a network failure or a 5xx has nothing useful to show.
 */
export function describeApiError(error: unknown, fallback: string): string {
    if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
    return fallback;
}

/** Toasts a failed action with the API's reason (see `describeApiError`). */
export function toastApiError(error: unknown, fallback: string): void {
    toast.error(describeApiError(error, fallback));
}
