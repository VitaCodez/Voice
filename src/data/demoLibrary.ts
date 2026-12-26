import type { Book, Bookmark, HistoryEvent, PersistedVoiceState, VoiceSettings } from "../types";

function makeChapters(
  bookId: string,
  names: string[],
  totalAudioMs: number,
  fileUrl: string,
) {
  const per = Math.floor(totalAudioMs / names.length);
  return names.map((name, idx) => ({
    id: `${bookId}-ch-${idx}`,
    name,
    startMs: idx * per,
    durationMs: idx === names.length - 1 ? totalAudioMs - idx * per : per,
    fileUrl,
    fileOffsetMs: idx * per,
  }));
}

export const DEFAULT_SETTINGS: VoiceSettings = {
  themeMode: "FollowSystem",
  colorScheme: "VoiceBlue",
  pureBlack: false,
  coverColors: true,
  skipAmountSec: 20,
  autoRewindSec: 5,
  sleepFadeOut: true,
  defaultSleepMinutes: 30,
  layoutMode: "List",
  groupMode: "Books",
  showHiddenBooks: false,
  masterVolume: 0.85,
  folderSyncEnabled: true,
};

export function createInitialDemoState(): PersistedVoiceState {
  const now = Date.now();
  const hour = 3600 * 1000;
  const day = 24 * hour;

  // 4-minute real playable demo mp3 files divided into multi-chapter stories
  const echoesChapters = makeChapters(
    "demo-echoes",
    [
      "Prologue · Orbit",
      "The Listening Array",
      "Static on the Line",
      "Orbital Drift",
      "Kepler-186f",
      "Night Watch",
      "Cold Telemetry",
      "Mira",
      "Subspace Echo",
      "Glass Horizon",
      "Interference",
      "The Signal",
      "Silent Relay",
      "Static",
      "Starlight Drift",
      "Epilogue",
    ],
    240_000,
    "./demo-audio/echoes.mp3",
  );

  const horizonChapters = makeChapters(
    "demo-horizon",
    [
      "The Brass Compass",
      "Ridge at Dawn",
      "Old Maps",
      "Mist over the Pass",
      "Stone Cairns",
      "Valley of Winds",
      "The Cartographer's Note",
      "The Compass Turns",
      "Highland Crossing",
      "Timberline",
      "Lanterns in the Fog",
      "The Far Summit",
    ],
    240_000,
    "./demo-audio/horizon.mp3",
  );

  const bookshopChapters = makeChapters(
    "demo-bookshop",
    [
      "Autumn on Maple Street",
      "The Bell Above the Door",
      "Dust and Cedarwood",
      "A Letter Inside Chapter Four",
      "Rainy Afternoon Tea",
      "The Upstairs Alcove",
      "First Editions",
      "Lantern Light",
      "Winter Inventory",
      "The Last Shelf",
    ],
    240_000,
    "./demo-audio/bookshop.mp3",
  );

  const books: Book[] = [
    {
      id: "demo-echoes",
      title: "Echoes of Tomorrow",
      author: "Daniel Hartwell",
      series: "The Signal Saga 1",
      coverUrl: "./covers/echoes.webp",
      durationMs: 240_000,
      positionMs: 172_800, // 72%
      playbackSpeed: 1.0,
      skipSilence: false,
      gainDb: 0,
      chapters: echoesChapters,
      source: "demo",
      addedAt: now - 14 * day,
      lastPlayedAt: now - 1 * hour,
      hidden: false,
    },
    {
      id: "demo-bookshop",
      title: "The Bookshop on Maple Street",
      author: "Lena Morgan",
      series: null,
      coverUrl: "./covers/bookshop.webp",
      durationMs: 240_000,
      positionMs: 122_400, // 51%
      playbackSpeed: 1.1,
      skipSilence: false,
      gainDb: 0,
      chapters: bookshopChapters,
      source: "demo",
      addedAt: now - 10 * day,
      lastPlayedAt: now - 5 * hour,
      hidden: false,
    },
    {
      id: "demo-horizon",
      title: "Beyond the Horizon",
      author: "Alexander Reeves",
      series: "Wayfarer Chronicles 1",
      coverUrl: "./covers/horizon.webp",
      durationMs: 240_000,
      positionMs: 91_200, // 38%
      playbackSpeed: 1.0,
      skipSilence: false,
      gainDb: 0,
      chapters: horizonChapters,
      source: "demo",
      addedAt: now - 8 * day,
      lastPlayedAt: now - 18 * hour,
      hidden: false,
    },
    {
      id: "demo-signal-2",
      title: "Interference",
      author: "Daniel Hartwell",
      series: "The Signal Saga 2",
      coverUrl: "./covers/echoes.webp",
      durationMs: 240_000,
      positionMs: 0, // Not started
      playbackSpeed: 1.0,
      skipSilence: false,
      gainDb: 0,
      chapters: makeChapters(
        "demo-signal-2",
        ["Before the Quiet", "Deep Relay", "The Second Pulse", "Dark Side of Callisto", "Open Channel"],
        240_000,
        "./demo-audio/echoes.mp3",
      ),
      source: "demo",
      addedAt: now - 3 * day,
      lastPlayedAt: 0,
      hidden: false,
    },
    {
      id: "demo-compass-0",
      title: "The Cartographer's Lantern",
      author: "Alexander Reeves",
      series: "Wayfarer Chronicles 0",
      coverUrl: "./covers/horizon.webp",
      durationMs: 240_000,
      positionMs: 240_000, // Completed
      playbackSpeed: 1.0,
      skipSilence: false,
      gainDb: 0,
      chapters: makeChapters(
        "demo-compass-0",
        ["Prologue", "Old Ink", "North Star", "Epilogue"],
        240_000,
        "./demo-audio/horizon.mp3",
      ),
      source: "demo",
      addedAt: now - 30 * day,
      lastPlayedAt: now - 12 * day,
      hidden: false,
    },
  ];

  const bookmarks: Bookmark[] = [
    {
      id: "bm-1",
      bookId: "demo-echoes",
      positionMs: 36_000,
      title: "The first signal",
      kind: "Favorite",
      createdAt: now - 6 * day,
    },
    {
      id: "bm-2",
      bookId: "demo-echoes",
      positionMs: 110_400,
      title: "Mira's theory",
      kind: "Quote",
      createdAt: now - 3 * day,
    },
    {
      id: "bm-3",
      bookId: "demo-echoes",
      positionMs: 156_000,
      title: "The hidden message",
      kind: "Revisit",
      createdAt: now - 1 * day,
    },
    {
      id: "bm-4",
      bookId: "demo-echoes",
      positionMs: 199_200,
      title: "Return to this later",
      kind: "Note",
      createdAt: now - 2 * hour,
    },
    {
      id: "bm-5",
      bookId: "demo-horizon",
      positionMs: 84_000,
      title: "Sunrise over the ridge",
      kind: "Favorite",
      createdAt: now - 2 * day,
    },
  ];

  const history: HistoryEvent[] = [
    {
      id: "hist-1",
      bookId: "demo-echoes",
      kind: "paused",
      label: "Paused · Desktop",
      chapterIndex: 11,
      chapterLocalMs: 7800,
      positionMs: 172_800,
      timestamp: now - 35 * 60 * 1000,
    },
    {
      id: "hist-2",
      bookId: "demo-echoes",
      kind: "played",
      label: "Played · Desktop",
      chapterIndex: 11,
      chapterLocalMs: 2100,
      positionMs: 167_100,
      timestamp: now - 65 * 60 * 1000,
    },
    {
      id: "hist-3",
      bookId: "demo-echoes",
      kind: "sleep_ended",
      label: "Sleep timer ended",
      chapterIndex: 10,
      chapterLocalMs: 11_400,
      positionMs: 161_400,
      timestamp: now - 14 * hour,
    },
    {
      id: "hist-4",
      bookId: "demo-echoes",
      kind: "sleep_on",
      label: "Sleep timer on (30 min)",
      chapterIndex: 10,
      chapterLocalMs: 2_000,
      positionMs: 152_000,
      timestamp: now - 14.5 * hour,
    },
    {
      id: "hist-5",
      bookId: "demo-echoes",
      kind: "played",
      label: "Played · Desktop",
      chapterIndex: 9,
      chapterLocalMs: 4_500,
      positionMs: 139_500,
      timestamp: now - 15 * hour,
    },
  ];

  return {
    books,
    bookmarks,
    history,
    folders: [],
    activeBookId: "demo-echoes",
    settings: DEFAULT_SETTINGS,
    weeklyMinutes: [42, 65, 38, 84, 55, 112, 68],
    audiobookshelf: null,
  };
}
