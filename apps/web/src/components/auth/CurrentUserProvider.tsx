import { useAuth, useUser } from '@clerk/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { useApiClient } from '@/lib/api/context';
import { CurrentUserContext } from '@/lib/api/currentUser';
import { describeApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/keys';
import { useMe } from '@/lib/api/queries';
import type { ApiUser, CreateUserPayload } from '@/lib/api/types';
import { isClerkConfigured } from '@/lib/auth/clerk';

/**
 * Resolves the Clerk session to a DB User row and exposes it via context. On
 * first sign-in the user may not exist yet, so we provision it (POST /users).
 * Without Clerk configured (previewable dev), provides a null user.
 */
export function CurrentUserProvider({ children }: { children: ReactNode }) {
    if (!isClerkConfigured) {
        // Previewable dev: no real session, treat as admin so admin UI stays reachable.
        return (
            <CurrentUserContext.Provider value={{ user: null, isLoading: false, isAdmin: true }}>
                {children}
            </CurrentUserContext.Provider>
        );
    }
    return <ClerkCurrentUserProvider>{children}</ClerkCurrentUserProvider>;
}

function ClerkCurrentUserProvider({ children }: { children: ReactNode }) {
    const api = useApiClient();
    const qc = useQueryClient();
    const { userId: clerkId } = useAuth();
    const { user: clerkUser } = useUser();

    const userQuery = useMe(clerkId ?? undefined);

    const provision = useMutation({
        mutationFn: (payload: CreateUserPayload) => api.post<ApiUser>('/users', payload),
        onSuccess: (created) => {
            if (clerkId) qc.setQueryData(queryKeys.users.me(clerkId), created);
        },
        // The app can't go on without its User row: the toast stays until the player
        // retries, which resets the mutation so the effect below provisions again.
        onError: (error) => {
            toast.error(describeApiError(error, 'Impossible de créer votre profil.'), {
                id: 'provision-user',
                duration: Number.POSITIVE_INFINITY,
                action: { label: 'Réessayer', onClick: () => provision.reset() },
            });
        },
    });

    // Provision the DB row the first time a known Clerk user has no User yet. A
    // failed attempt is not retried automatically: the effect would otherwise fire
    // again on every state change of the mutation, looping until the rate limit answers.
    useEffect(() => {
        if (
            !clerkId ||
            !userQuery.isSuccess ||
            userQuery.data !== null ||
            provision.isPending ||
            provision.isSuccess ||
            provision.isError
        ) {
            return;
        }
        provision.mutate({
            email: clerkUser?.primaryEmailAddress?.emailAddress,
            image: clerkUser?.imageUrl,
            username: clerkUser?.username ?? undefined,
            firstname: clerkUser?.firstName ?? undefined,
            lastname: clerkUser?.lastName ?? undefined,
        });
    }, [clerkId, userQuery.isSuccess, userQuery.data, provision, clerkUser]);

    const roles = (clerkUser?.publicMetadata as { roles?: unknown } | undefined)?.roles;
    const isAdmin = Array.isArray(roles) && roles.includes('admin');

    const value = useMemo(
        () => ({
            user: userQuery.data ?? provision.data ?? null,
            isLoading: userQuery.isLoading || provision.isPending,
            isAdmin,
        }),
        [userQuery.data, userQuery.isLoading, provision.data, provision.isPending, isAdmin],
    );

    return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}
