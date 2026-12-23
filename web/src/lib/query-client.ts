import { QueryClient } from "@tanstack/react-query";

// Shared so non-component code (playback, startup) can refresh caches. Local IPC: no retries.
export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
