import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { reportError } from "@/lib/errors";
import { useAppStore } from "./app-store";
import { useDownloadsStore } from "./downloads-store";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn() } }));

const channel: Channel = {
  id: 7, name: "My: Movie", url: "http://h/v/film.mkv?x=1", group: null, image: null,
  media_type: MediaType.Movie, favorite: false, hidden: false, source_id: 3,
};

let unlisten: Mock<() => void>;
let progressCb: (e: { payload: number }) => void;

beforeEach(() => {
  vi.clearAllMocks();
  useDownloadsStore.setState({ downloads: new Map() });
  useAppStore.setState({ settings: null, isContainer: false });
  unlisten = vi.fn<() => void>();
  vi.mocked(listen).mockImplementation(async (_n, cb) => {
    progressCb = cb as typeof progressCb;
    return unlisten;
  });
});

const only = () => [...useDownloadsStore.getState().downloads.values()][0];

describe("downloads store", () => {
  it("tracks progress events", async () => {
    let resolve!: () => void;
    vi.mocked(invoke).mockReturnValue(new Promise<void>((r) => (resolve = r)));
    const p = useDownloadsStore.getState().start(channel);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    progressCb({ payload: 42 });
    expect(only().progress).toBe(42);
    expect(only().status).toBe("running");
    expect(useDownloadsStore.getState().isDownloading(7)).toBe(true);
    expect(useDownloadsStore.getState().isDownloading(8)).toBe(false);
    resolve();
    await p;
    expect(only().status).toBe("done");
    expect(toast.success).toHaveBeenCalled();
    expect(useDownloadsStore.getState().isDownloading(7)).toBe(false);
  });

  it("treats an aborted download as aborted, not as an error", async () => {
    vi.mocked(invoke).mockRejectedValue("download aborted");
    await useDownloadsStore.getState().start(channel);
    expect(only().status).toBe("aborted");
    expect(reportError).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith("Téléchargement annulé");
  });

  it("reports a failing save dialog instead of rejecting", async () => {
    useAppStore.setState({ settings: { always_ask_save: true } as never });
    vi.mocked(save).mockRejectedValue("dialog failed");
    await expect(useDownloadsStore.getState().start(channel)).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledWith("dialog failed");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports other errors", async () => {
    vi.mocked(invoke).mockRejectedValue("boom");
    await useDownloadsStore.getState().start(channel);
    expect(only().status).toBe("error");
    expect(reportError).toHaveBeenCalledWith("boom");
  });

  it("unlistens after completion", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);
    await useDownloadsStore.getState().start(channel);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("asks where to save when always_ask_save and aborts if cancelled", async () => {
    useAppStore.setState({ settings: { always_ask_save: true } as never });
    vi.mocked(save).mockResolvedValue(null);
    await useDownloadsStore.getState().start(channel);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "My_ Movie.mkv" }));
    expect(invoke).not.toHaveBeenCalled();
    expect(useDownloadsStore.getState().downloads.size).toBe(0);
  });

  it("passes the chosen path", async () => {
    useAppStore.setState({ isContainer: true });
    vi.mocked(save).mockResolvedValue("/tmp/x.mkv");
    vi.mocked(invoke).mockResolvedValue(undefined);
    await useDownloadsStore.getState().start(channel);
    expect(invoke).toHaveBeenCalledWith("download", expect.objectContaining({ path: "/tmp/x.mkv" }));
  });

  it("aborts via the channel source id and clears finished", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);
    await useDownloadsStore.getState().start(channel);
    const id = only().id;
    await useDownloadsStore.getState().abort(id);
    expect(invoke).toHaveBeenLastCalledWith("abort_download", { sourceId: 3, downloadId: id });
    useDownloadsStore.getState().clearFinished();
    expect(useDownloadsStore.getState().downloads.size).toBe(0);
  });
});
