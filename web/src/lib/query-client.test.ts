import { expect, it } from "vitest";
import { queryClient } from "./query-client";

it("does not retry local IPC queries", () => {
  expect(queryClient.getDefaultOptions().queries?.retry).toBe(false);
});
