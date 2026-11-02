import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, type Channel, type EPG } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import * as dialogs from "@/features/actions/dialogs";
import { EpgDialog } from "./EpgDialog";

import { toast } from "sonner";
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const channel: Channel = {
  id: 5,
  name: "News",
  url: "http://n",
  group: null,
  image: null,
  media_type: MediaType.Livestream,
  source_id: 1,
  favorite: false,
  hidden: false,
};

const future: EPG = {
  epg_id: "e1",
  title: "Future show",
  description: "About the future",
  start_time: "20:00",
  start_timestamp: Math.floor(Date.now() / 1000) + 3600,
  end_time: "21:00",
  timeshift_url: null,
  has_archive: false,
  now_playing: false,
};
const past: EPG = {
  ...future,
  epg_id: "e2",
  title: "Past show",
  start_timestamp: 1000,
  timeshift_url: "http://ts",
  has_archive: true,
  now_playing: true,
};

function mockApi(epgs: EPG[], ids: string[] = []) {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_epg") return epgs;
    if (cmd === "get_epg_ids") return ids;
    return undefined;
  });
}

function setup() {
  render(<EpgDialog channel={channel} open onOpenChange={() => {}} />);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  useAppStore.setState({ settings: null });
});

it("schedules a reminder with an EPGNotify payload", async () => {
  mockApi([future]);
  setup();
  fireEvent.click(await screen.findByLabelText("Ajouter un rappel"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("add_epg", {
      epg: { epg_id: "e1", title: "Future show", start_timestamp: future.start_timestamp, channel_name: "News" },
    }),
  );
});

it("shows the reminder as active when its id is already scheduled", async () => {
  mockApi([future], ["e1"]);
  setup();
  const bell = await screen.findByLabelText("Supprimer le rappel");
  fireEvent.click(bell);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("remove_epg", { epgId: "e1" }));
});

it("disables reminders when the tray icon is off", async () => {
  useAppStore.setState({ settings: { enable_tray_icon: false } as never });
  mockApi([future]);
  setup();
  expect(await screen.findByLabelText("Ajouter un rappel")).toBeDisabled();
});

it("shows badges, replays and offers download for archive programmes", async () => {
  mockApi([past]);
  const spy = vi.spyOn(dialogs, "openDialog").mockImplementation(() => {});
  setup();
  expect(await screen.findByText("En cours")).toBeInTheDocument();
  expect(screen.getByText("Replay")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Télécharger"));
  expect(spy).toHaveBeenCalledWith("download", {
    ...channel,
    url: "http://ts",
    media_type: MediaType.Movie,
    name: "News - Past show",
  });
  fireEvent.click(screen.getByText("Revoir"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("play", {
      channel: { ...channel, id: -1, url: "http://ts", media_type: MediaType.Movie },
      record: false,
      path: undefined,
    }),
  );
  expect(invoke).not.toHaveBeenCalledWith("add_last_watched", expect.anything());
});

it("shows empty and error states", async () => {
  mockApi([]);
  const { unmount } = render(<EpgDialog channel={channel} open onOpenChange={() => {}} />);
  expect(await screen.findByText("Aucun programme disponible")).toBeInTheDocument();
  unmount();
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_epg") throw "boom";
    return [];
  });
  render(<EpgDialog channel={channel} open onOpenChange={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("boom");
});

it("flips the bell after a toggle and reports add_epg errors", async () => {
  let ids: string[] = [];
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_epg") return [future];
    if (cmd === "get_epg_ids") return ids;
    if (cmd === "add_epg") {
      ids = ["e1"];
      return undefined;
    }
    return undefined;
  });
  setup();
  fireEvent.click(await screen.findByLabelText("Ajouter un rappel"));
  expect(await screen.findByLabelText("Supprimer le rappel")).toBeInTheDocument();
});

it("reports add_epg failures", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_epg") return [future];
    if (cmd === "get_epg_ids") return [];
    if (cmd === "add_epg") throw "nope";
    return undefined;
  });
  setup();
  fireEvent.click(await screen.findByLabelText("Ajouter un rappel"));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
});

it("still allows removing a scheduled past programme when the tray is off", async () => {
  useAppStore.setState({ settings: { enable_tray_icon: false } as never });
  mockApi([{ ...past, has_archive: false, timeshift_url: null }], ["e2"]);
  setup();
  const bell = await screen.findByLabelText("Supprimer le rappel");
  expect(bell).toBeEnabled();
  fireEvent.click(bell);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("remove_epg", { epgId: "e2" }));
});
