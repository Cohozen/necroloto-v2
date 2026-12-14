import { QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { describeApiError } from '@/lib/api/errors';

export const queryClient = new QueryClient({
    // A failed load never passes for an empty screen. The query hash as toast id
    // keeps one toast per query, even when it fails again.
    queryCache: new QueryCache({
        onError: (error, query) => {
            toast.error(describeApiError(error, 'Impossible de charger les données.'), {
                id: query.queryHash,
            });
        },
    }),
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
        },
    },
});
