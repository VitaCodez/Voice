import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Book, PersistedVoiceState } from "../types";

export const DesktopBridge = {
  isDesktop(): boolean {
    return isTauri();
  },

  async loadState(): Promise<PersistedVoiceState | null> {
    if (!isTauri()) return null;
    return invoke<PersistedVoiceState | null>("load_state");
  },

  async saveState(state: PersistedVoiceState): Promise<boolean> {
    if (!isTauri()) return false;
    return invoke<boolean>("save_state", { state });
  },

  async pickFolder(): Promise<string | null> {
    if (!isTauri()) return null;
    return invoke<string | null>("pick_folder");
  },

  async pickAudioFiles(): Promise<Book[]> {
    if (!isTauri()) return [];
    return invoke<Book[]>("pick_audio_files");
  },

  async scanFolder(folderPath: string): Promise<Book[]> {
    if (!isTauri()) return [];
    return invoke<Book[]>("scan_folder", { folderPath });
  },

  async importDroppedPaths(paths: string[]): Promise<Book[]> {
    if (!isTauri()) return [];
    return invoke<Book[]>("import_dropped_paths", { paths });
  },

  async openExternal(targetUrl: string): Promise<void> {
    if (!isTauri()) {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
      return;
    }
    await invoke("open_external", { targetUrl });
  },

  async absLogin(req: {
    serverUrl: string;
    username: string;
    password: string;
  }): Promise<{ serverUrl: string; token: string; username: string }> {
    return invoke("abs_login", { req });
  },

  async absFetchBooks(req: { serverUrl: string; token: string }): Promise<Book[]> {
    return invoke<Book[]>("abs_fetch_books", { req });
  },

  async minimizeWindow(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().minimize();
  },

  async toggleMaximizeWindow(): Promise<boolean> {
    if (!isTauri()) return false;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return win.isMaximized();
  },

  async isMaximized(): Promise<boolean> {
    if (!isTauri()) return false;
    return getCurrentWindow().isMaximized();
  },

  async closeWindow(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().close();
  },

  async subscribeDragDrop(handlers: {
    onEnter: () => void;
    onLeave: () => void;
    onDrop: (paths: string[]) => void;
  }): Promise<() => void> {
    if (!isTauri()) return () => {};
    const unlisten = await getCurrentWindow().onDragDropEvent((event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        handlers.onEnter();
      } else if (event.payload.type === "leave") {
        handlers.onLeave();
      } else if (event.payload.type === "drop") {
        handlers.onLeave();
        handlers.onDrop(event.payload.paths);
      }
    });
    return unlisten;
  },
};
