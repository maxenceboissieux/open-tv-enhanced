import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { DialogHost } from "@/features/actions/DialogHost";
import { openDialog } from "@/features/actions/dialogs";
import { openAddChannel, openAddGroup, openImport } from "./custom-dialogs";

const group: Channel = {
  id: 9, name: "Sports", url: null, group: null, image: null,
  media_type: MediaType.Group, source_id: 4, favorite: false, hidden: false,
};

function host() {
  vi.mocked(invoke).mockResolvedValue(false);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <DialogHost />
    </QueryClientProvider>,
  );
}

it("opens add/import dialogs from the openers", async () => {
  host();
  act(() => openAddChannel(4));
  expect(await screen.findByText("Ajouter une chaîne")).toBeInTheDocument();
  act(() => openAddGroup(4));
  expect(await screen.findByText("Ajouter une catégorie")).toBeInTheDocument();
  act(() => openImport(4));
  expect(await screen.findByText("Importer")).toBeInTheDocument();
});

it("routes edit on a group to the group dialog and deleteGroup to the delete dialog", async () => {
  host();
  act(() => openDialog("edit", group));
  expect(await screen.findByText("Modifier la catégorie")).toBeInTheDocument();
  expect(screen.getByLabelText("Nom")).toHaveValue("Sports");
  act(() => openDialog("deleteGroup", group));
  expect(await screen.findByText("Supprimer « Sports »")).toBeInTheDocument();
});
