import type { QueryClient } from "@tanstack/react-query";

/** Refreshes every list that can show custom content. */
export function invalidateContent(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["search"] }),
    client.invalidateQueries({ queryKey: ["home"] }),
  ]);
}
