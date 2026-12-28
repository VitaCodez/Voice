import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  Book,
  Bookmark,
  DriveFolderItem,
  GoogleDriveAuth,
  PersistedVoiceState,
  RgbColor,
  SyncFile,
} from "../types";

export const DesktopBridge = {
  isDesktop(): boolean {
    return isTauri();
  },

  async getDeviceId(): Promise<string> {
    if (!isTauri()) return "browser-preview";
    return invoke<string>("get_device_id");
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

  // --- Native Rust Cover Extraction & Cross-Device Sync ---

  async extractCoverSeed(coverUrl: string): Promise<RgbColor | null> {
    if (!isTauri()) return null;
    return invoke<RgbColor | null>("extract_cover_seed", { coverUrl });
  },

  async syncAllSources(req: {
    books: Book[];
    bookmarks: Bookmark[];
    deletedBookmarks: Record<string, number>;
    folders: string[];
    folderSyncEnabled: boolean;
    gdriveFolderId?: string | null;
  }): Promise<{
    books: Book[];
    bookmarks: Bookmark[];
    deletedBookmarks: Record<string, number>;
    updatedBooksCount: number;
    updatedBookmarksCount: number;
  }> {
    return invoke("sync_all_sources", { req });
  },

  // --- Voice-compatible `.voice/sync-<device>.json` Folder Sync ---

  async folderSyncRead(folderPath: string): Promise<Record<string, SyncFile>> {
    if (!isTauri()) return {};
    return invoke<Record<string, SyncFile>>("folder_sync_read", { folderPath });
  },

  async folderSyncWrite(folderPath: string, syncFile: SyncFile): Promise<void> {
    if (!isTauri()) return;
    await invoke("folder_sync_write", { folderPath, syncFile });
  },

  // --- Google Drive Cloud Integration ---

  async gdriveGetStatus(): Promise<GoogleDriveAuth | null> {
    if (!isTauri()) return null;
    return invoke<GoogleDriveAuth | null>("gdrive_get_status");
  },

  async gdriveConnect(req: {
    clientId: string;
    clientSecret?: string;
  }): Promise<GoogleDriveAuth> {
    return invoke<GoogleDriveAuth>("gdrive_connect", {
      req: { clientId: req.clientId, clientSecret: req.clientSecret ?? "" },
    });
  },

  async gdriveDisconnect(): Promise<void> {
    if (!isTauri()) return;
    await invoke("gdrive_disconnect");
  },

  async gdriveListFolders(parentId?: string): Promise<DriveFolderItem[]> {
    if (!isTauri()) return [];
    return invoke<DriveFolderItem[]>("gdrive_list_folders", {
      parentId: parentId ?? null,
    });
  },

  async gdriveScanFolder(folderId: string, folderName: string): Promise<Book[]> {
    if (!isTauri()) return [];
    return invoke<Book[]>("gdrive_scan_folder", { folderId, folderName });
  },

  async gdriveDownloadBook(fileIds: string[]): Promise<number> {
    if (!isTauri()) return 0;
    return invoke<number>("gdrive_download_book", { fileIds });
  },

  async gdriveSyncRead(folderId: string): Promise<Record<string, SyncFile>> {
    if (!isTauri()) return {};
    return invoke<Record<string, SyncFile>>("gdrive_sync_read", { folderId });
  },

  async gdriveSyncWrite(folderId: string, syncFile: SyncFile): Promise<void> {
    if (!isTauri()) return;
    await invoke("gdrive_sync_write", { folderId, syncFile });
  },

  // --- Audiobookshelf ---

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

  // --- Window Controls ---

  async showWindow(): Promise<void> {
    if (!isTauri()) return;
    await invoke("show_main_window");
  },

  async setWindowBackground(hex: string): Promise<void> {
    if (!isTauri()) return;
    await invoke("set_window_background", { hex });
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
