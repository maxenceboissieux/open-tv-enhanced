import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/api/commands";
import { PAGE_SIZE, type Channel, type Filters } from "@/api/types";

export const getNextPageParam = (last: Channel[], all: Channel[][]) =>
  last.length < PAGE_SIZE ? undefined : all.length + 1;

export function useSearch(filters: Omit<Filters, "page">, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["search", filters],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.search({ ...filters, page: pageParam }),
    getNextPageParam,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    enabled,
  });
}
