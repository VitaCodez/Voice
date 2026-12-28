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
  fileIndex?: number;
  remoteFileId?: string;
}

export interface Book {
  id: string;
  syncKey?: string;
  title: string;
  author: string | null;
  series: string | null;
  coverUrl: string | null;
  coverSeed?: RgbColor | null;
  durationMs: number;
  positionMs: number;
  playbackSpeed: number;
  skipSilence: boolean;
  gainDb: number;
  chapters: Chapter[];
  source: "demo" | "local" | "gdrive" | "audiobookshelf";
  folderPath?: string;
  filePath?: string;
  addedAt: number;
  lastPlayedAt: number;
  hidden: boolean;
  downloaded?: boolean;
}

export interface Bookmark {
  id: string;
  bookId: string;
  positionMs: number;
  title: string;
  kind: BookmarkKind;
  createdAt: number;
  changedAt?: number;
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

export interface GoogleDriveAuth {
  clientId: string;
  clientSecret?: string;
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
  email: string;
  displayName: string;
  folderId?: string | null;
  folderName?: string | null;
}

export interface DriveFolderItem {
  id: string;
  name: string;
}

export interface SyncedPlace {
  file: number;
  position: number;
  playedAt: number;
  status?: "CURRENT" | "NOT_STARTED" | "FINISHED" | null;
  speed?: number;
}

export interface SyncedText {
  value: string | null;
  changedAt: number;
}

export interface SyncedFlag {
  value: boolean;
  changedAt: number;
}

export interface SyncedBookmark {
  file: number;
  time: number;
  title?: string | null;
  kind: BookmarkKind;
  addedAt: number;
  changedAt: number;
}

export interface SyncedBook {
  place?: SyncedPlace | null;
  name?: SyncedText | null;
  author?: SyncedText | null;
  series?: SyncedText | null;
  part?: SyncedText | null;
  hidden?: SyncedFlag | null;
  bookmarks?: Record<string, SyncedBookmark>;
  deletedBookmarks?: Record<string, number>;
}

export interface SyncFile {
  books: Record<string, SyncedBook>;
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
  folderSyncEnabled: boolean;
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
  deletedBookmarks?: Record<string, number>;
  history: HistoryEvent[];
  folders: string[];
  activeBookId: string | null;
  settings: VoiceSettings;
  weeklyMinutes: number[]; // Mon..Sun
  audiobookshelf: AudiobookshelfConfig | null;
}
