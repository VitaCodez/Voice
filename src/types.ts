export type BookCategory = "NotStarted" | "Current" | "Finished";

export type BookmarkKind = "Note" | "Favorite" | "Quote" | "Revisit";

export type ThemeMode = "FollowSystem" | "Light" | "Dark";

export type ThemeColorScheme =
  | "VoiceBlue"
  | "Lagoon"
  | "Forest"
  | "Sunset"
  | "Berry"
  | "Lavender";

export type LayoutMode = "List" | "Grid";

export type GroupMode = "Books" | "Series" | "Authors";

export type NavTab =
  | "library"
  | "player"
  | "bookmarks"
  | "sources"
  | "stats"
  | "settings";

export type RightPanelTab = "chapters" | "bookmarks" | "history";

export interface Chapter {
  id: string;
  name: string;
  startMs: number;
  durationMs: number;
  fileUrl: string;
  fileOffsetMs: number;
}

export interface Book {
  id: string;
  title: string;
  author: string | null;
  series: string | null;
  coverUrl: string | null;
  durationMs: number;
  positionMs: number;
  playbackSpeed: number;
  skipSilence: boolean;
  gainDb: number;
  chapters: Chapter[];
  source: "demo" | "local" | "audiobookshelf";
  folderPath?: string;
  filePath?: string;
  addedAt: number;
  lastPlayedAt: number;
  hidden: boolean;
}

export interface Bookmark {
  id: string;
  bookId: string;
  positionMs: number;
  title: string;
  kind: BookmarkKind;
  createdAt: number;
}

export type HistoryEventKind =
  | "played"
  | "paused"
  | "seeked"
  | "sleep_on"
  | "sleep_ended"
  | "bookmark";

export interface HistoryEvent {
  id: string;
  bookId: string;
  kind: HistoryEventKind;
  label: string;
  chapterIndex: number;
  chapterLocalMs: number;
  positionMs: number;
  timestamp: number;
}

export interface JumpBackState {
  id: number;
  fromPosMs: number;
  chapterNumber: number;
  label: string;
  createdAt: number;
}

export type SleepTimerMode =
  | { type: "off" }
  | { type: "timed"; remainingMs: number; totalMs: number }
  | { type: "end_of_chapter" };

export interface AudiobookshelfConfig {
  serverUrl: string;
  username: string;
  token: string;
  lastSyncAt: number;
}

export interface VoiceSettings {
  themeMode: ThemeMode;
  colorScheme: ThemeColorScheme;
  pureBlack: boolean;
  coverColors: boolean;
  skipAmountSec: number;
  autoRewindSec: number;
  sleepFadeOut: boolean;
  defaultSleepMinutes: number;
  layoutMode: LayoutMode;
  groupMode: GroupMode;
  showHiddenBooks: boolean;
  masterVolume: number; // 0..1
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface M3Palette {
  surface: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  onSurface: string;
  onSurfaceVariant: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  tertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;
  outline: string;
  outlineVariant: string;
}

export interface StarSpec {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
}

export interface PersistedVoiceState {
  books: Book[];
  bookmarks: Bookmark[];
  history: HistoryEvent[];
  folders: string[];
  activeBookId: string | null;
  settings: VoiceSettings;
  weeklyMinutes: number[]; // Mon..Sun
  audiobookshelf: AudiobookshelfConfig | null;
}

export interface VoiceDesktopAPI {
  isElectron: boolean;
  setTitleBarColors: (colors: { backgroundColor: string; symbolColor: string }) => Promise<void>;
  loadState: () => Promise<PersistedVoiceState | null>;
  saveState: (state: PersistedVoiceState) => Promise<boolean>;
  pickFolder: () => Promise<string | null>;
  pickAudioFiles: () => Promise<Book[]>;
  scanFolder: (folderPath: string) => Promise<Book[]>;
  importDroppedPaths: (paths: string[]) => Promise<Book[]>;
  getPathForFile: (file: File) => string;
  openExternal: (url: string) => Promise<void>;
  absLogin: (creds: { serverUrl: string; username: string; password: string }) => Promise<{
    serverUrl: string;
    token: string;
    username: string;
  }>;
  absFetchBooks: (conn: { serverUrl: string; token: string }) => Promise<Book[]>;
}

declare global {
  interface Window {
    voiceDesktop?: VoiceDesktopAPI;
  }
}
