import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, type Channel, type NetworkInfo } from "@/api/types";
import { RestreamDialog } from "./RestreamDialog";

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

let startedCb: () => void;
let startResult: { resolve: () => void; reject: (e: unknown) => void };

function setupApi(info: NetworkInfo) {
  vi.mocked(listen).mockImplementation((async (_e: string, cb: () => void) => {
    startedCb = cb;
    return () => {};
  }) as never);
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_network_info") return info;
    if (cmd === "start_restream")
      return new Promise<void>((resolve, reject) => {
        startResult = { resolve, reject };
      });
    return undefined;
  });
}

async function startAndRun(onOpenChange = vi.fn()) {
  render(<RestreamDialog channel={channel} open onOpenChange={onOpenChange} />);
  const start = await screen.findByText("Démarrer");
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_restream", { channel, port: 8000 }));
  act(() => startedCb());
  await screen.findByText("Partager");
  return onOpenChange;
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(save).mockReset();
});

it("does not offer the WAN address when it is null", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  await startAndRun();
  expect(screen.getByText("Indisponible")).toBeInTheDocument();
  expect(screen.getAllByRole("option")).toHaveLength(1);
});

it("offers the WAN address when available", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: "1.2.3.4" });
  await startAndRun();
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["192.168.1.2", "1.2.3.4"]);
});

it("stops the restream when the dialog closes while running", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  const onOpenChange = await startAndRun();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("stop_restream", {}));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("watches and shares with the selected address", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: "1.2.3.4" });
  vi.mocked(save).mockResolvedValue("/tmp/x.otv");
  await startAndRun();
  fireEvent.click(screen.getByText("Se regarder"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("watch_self", { port: 8000 }));
  fireEvent.change(screen.getByLabelText("Adresse à partager"), { target: { value: "1.2.3.4" } });
  fireEvent.click(screen.getByText("Partager"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("share_restream", {
      address: "1.2.3.4",
      channel,
      path: "/tmp/x.otv",
    }),
  );
});

it("returns to idle when start fails", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  render(<RestreamDialog channel={channel} open onOpenChange={() => {}} />);
  const start = await screen.findByText("Démarrer");
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(start).toBeDisabled());
  await act(async () => startResult.reject("port in use"));
  await waitFor(() => expect(screen.getByText("Démarrer")).toBeEnabled());
});

function stopCalls() {
  return vi.mocked(invoke).mock.calls.filter(([c]) => c === "stop_restream").length;
}

it("registers the listener before start_restream and gates Démarrer on it", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  let release!: (u: () => void) => void;
  vi.mocked(listen).mockImplementation(
    (() => new Promise((res) => (release = res))) as never,
  );
  render(<RestreamDialog channel={channel} open onOpenChange={() => {}} />);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("get_network_info", {}));
  const start = screen.getByText("Démarrer");
  await new Promise((r) => setTimeout(r, 10));
  expect(start).toBeDisabled();
  await act(async () => release(() => {}));
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_restream", { channel, port: 8000 }));
  expect(vi.mocked(listen).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(invoke).mock.invocationCallOrder.at(-1)!,
  );
});

it("closing while starting stops the restream and closes", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  const onOpenChange = vi.fn();
  render(<RestreamDialog channel={channel} open onOpenChange={onOpenChange} />);
  const start = await screen.findByText("Démarrer");
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(start).toBeDisabled());
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(stopCalls()).toBe(1));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("Arrêter enters stopping, calls stop once, and returns to idle when start settles", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  await startAndRun();
  fireEvent.click(screen.getByText("Arrêter"));
  const stopping = await screen.findByText("Arrêt…");
  expect(stopping).toBeDisabled();
  expect(stopCalls()).toBe(1);
  await act(async () => startResult.resolve());
  await waitFor(() => expect(screen.getByText("Démarrer")).toBeEnabled());
  expect(stopCalls()).toBe(1);
});

it("unmounting while running stops the restream", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  render(<RestreamDialog channel={channel} open onOpenChange={() => {}} />);
  const start = await screen.findByText("Démarrer");
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(start).toBeDisabled());
  act(() => startedCb());
  await screen.findByText("Partager");
  cleanup();
  await waitFor(() => expect(stopCalls()).toBe(1));
});

it("unlistens when the dialog closes", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  const unlisten = vi.fn();
  vi.mocked(listen).mockImplementation((async () => unlisten) as never);
  const { rerender } = render(<RestreamDialog channel={channel} open onOpenChange={() => {}} />);
  await waitFor(() => expect(screen.getByText("Démarrer")).toBeEnabled());
  rerender(<RestreamDialog channel={channel} open={false} onOpenChange={() => {}} />);
  expect(unlisten).toHaveBeenCalled();
});

it("disables Démarrer and shows an error when network info fails", async () => {
  setupApi({ port: 8000, local_ips: [], wan_ip: null });
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "get_network_info") throw "no network";
    return undefined;
  });
  render(<RestreamDialog channel={channel} open onOpenChange={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("no network");
  expect(screen.getByText("Démarrer")).toBeDisabled();
});

it("reports a save() rejection when sharing", async () => {
  setupApi({ port: 8000, local_ips: ["192.168.1.2"], wan_ip: null });
  vi.mocked(save).mockRejectedValue("denied");
  await startAndRun();
  fireEvent.click(screen.getByText("Partager"));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
});
