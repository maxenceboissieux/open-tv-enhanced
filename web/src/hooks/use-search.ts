import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/api/commands";
import { PAGE_SIZE, type Channel, type Filters } from "@/api/types";

// Backend Filters.page is a u8.
const MAX_PAGE = 255;

export const getNextPageParam = (last: Channel[], all: Channel[][]) =>
  last.length < PAGE_SIZE || all.length >= MAX_PAGE ? undefined : all.length + 1;

export function useSearch(filters: Omit<Filters, "page">, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["search", filters],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.search({ ...filters, page: pageParam }),
    getNextPageParam,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    // Returning to a page within 30s reuses the loaded pages instead of refetching each of them in sequence.
    // No maxPages: the grid renders every loaded page and the paging is forward-only (page index = pages.length + 1).
    staleTime: 30_000,
    enabled,
  });
}
