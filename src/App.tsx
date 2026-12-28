import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bookmark as BookmarkIcon,
  BookOpen,
  FolderOpen,
  FolderPlus,
  Headphones,
  LayoutGrid,
  Library,
  List,
  Moon,
  PanelRight,
  Search,
  Settings,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { VoiceAudioEngine } from "./audio/player";
import {
  VoiceEngine,
  extractCoverSeedFromUrl,
  formatTime,
} from "./core/engine";
import { WindowControls } from "./components/WindowControls";
import { createInitialDemoState, DEFAULT_SETTINGS } from "./data/demoLibrary";
import { DesktopBridge } from "./desktop/bridge";
import {
  AudioOptionsModal,
  EditBookModal,
  SaveBookmarkModal,
  SleepTimerModal,
  SpeedModal,
} from "./components/Popovers";
import { BookmarksHistoryView } from "./views/BookmarksHistoryView";
import { BottomPlayerBar } from "./views/BottomPlayerBar";
import { FoldersSourcesView } from "./views/FoldersSourcesView";
import { LibraryView } from "./views/LibraryView";
import { NowPlayingView } from "./views/NowPlayingView";
import { RightPanel } from "./views/RightPanel";
import { SettingsView } from "./views/SettingsView";
import { StatsView } from "./views/StatsView";
import type {
  AudiobookshelfConfig,
  Book,
  Bookmark,
  BookmarkKind,
  GoogleDriveAuth,
  GroupMode,
  HistoryEvent,
  HistoryEventKind,
  JumpBackState,
  M3Palette,
  NavTab,
  PersistedVoiceState,
  RgbColor,
  RightPanelTab,
  SleepTimerMode,
  VoiceSettings,
} from "./types";

const STORAGE_KEY = "voice-desktop-state-v1";
const THEME_BOOT_KEY = "voice-theme-boot";

function loadBootSettings(fallback: VoiceSettings): VoiceSettings {
  try {
    const raw = localStorage.getItem(THEME_BOOT_KEY);
    if (!raw) return fallback;
    const boot = JSON.parse(raw);
    return {
      ...fallback,
      themeMode: boot.themeMode ?? fallback.themeMode,
      colorScheme: boot.colorScheme ?? fallback.colorScheme,
      pureBlack: typeof boot.pureBlack === "boolean" ? boot.pureBlack : fallback.pureBlack,
      coverColors: typeof boot.coverColors === "boolean" ? boot.coverColors : fallback.coverColors,
    };
  } catch {
    return fallback;
  }
}

function useSystemDark(): boolean {
  const [sysDark, setSysDark] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const handler = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return sysDark;
}

function applyPaletteToRoot(p: M3Palette) {
  const r = document.documentElement.style;
  r.setProperty("--m3-surface", p.surface);
  r.setProperty("--m3-surface-container", p.surfaceContainer);
  r.setProperty("--m3-surface-container-high", p.surfaceContainerHigh);
  r.setProperty("--m3-surface-container-highest", p.surfaceContainerHighest);
  r.setProperty("--m3-on-surface", p.onSurface);
  r.setProperty("--m3-on-surface-variant", p.onSurfaceVariant);
  r.setProperty("--m3-primary", p.primary);
  r.setProperty("--m3-on-primary", p.onPrimary);
  r.setProperty("--m3-primary-container", p.primaryContainer);
  r.setProperty("--m3-on-primary-container", p.onPrimaryContainer);
  r.setProperty("--m3-secondary", p.secondary);
  r.setProperty("--m3-secondary-container", p.secondaryContainer);
  r.setProperty("--m3-on-secondary-container", p.onSecondaryContainer);
  r.setProperty("--m3-tertiary", p.tertiary);
  r.setProperty("--m3-tertiary-container", p.tertiaryContainer);
  r.setProperty("--m3-on-tertiary-container", p.onTertiaryContainer);
  r.setProperty("--m3-outline", p.outline);
  r.setProperty("--m3-outline-variant", p.outlineVariant);
}

export const App: React.FC = () => {
  const initial = useMemo(() => createInitialDemoState(), []);
  const [books, setBooks] = useState<Book[]>(initial.books);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(initial.bookmarks);
  const [deletedBookmarks, setDeletedBookmarks] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<HistoryEvent[]>(initial.history);
  const [folders, setFolders] = useState<string[]>(initial.folders);
  const [activeBookId, setActiveBookId] = useState<string | null>(initial.activeBookId);
  const [settings, setSettings] = useState<VoiceSettings>(() => loadBootSettings(initial.settings));
  const [weeklyMinutes, setWeeklyMinutes] = useState<number[]>(initial.weeklyMinutes);
  const [audiobookshelf, setAudiobookshelf] = useState<AudiobookshelfConfig | null>(
    initial.audiobookshelf,
  );
  const [gdriveAuth, setGdriveAuth] = useState<GoogleDriveAuth | null>(null);
  const [deviceId, setDeviceId] = useState<string>("desktop");
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [navTab, setNavTab] = useState<NavTab>("library");
  const [searchQuery, setSearchQuery] = useState("");
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>("chapters");
  const [playing, setPlaying] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [skippingSilenceNow, setSkippingSilenceNow] = useState(false);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerMode>({ type: "off" });
  const [jumpBack, setJumpBack] = useState<JumpBackState | null>(null);
  const [scanning, setScanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [showAudioModal, setShowAudioModal] = useState(false);
  const [showSaveBmModal, setShowSaveBmModal] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);

  // Cover dominant seed colors (extracted natively in Rust)
  const [coverSeeds, setCoverSeeds] = useState<Record<string, RgbColor>>({});

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastPausedAtRef = useRef<number>(0);
  const sleepTimerRef = useRef<SleepTimerMode>(sleepTimer);
  sleepTimerRef.current = sleepTimer;
  const booksRef = useRef<Book[]>(books);
  booksRef.current = books;
  const bookmarksRef = useRef<Bookmark[]>(bookmarks);
  bookmarksRef.current = bookmarks;
  const deletedBookmarksRef = useRef<Record<string, number>>(deletedBookmarks);
  deletedBookmarksRef.current = deletedBookmarks;
  const foldersRef = useRef<string[]>(folders);
  foldersRef.current = folders;
  const gdriveAuthRef = useRef<GoogleDriveAuth | null>(gdriveAuth);
  gdriveAuthRef.current = gdriveAuth;
  const deviceIdRef = useRef<string>(deviceId);
  deviceIdRef.current = deviceId;
  const activeBookIdRef = useRef<string | null>(activeBookId);
  activeBookIdRef.current = activeBookId;
  const settingsRef = useRef<VoiceSettings>(settings);
  settingsRef.current = settings;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  // Load persisted state from native Tauri backend or localStorage
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let saved: PersistedVoiceState | null = null;
        if (DesktopBridge.isDesktop()) {
          const [loadedState, devId, gdStatus] = await Promise.all([
            DesktopBridge.loadState(),
            DesktopBridge.getDeviceId().catch(() => "desktop"),
            DesktopBridge.gdriveGetStatus().catch(() => null),
          ]);
          saved = loadedState;
          if (!cancelled) {
            setDeviceId(devId);
            setGdriveAuth(gdStatus);
          }
        } else {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) saved = JSON.parse(raw);
        }
        if (!cancelled && saved && Array.isArray(saved.books) && saved.books.length > 0) {
          setBooks(saved.books);
          setBookmarks(Array.isArray(saved.bookmarks) ? saved.bookmarks : []);
          setDeletedBookmarks(saved.deletedBookmarks ?? {});
          setHistory(Array.isArray(saved.history) ? saved.history : []);
          setFolders(Array.isArray(saved.folders) ? saved.folders : []);
          setActiveBookId(saved.activeBookId ?? saved.books[0]?.id ?? null);
          setSettings({ ...DEFAULT_SETTINGS, ...(saved.settings ?? {}) });
          if (Array.isArray(saved.weeklyMinutes) && saved.weeklyMinutes.length === 7) {
            setWeeklyMinutes(saved.weeklyMinutes);
          }
          setAudiobookshelf(saved.audiobookshelf ?? null);
        }
      } catch {}
      if (!cancelled) setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Save state debounced
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      const payload: PersistedVoiceState = {
        books,
        bookmarks,
        deletedBookmarks,
        history,
        folders,
        activeBookId,
        settings,
        weeklyMinutes,
        audiobookshelf,
      };
      if (DesktopBridge.isDesktop()) {
        DesktopBridge.saveState(payload).catch(() => {});
      } else {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        } catch {}
      }
    }, 600);
    return () => clearTimeout(t);
  }, [hydrated, books, bookmarks, deletedBookmarks, history, folders, activeBookId, settings, weeklyMinutes, audiobookshelf]);

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId) ?? books[0] ?? null,
    [books, activeBookId],
  );

  // Extract cover seed colors for active + hero covers (preferring native Rust seeds on Book)
  const heroCandidate = useMemo(() => {
    const currents = books.filter(
      (b) => !b.hidden && VoiceEngine.classifyCategory(b.positionMs, b.durationMs) === "Current",
    );
    const active = currents.find((b) => b.id === activeBookId);
    if (active) return active;
    if (currents.length === 0) return null;
    return VoiceEngine.sortByScoreDesc(currents, (b) => Math.floor(b.lastPlayedAt / 1000))[0] ?? null;
  }, [books, activeBookId]);

  useEffect(() => {
    const targets = [activeBook, heroCandidate].filter((b): b is Book => Boolean(b?.coverUrl));
    for (const b of targets) {
      const url = b.coverUrl!;
      if (coverSeeds[url]) continue;
      if (b.coverSeed) {
        setCoverSeeds((prev) => (prev[url] ? prev : { ...prev, [url]: b.coverSeed! }));
        continue;
      }
      extractCoverSeedFromUrl(url).then((seed) => {
        if (seed) {
          setCoverSeeds((prev) => (prev[url] ? prev : { ...prev, [url]: seed }));
        }
      });
    }
  }, [activeBook, heroCandidate, coverSeeds]);

  // Resolve Theme Mode + Material 3 Palettes
  const sysDark = useSystemDark();
  const baseDark =
    settings.themeMode === "Dark" || (settings.themeMode === "FollowSystem" && sysDark);
  const sleepActive = VoiceEngine.isSleepActive(sleepTimer);

  const appPalette = useMemo(
    () => VoiceEngine.deriveSchemePalette(settings.colorScheme, baseDark, settings.pureBlack),
    [settings.colorScheme, baseDark, settings.pureBlack],
  );

  const playerDark = baseDark || sleepActive;

  const activeCoverPalette = useMemo(() => {
    if (settings.coverColors && activeBook?.coverUrl && coverSeeds[activeBook.coverUrl]) {
      return VoiceEngine.deriveCoverPalette(
        coverSeeds[activeBook.coverUrl],
        playerDark,
        settings.pureBlack,
      );
    }
    return VoiceEngine.deriveSchemePalette(settings.colorScheme, playerDark, settings.pureBlack);
  }, [
    settings.coverColors,
    settings.colorScheme,
    settings.pureBlack,
    activeBook?.coverUrl,
    coverSeeds,
    playerDark,
  ]);

  const heroPalette = useMemo(() => {
    if (settings.coverColors && heroCandidate?.coverUrl && coverSeeds[heroCandidate.coverUrl]) {
      return VoiceEngine.deriveCoverPalette(
        coverSeeds[heroCandidate.coverUrl],
        baseDark,
        false,
      );
    }
    return appPalette;
  }, [settings.coverColors, heroCandidate?.coverUrl, coverSeeds, baseDark, appPalette]);

  // Apply root Material 3 CSS variables synchronously BEFORE browser paint (zero white flash!)
  const activeRootPalette =
    navTab === "player" || navTab === "bookmarks" ? activeCoverPalette : appPalette;
  const effectiveDark = (navTab === "player" && sleepActive) || baseDark;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("theme-switching");
    applyPaletteToRoot(activeRootPalette);
    root.style.backgroundColor = activeRootPalette.surface;
    root.dataset.theme = effectiveDark ? "dark" : "light";
    root.style.colorScheme = effectiveDark ? "dark" : "light";
    // Flush styles atomically in a single frame while transitions are suppressed
    void root.offsetHeight;
    const raf = requestAnimationFrame(() => {
      root.classList.remove("theme-switching");
    });

    // Keep native Win32/WebView2 backing surface synchronized with current theme surface
    DesktopBridge.setWindowBackground(activeRootPalette.surface).catch(() => {});

    // Persist fast-boot theme snapshot for instant, flicker-free next startup
    try {
      localStorage.setItem(
        THEME_BOOT_KEY,
        JSON.stringify({
          themeMode: settings.themeMode,
          colorScheme: settings.colorScheme,
          pureBlack: settings.pureBlack,
          coverColors: settings.coverColors,
          lightPalette: VoiceEngine.deriveSchemePalette(settings.colorScheme, false, false),
          darkPalette: VoiceEngine.deriveSchemePalette(
            settings.colorScheme,
            true,
            settings.pureBlack,
          ),
        }),
      );
    } catch {}

    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove("theme-switching");
    };
  }, [
    activeRootPalette,
    effectiveDark,
    settings.themeMode,
    settings.colorScheme,
    settings.pureBlack,
    settings.coverColors,
  ]);

  // Reveal the native window only after persisted state + exact saved theme have painted
  const windowRevealedRef = useRef(false);
  useEffect(() => {
    if (!hydrated || windowRevealedRef.current) return;
    windowRevealedRef.current = true;
    const raf1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        DesktopBridge.showWindow().catch(() => {});
      });
    });
    return () => cancelAnimationFrame(raf1);
  }, [hydrated]);

  // History helper
  const pushHistory = useCallback(
    (book: Book, kind: HistoryEventKind, label: string, posMs: number) => {
      const ch = VoiceEngine.chapterAtPos(book.chapters, posMs);
      const ev: HistoryEvent = {
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        bookId: book.id,
        kind,
        label,
        chapterIndex: ch.index,
        chapterLocalMs: ch.localMs,
        positionMs: posMs,
        timestamp: Date.now(),
      };
      setHistory((prev) => [ev, ...prev].slice(0, 200));
    },
    [],
  );

  // Audio Engine Instance
  const audioRef = useRef<VoiceAudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new VoiceAudioEngine({
      onPositionUpdate: (bookId, positionMs) => {
        setBooks((prev) =>
          prev.map((b) =>
            b.id === bookId
              ? { ...b, positionMs: VoiceEngine.clampPos(positionMs, b.durationMs) }
              : b,
          ),
        );
      },
      onChapterEnded: (bookId) => {
        if (sleepTimerRef.current.type === "end_of_chapter") {
          audioRef.current?.pause();
          setSleepTimer({ type: "off" });
          const b = booksRef.current.find((x) => x.id === bookId);
          if (b) pushHistory(b, "sleep_ended", "Sleep timer ended (end of chapter)", b.positionMs);
          showToast("Sleep timer paused at end of chapter");
        }
      },
      onBookEnded: (bookId) => {
        setPlaying(false);
        const b = booksRef.current.find((x) => x.id === bookId);
        if (b) pushHistory(b, "paused", "Finished book", b.durationMs);
      },
      onAudioLevel: (lvl, skipping) => {
        setAudioLevel(lvl);
        setSkippingSilenceNow(skipping);
      },
      onPlayingChange: (isPlay) => {
        setPlaying(isPlay);
      },
    });
  }

  useEffect(() => {
    const engine = audioRef.current;
    return () => engine?.dispose();
  }, []);

  useEffect(() => {
    audioRef.current?.setMasterVolume(settings.masterVolume);
  }, [settings.masterVolume]);

  // Sleep Timer 250ms tick with final-30s fade-out curve
  useEffect(() => {
    if (!playing || sleepTimer.type !== "timed") {
      audioRef.current?.setSleepFade(1.0);
      return;
    }
    const id = setInterval(() => {
      setSleepTimer((prev) => {
        if (prev.type !== "timed") return prev;
        const next = VoiceEngine.tickSleepTimer(prev, 250);
        if (next.type === "off") {
          audioRef.current?.pause();
          audioRef.current?.setSleepFade(1.0);
          const b = booksRef.current.find((x) => x.id === activeBookIdRef.current);
          if (b) pushHistory(b, "sleep_ended", "Sleep timer ended", b.positionMs);
          showToast("Sleep timer ended");
          return next;
        }
        if (next.type === "timed" && settingsRef.current.sleepFadeOut) {
          audioRef.current?.setSleepFade(VoiceEngine.sleepFadeGain(next.remainingMs));
        } else {
          audioRef.current?.setSleepFade(1.0);
        }
        return next;
      });
    }, 250);
    return () => clearInterval(id);
  }, [playing, sleepTimer.type, pushHistory, showToast]);

  // Track listening minutes into weekly stats while playing
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const jsDay = new Date().getDay(); // 0=Sun..6=Sat -> Mon=0..Sun=6
      const idx = jsDay === 0 ? 6 : jsDay - 1;
      setWeeklyMinutes((prev) => prev.map((v, i) => (i === idx ? v + 1 : v)));
    }, 60_000);
    return () => clearInterval(id);
  }, [playing]);

  // Expire JumpBack pill after 12 seconds
  useEffect(() => {
    if (!jumpBack) return;
    const t = setTimeout(() => setJumpBack(null), 12_000);
    return () => clearTimeout(t);
  }, [jumpBack]);

  // --- Native Rust Cross-Device `.voice/sync-<device>.json` Sync (Local Folders & Google Drive) ---

  const syncAllSources = useCallback(
    async (silent = false) => {
      if (!DesktopBridge.isDesktop()) return;
      setSyncing(true);
      try {
        const merged = await DesktopBridge.syncAllSources({
          books: booksRef.current,
          bookmarks: bookmarksRef.current,
          deletedBookmarks: deletedBookmarksRef.current,
          folders: foldersRef.current,
          folderSyncEnabled: settingsRef.current.folderSyncEnabled,
          gdriveFolderId: gdriveAuthRef.current?.folderId ?? null,
        });

        if (merged.updatedBooksCount > 0 || merged.updatedBookmarksCount > 0) {
          setBooks(merged.books);
          setBookmarks(merged.bookmarks);
          setDeletedBookmarks(merged.deletedBookmarks);
        }
        setLastSyncAt(Date.now());
        if (!silent) {
          if (merged.updatedBooksCount > 0 || merged.updatedBookmarksCount > 0) {
            showToast(
              `Synced ${merged.updatedBooksCount} book${merged.updatedBooksCount === 1 ? "" : "s"} & ${merged.updatedBookmarksCount} bookmark${merged.updatedBookmarksCount === 1 ? "" : "s"}`,
            );
          } else {
            showToast("Progress and bookmarks are up to date");
          }
        }
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : "Sync failed");
        }
      } finally {
        setSyncing(false);
      }
    },
    [showToast],
  );

  // Sync automatically once on startup after hydration
  const didStartupSyncRef = useRef(false);
  useEffect(() => {
    if (!hydrated || didStartupSyncRef.current) return;
    didStartupSyncRef.current = true;
    if (folders.length > 0 || gdriveAuth?.folderId) {
      syncAllSources(true);
    }
  }, [hydrated, folders.length, gdriveAuth?.folderId, syncAllSources]);

  // --- Playback Actions ---

  const togglePlayForBook = useCallback(
    (targetBook: Book) => {
      const engine = audioRef.current!;
      const isSame = activeBook?.id === targetBook.id;
      if (isSame && playing) {
        lastPausedAtRef.current = Date.now();
        engine.pause();
        pushHistory(targetBook, "paused", "Paused · Desktop", targetBook.positionMs);
        setTimeout(() => syncAllSources(true), 400);
        return;
      }

      // Apply Voice's proven smart auto-rewind on resume!
      let startPos = targetBook.positionMs;
      if (startPos >= targetBook.durationMs) {
        startPos = 0;
      } else if (isSame && lastPausedAtRef.current > 0 && settings.autoRewindSec > 0) {
        const pausedSecs = Math.floor((Date.now() - lastPausedAtRef.current) / 1000);
        startPos = VoiceEngine.autoRewind(
          startPos,
          pausedSecs,
          20,
          settings.autoRewindSec * 1000,
        );
      }

      const updated: Book = {
        ...targetBook,
        positionMs: VoiceEngine.clampPos(startPos, targetBook.durationMs),
        lastPlayedAt: Date.now(),
      };
      setActiveBookId(updated.id);
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      engine.loadBook(updated, true);
      pushHistory(updated, "played", "Played · Desktop", updated.positionMs);
    },
    [activeBook?.id, playing, settings.autoRewindSec, pushHistory],
  );

  const seekBookGlobal = useCallback(
    (book: Book, targetMs: number, recordJumpBack = true) => {
      const clamped = VoiceEngine.clampPos(targetMs, book.durationMs);
      if (recordJumpBack && Math.abs(clamped - book.positionMs) >= 4000) {
        const oldCh = VoiceEngine.chapterAtPos(book.chapters, book.positionMs);
        setJumpBack({
          id: Date.now(),
          fromPosMs: book.positionMs,
          chapterNumber: oldCh.index + 1,
          label: formatTime(oldCh.localMs),
          createdAt: Date.now(),
        });
      }
      const updated = { ...book, positionMs: clamped, lastPlayedAt: Date.now() };
      setBooks((prev) => prev.map((b) => (b.id === book.id ? updated : b)));
      audioRef.current?.seekBookPosition(updated, clamped);
    },
    [],
  );

  const handleRewind = useCallback(() => {
    if (!activeBook) return;
    const next = VoiceEngine.rewind(activeBook.positionMs, settings.skipAmountSec * 1000);
    seekBookGlobal(activeBook, next, false);
  }, [activeBook, settings.skipAmountSec, seekBookGlobal]);

  const handleFastForward = useCallback(() => {
    if (!activeBook) return;
    const next = VoiceEngine.fastForward(
      activeBook.positionMs,
      activeBook.durationMs,
      settings.skipAmountSec * 1000,
    );
    seekBookGlobal(activeBook, next, false);
  }, [activeBook, settings.skipAmountSec, seekBookGlobal]);

  const handleSeekChapterLocal = useCallback(
    (localMs: number) => {
      if (!activeBook) return;
      const chPos = VoiceEngine.chapterAtPos(activeBook.chapters, activeBook.positionMs);
      const ch = activeBook.chapters[chPos.index];
      if (!ch) return;
      seekBookGlobal(activeBook, ch.startMs + localMs, true);
    },
    [activeBook, seekBookGlobal],
  );

  const handleSelectChapter = useCallback(
    (idx: number) => {
      if (!activeBook) return;
      const ch = activeBook.chapters[idx];
      if (!ch) return;
      seekBookGlobal(activeBook, ch.startMs, true);
    },
    [activeBook, seekBookGlobal],
  );

  const handlePrevChapter = useCallback(() => {
    if (!activeBook) return;
    const chPos = VoiceEngine.chapterAtPos(activeBook.chapters, activeBook.positionMs);
    const curCh = activeBook.chapters[chPos.index];
    const prevCh = activeBook.chapters[Math.max(0, chPos.index - 1)];
    if (!curCh || !prevCh) return;
    const target = VoiceEngine.prevChapterTarget(chPos.localMs, curCh.startMs, prevCh.startMs);
    seekBookGlobal(activeBook, target, true);
  }, [activeBook, seekBookGlobal]);

  const handleNextChapter = useCallback(() => {
    if (!activeBook) return;
    const chPos = VoiceEngine.chapterAtPos(activeBook.chapters, activeBook.positionMs);
    const nextCh = activeBook.chapters[Math.min(activeBook.chapters.length - 1, chPos.index + 1)];
    if (!nextCh) return;
    seekBookGlobal(activeBook, nextCh.startMs, true);
  }, [activeBook, seekBookGlobal]);

  const handleJumpBack = useCallback(() => {
    if (!activeBook || !jumpBack) return;
    const target = jumpBack.fromPosMs;
    setJumpBack(null);
    seekBookGlobal(activeBook, target, false);
  }, [activeBook, jumpBack, seekBookGlobal]);

  const updateActiveBook = useCallback(
    (patch: Partial<Book>) => {
      if (!activeBook) return;
      setBooks((prev) =>
        prev.map((b) => (b.id === activeBook.id ? { ...b, ...patch } : b)),
      );
      if (patch.playbackSpeed !== undefined) {
        audioRef.current?.setSpeed(patch.playbackSpeed);
      }
      if (patch.skipSilence !== undefined) {
        audioRef.current?.setSkipSilence(patch.skipSilence);
      }
      if (patch.gainDb !== undefined) {
        audioRef.current?.setGainDb(patch.gainDb);
      }
    },
    [activeBook],
  );

  const handleSaveBookmark = useCallback(
    (title: string, kind: BookmarkKind) => {
      if (!activeBook) return;
      const safePos = VoiceEngine.clampBookmarkPos(
        activeBook.positionMs,
        activeBook.durationMs,
        kind,
      );
      const now = Date.now();
      const bmId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `bm-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const bm: Bookmark = {
        id: bmId,
        bookId: activeBook.id,
        positionMs: safePos,
        title,
        kind,
        createdAt: now,
        changedAt: now,
      };
      setBookmarks((prev) => [...prev, bm]);
      setDeletedBookmarks((prev) => {
        if (!(bmId in prev)) return prev;
        const copy = { ...prev };
        delete copy[bmId];
        return copy;
      });
      pushHistory(activeBook, "bookmark", `Saved bookmark · ${title}`, safePos);
      showToast(`Saved “${title}”`);
      setTimeout(() => syncAllSources(true), 400);
    },
    [activeBook, pushHistory, showToast, syncAllSources],
  );

  // --- Folder / File / Audiobookshelf Importers ---

  const mergeImportedBooks = useCallback(
    (incoming: Book[]) => {
      if (incoming.length === 0) {
        showToast("No supported audiobook files found");
        return;
      }
      setBooks((prev) => {
        const byId = new Map(prev.map((b) => [b.id, b]));
        for (const item of incoming) {
          const existing = byId.get(item.id);
          if (existing) {
            byId.set(item.id, {
              ...item,
              positionMs: existing.positionMs,
              lastPlayedAt: existing.lastPlayedAt,
              playbackSpeed: existing.playbackSpeed,
              skipSilence: existing.skipSilence,
              gainDb: existing.gainDb,
              hidden: existing.hidden,
            });
          } else {
            byId.set(item.id, item);
          }
        }
        return [...byId.values()];
      });
      showToast(`Imported ${incoming.length} ${incoming.length === 1 ? "audiobook" : "audiobooks"}`);
    },
    [showToast],
  );

  const handleAddFolder = useCallback(async () => {
    if (!DesktopBridge.isDesktop()) {
      showToast("Folder picker requires the native Voice Desktop app");
      return;
    }
    const folder = await DesktopBridge.pickFolder();
    if (!folder) return;
    setFolders((prev) => (prev.includes(folder) ? prev : [...prev, folder]));
    setScanning(true);
    try {
      const found = await DesktopBridge.scanFolder(folder);
      mergeImportedBooks(found);
      setTimeout(() => syncAllSources(true), 500);
    } finally {
      setScanning(false);
    }
  }, [mergeImportedBooks, showToast, syncAllSources]);

  const handleImportFiles = useCallback(async () => {
    if (!DesktopBridge.isDesktop()) {
      showToast("File import requires the native Voice Desktop app");
      return;
    }
    setScanning(true);
    try {
      const found = await DesktopBridge.pickAudioFiles();
      if (found.length > 0) mergeImportedBooks(found);
    } finally {
      setScanning(false);
    }
  }, [mergeImportedBooks, showToast]);

  const handleRescanFolder = useCallback(
    async (folder: string) => {
      if (!DesktopBridge.isDesktop()) return;
      setScanning(true);
      try {
        const found = await DesktopBridge.scanFolder(folder);
        mergeImportedBooks(found);
        setTimeout(() => syncAllSources(true), 500);
      } finally {
        setScanning(false);
      }
    },
    [mergeImportedBooks, syncAllSources],
  );

  const handleRemoveFolder = useCallback((folder: string) => {
    setFolders((prev) => prev.filter((f) => f !== folder));
    setBooks((prev) => prev.filter((b) => b.folderPath !== folder));
  }, []);

  // --- Google Drive Cloud Handlers ---

  const handleGDriveConnect = useCallback(
    async (clientId: string, clientSecret: string) => {
      const auth = await DesktopBridge.gdriveConnect({ clientId, clientSecret });
      setGdriveAuth(auth);
      showToast(`Connected Google Drive (${auth.email})`);
    },
    [showToast],
  );

  const handleGDriveSelectFolder = useCallback(
    async (folderId: string, folderName: string) => {
      setScanning(true);
      try {
        const found = await DesktopBridge.gdriveScanFolder(folderId, folderName);
        setGdriveAuth((prev) => (prev ? { ...prev, folderId, folderName } : prev));
        // Replace previous Google Drive books while preserving positions by book id
        setBooks((prev) => {
          const nonDrive = prev.filter((b) => b.source !== "gdrive");
          const prevById = new Map(prev.map((b) => [b.id, b]));
          const merged = found.map((item) => {
            const old = prevById.get(item.id);
            return old
              ? {
                  ...item,
                  positionMs: old.positionMs,
                  lastPlayedAt: old.lastPlayedAt,
                  playbackSpeed: old.playbackSpeed,
                  skipSilence: old.skipSilence,
                  gainDb: old.gainDb,
                  hidden: old.hidden,
                }
              : item;
          });
          return [...nonDrive, ...merged];
        });
        showToast(
          `Loaded ${found.length} ${found.length === 1 ? "book" : "books"} from Google Drive`,
        );
        setTimeout(() => syncAllSources(true), 600);
      } finally {
        setScanning(false);
      }
    },
    [showToast, syncAllSources],
  );

  const handleGDriveSync = useCallback(async () => {
    const gd = gdriveAuthRef.current;
    if (!gd?.folderId) return;
    await handleGDriveSelectFolder(gd.folderId, gd.folderName || "Google Drive");
    await syncAllSources(false);
  }, [handleGDriveSelectFolder, syncAllSources]);

  const handleGDriveDisconnect = useCallback(async () => {
    await DesktopBridge.gdriveDisconnect();
    setGdriveAuth(null);
    setBooks((prev) => prev.filter((b) => b.source !== "gdrive"));
    showToast("Disconnected from Google Drive");
  }, [showToast]);

  const handleDownloadDriveBook = useCallback(
    async (book: Book) => {
      const ids = book.chapters
        .map((c) => c.remoteFileId)
        .filter((x): x is string => Boolean(x));
      if (ids.length === 0) return;
      await DesktopBridge.gdriveDownloadBook(ids);
      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, downloaded: true } : b)),
      );
      showToast(`Downloaded “${book.title}” for offline listening`);
    },
    [showToast],
  );

  const handleAbsConnect = useCallback(
    async (serverUrl: string, username: string, password: string) => {
      if (!DesktopBridge.isDesktop()) {
        throw new Error("Audiobookshelf requires the native Voice Desktop app");
      }
      const auth = await DesktopBridge.absLogin({ serverUrl, username, password });
      const cfg: AudiobookshelfConfig = { ...auth, lastSyncAt: Date.now() };
      setAudiobookshelf(cfg);
      const remoteBooks = await DesktopBridge.absFetchBooks(auth);
      mergeImportedBooks(remoteBooks);
    },
    [mergeImportedBooks],
  );

  const handleAbsSync = useCallback(async () => {
    if (!DesktopBridge.isDesktop() || !audiobookshelf) return;
    const remoteBooks = await DesktopBridge.absFetchBooks({
      serverUrl: audiobookshelf.serverUrl,
      token: audiobookshelf.token,
    });
    setAudiobookshelf((prev) => (prev ? { ...prev, lastSyncAt: Date.now() } : prev));
    mergeImportedBooks(remoteBooks);
  }, [audiobookshelf, mergeImportedBooks]);

  // Native Tauri 2 drag-and-drop for folders & audiobook files
  useEffect(() => {
    let cleanup = () => {};
    DesktopBridge.subscribeDragDrop({
      onEnter: () => setDragOver(true),
      onLeave: () => setDragOver(false),
      onDrop: async (paths) => {
        if (!paths || paths.length === 0) return;
        setScanning(true);
        try {
          const found = await DesktopBridge.importDroppedPaths(paths);
          mergeImportedBooks(found);
        } finally {
          setScanning(false);
        }
      },
    }).then((unlisten) => {
      cleanup = unlisten;
    });
    return () => cleanup();
  }, [mergeImportedBooks]);

  // Desktop Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setNavTab("library");
        setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (e.key === "Escape") {
        if (showSleepModal || showSpeedModal || showAudioModal || showSaveBmModal || editingBook) {
          setShowSleepModal(false);
          setShowSpeedModal(false);
          setShowAudioModal(false);
          setShowSaveBmModal(false);
          setEditingBook(null);
          return;
        }
        if (navTab === "player") setNavTab("library");
        return;
      }

      if (inInput) return;

      if (e.code === "Space" && activeBook) {
        e.preventDefault();
        togglePlayForBook(activeBook);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (e.shiftKey) handlePrevChapter();
        else handleRewind();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (e.shiftKey) handleNextChapter();
        else handleFastForward();
      } else if (e.key === "[" && activeBook) {
        const next = VoiceEngine.clampSpeed(activeBook.playbackSpeed - 0.1);
        updateActiveBook({ playbackSpeed: next });
        showToast(`Speed ${next.toFixed(2)}×`);
      } else if (e.key === "]" && activeBook) {
        const next = VoiceEngine.clampSpeed(activeBook.playbackSpeed + 0.1);
        updateActiveBook({ playbackSpeed: next });
        showToast(`Speed ${next.toFixed(2)}×`);
      } else if (e.key.toLowerCase() === "b" && activeBook) {
        e.preventDefault();
        setShowSaveBmModal(true);
      } else if (e.key.toLowerCase() === "s" && activeBook) {
        e.preventDefault();
        setShowSleepModal(true);
      } else if (e.key.toLowerCase() === "f" && activeBook) {
        e.preventDefault();
        setNavTab((t) => (t === "player" ? "library" : "player"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeBook,
    navTab,
    showSleepModal,
    showSpeedModal,
    showAudioModal,
    showSaveBmModal,
    editingBook,
    togglePlayForBook,
    handlePrevChapter,
    handleNextChapter,
    handleRewind,
    handleFastForward,
    updateActiveBook,
    showToast,
  ]);

  // Windows Hardware Media Keys (MediaSession)
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.setActionHandler("play", () => activeBook && togglePlayForBook(activeBook));
    navigator.mediaSession.setActionHandler("pause", () => activeBook && togglePlayForBook(activeBook));
    navigator.mediaSession.setActionHandler("seekbackward", handleRewind);
    navigator.mediaSession.setActionHandler("seekforward", handleFastForward);
    navigator.mediaSession.setActionHandler("previoustrack", handlePrevChapter);
    navigator.mediaSession.setActionHandler("nexttrack", handleNextChapter);
  }, [activeBook, togglePlayForBook, handleRewind, handleFastForward, handlePrevChapter, handleNextChapter]);

  // Sidebar "Currently reading" shelf
  const sidebarCurrentBooks = useMemo(
    () =>
      VoiceEngine.sortByScoreDesc(
        books.filter(
          (b) => !b.hidden && VoiceEngine.classifyCategory(b.positionMs, b.durationMs) === "Current",
        ),
        (b) => Math.floor(b.lastPlayedAt / 1000),
      ).slice(0, 6),
    [books],
  );

  const activeChPos = activeBook
    ? VoiceEngine.chapterAtPos(activeBook.chapters, activeBook.positionMs)
    : null;
  const activeChName =
    activeBook && activeChPos
      ? activeBook.chapters[activeChPos.index]?.name ?? `Chapter ${activeChPos.index + 1}`
      : "";

  const isImmersivePlayer = navTab === "player" && activeBook !== null;

  return (
    <div
      className={`voice-shell ${isImmersivePlayer ? "is-immersive" : ""}`}
      onDragOver={(e) => e.preventDefault()}
    >
      {/* Frameless Native Tauri Window Drag Strip & Controls */}
      <div className="titlebar-drag-strip" data-tauri-drag-region />
      <WindowControls />

      <div className="voice-body">
        {/* Left Navigation Sidebar (Spotify-style desktop adaptation of Voice!) */}
        <aside className="voice-sidebar">
          <div className="sidebar-brand" onClick={() => setNavTab("library")}>
            <img src="./logo.svg" alt="Voice" className="brand-logo" />
            <div>
              <div className="book-serif brand-name">Voice</div>
            </div>
          </div>

          <nav className="sidebar-nav">
            <button
              type="button"
              className={`nav-item ${navTab === "library" ? "is-active" : ""}`}
              onClick={() => setNavTab("library")}
            >
              <Library size={19} />
              <span>Library</span>
            </button>
            <button
              type="button"
              className={`nav-item ${navTab === "player" ? "is-active" : ""}`}
              onClick={() => activeBook && setNavTab("player")}
              disabled={!activeBook}
            >
              <Headphones size={19} />
              <span>Now Playing</span>
              {playing && <span className="nav-live-dot" />}
            </button>
            <button
              type="button"
              className={`nav-item ${navTab === "bookmarks" ? "is-active" : ""}`}
              onClick={() => setNavTab("bookmarks")}
            >
              <BookmarkIcon size={19} />
              <span>Bookmarks &amp; History</span>
            </button>
            <button
              type="button"
              className={`nav-item ${navTab === "sources" ? "is-active" : ""}`}
              onClick={() => setNavTab("sources")}
            >
              <FolderOpen size={19} />
              <span>Folders &amp; Cloud</span>
            </button>
            <button
              type="button"
              className={`nav-item ${navTab === "stats" ? "is-active" : ""}`}
              onClick={() => setNavTab("stats")}
            >
              <BarChart3 size={19} />
              <span>Listening</span>
            </button>
            <button
              type="button"
              className={`nav-item ${navTab === "settings" ? "is-active" : ""}`}
              onClick={() => setNavTab("settings")}
            >
              <Settings size={19} />
              <span>Settings</span>
            </button>
          </nav>

          {/* Spotify-style Quick "In Progress" Shelf */}
          <div className="sidebar-shelf">
            <div className="sidebar-shelf-head">
              <span>Currently reading</span>
              <span className="tnum">{sidebarCurrentBooks.length}</span>
            </div>
            <div className="sidebar-shelf-list">
              {sidebarCurrentBooks.map((b) => {
                const pct = Math.round(VoiceEngine.progressPermille(b.positionMs, b.durationMs) / 10);
                const isSel = b.id === activeBook?.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`shelf-book-btn ${isSel ? "is-active" : ""}`}
                    onClick={() => {
                      setActiveBookId(b.id);
                      if (activeBook?.id !== b.id) {
                        audioRef.current?.loadBook(b, false);
                      }
                      setNavTab("player");
                    }}
                  >
                    <div className="shelf-thumb">
                      {b.coverUrl ? <img src={b.coverUrl} alt={b.title} /> : <BookOpen size={15} />}
                    </div>
                    <div className="shelf-meta">
                      <div className="book-serif shelf-title">{b.title}</div>
                      <div className="shelf-bar-row">
                        <div className="shelf-bar">
                          <span style={{ width: `${pct}%` }} />
                        </div>
                        <span className="tnum">{pct}%</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sidebar-footer">
            <button type="button" className="sidebar-add-btn" onClick={handleAddFolder}>
              <FolderPlus size={16} />
              <span>Add audiobook folder</span>
            </button>
          </div>
        </aside>

        {/* Center Main Content Area */}
        <main className="voice-main">
          {!isImmersivePlayer && (
            <div className="top-utility-bar" data-tauri-drag-region>
              {/* Voice Signature Pill Search Bar */}
              <div className="search-pill">
                <Search size={17} className="search-icon" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (navTab !== "library") setNavTab("library");
                  }}
                  placeholder="Search your library"
                  className="search-input"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <kbd className="search-kbd">Ctrl K</kbd>
                )}
              </div>

              <div className="top-utility-actions">
                {navTab === "library" && (
                  <>
                    <div className="group-pills">
                      {(["Books", "Series", "Authors"] as GroupMode[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          className={`group-pill ${settings.groupMode === g ? "is-active" : ""}`}
                          onClick={() => setSettings((s) => ({ ...s, groupMode: g }))}
                        >
                          {g}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          layoutMode: s.layoutMode === "List" ? "Grid" : "List",
                        }))
                      }
                      title={settings.layoutMode === "List" ? "Switch to Grid view" : "Switch to List view"}
                    >
                      {settings.layoutMode === "List" ? <LayoutGrid size={18} /> : <List size={18} />}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  className="icon-btn"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      themeMode: baseDark ? "Light" : "Dark",
                    }))
                  }
                  title={baseDark ? "Switch to Light theme" : "Switch to Dark theme"}
                >
                  {baseDark ? <Sun size={18} /> : <Moon size={18} />}
                </button>

                <button
                  type="button"
                  className={`icon-btn ${rightPanelOpen ? "is-tinted" : ""}`}
                  onClick={() => setRightPanelOpen((v) => !v)}
                  title="Toggle Chapters & Bookmarks panel"
                >
                  <PanelRight size={18} />
                </button>
              </div>
            </div>
          )}

          <div className={`voice-content-scroll ${isImmersivePlayer ? "is-player" : ""}`}>
            {navTab === "library" && (
              <LibraryView
                books={books}
                activeBookId={activeBook?.id ?? null}
                playing={playing}
                audioLevel={audioLevel}
                searchQuery={searchQuery}
                layoutMode={settings.layoutMode}
                groupMode={settings.groupMode}
                showHidden={settings.showHiddenBooks}
                weeklyMinutes={weeklyMinutes}
                heroPalette={heroPalette}
                dark={baseDark}
                onOpenBook={(id) => {
                  const target = books.find((b) => b.id === id);
                  if (!target) return;
                  setActiveBookId(id);
                  if (activeBook?.id !== id) {
                    audioRef.current?.loadBook(target, false);
                  }
                  setNavTab("player");
                }}
                onPlayBook={(id) => {
                  const target = books.find((b) => b.id === id);
                  if (target) togglePlayForBook(target);
                }}
                onEditBook={(b) => setEditingBook(b)}
                onAddFolder={handleAddFolder}
                onImportFiles={handleImportFiles}
                onOpenStats={() => setNavTab("stats")}
                onToggleShowHidden={() =>
                  setSettings((s) => ({ ...s, showHiddenBooks: !s.showHiddenBooks }))
                }
                onAuthorFilter={(author) => setSearchQuery(author)}
              />
            )}

            {isImmersivePlayer && activeBook && (
              <NowPlayingView
                book={activeBook}
                bookmarks={bookmarks}
                playing={playing}
                skippingSilenceNow={skippingSilenceNow}
                skipAmountSec={settings.skipAmountSec}
                sleepTimer={sleepTimer}
                jumpBack={jumpBack}
                palette={activeCoverPalette}
                dark={playerDark}
                pureBlack={settings.pureBlack}
                onBackToLibrary={() => setNavTab("library")}
                onTogglePlay={() => togglePlayForBook(activeBook)}
                onRewind={handleRewind}
                onFastForward={handleFastForward}
                onSeekChapterLocal={handleSeekChapterLocal}
                onSelectChapter={handleSelectChapter}
                onPrevChapter={handlePrevChapter}
                onNextChapter={handleNextChapter}
                onJumpBack={handleJumpBack}
                onOpenSleepTimer={() => setShowSleepModal(true)}
                onOpenSpeed={() => setShowSpeedModal(true)}
                onOpenBookmarks={() => setNavTab("bookmarks")}
                onQuickSaveBookmark={() => setShowSaveBmModal(true)}
                onToggleSkipSilence={() => {
                  const next = !activeBook.skipSilence;
                  updateActiveBook({ skipSilence: next });
                  showToast(next ? "Skip silence enabled" : "Skip silence disabled");
                }}
                onOpenAudioOptions={() => setShowAudioModal(true)}
                onOpenChaptersDrawer={() => {
                  setRightPanelTab("chapters");
                  setRightPanelOpen((v) => !v);
                }}
                onOpenBookActions={() => setEditingBook(activeBook)}
                onAuthorClick={(author) => {
                  setSearchQuery(author);
                  setNavTab("library");
                }}
              />
            )}

            {navTab === "bookmarks" && (
              <BookmarksHistoryView
                book={activeBook}
                bookmarks={bookmarks}
                history={history}
                playing={playing}
                onJumpToPosition={(posMs) => {
                  if (!activeBook) return;
                  seekBookGlobal(activeBook, posMs, true);
                  setNavTab("player");
                }}
                onOpenSaveBookmark={() => setShowSaveBmModal(true)}
                onDeleteBookmark={(id) => {
                  setBookmarks((prev) => prev.filter((b) => b.id !== id));
                  setDeletedBookmarks((prev) => ({ ...prev, [id]: Date.now() }));
                  setTimeout(() => syncAllSources(true), 400);
                }}
              />
            )}

            {navTab === "sources" && (
              <FoldersSourcesView
                folders={folders}
                folderSyncEnabled={settings.folderSyncEnabled}
                gdriveAuth={gdriveAuth}
                audiobookshelf={audiobookshelf}
                scanning={scanning}
                syncing={syncing}
                lastSyncAt={lastSyncAt}
                palette={appPalette}
                dark={baseDark}
                pureBlack={settings.pureBlack}
                onAddFolder={handleAddFolder}
                onImportFiles={handleImportFiles}
                onRescanFolder={handleRescanFolder}
                onRemoveFolder={handleRemoveFolder}
                onToggleFolderSync={() =>
                  setSettings((s) => ({ ...s, folderSyncEnabled: !s.folderSyncEnabled }))
                }
                onSyncAllNow={() => syncAllSources(false)}
                onGDriveConnect={handleGDriveConnect}
                onGDriveSelectFolder={handleGDriveSelectFolder}
                onGDriveSync={handleGDriveSync}
                onGDriveDisconnect={handleGDriveDisconnect}
                onAbsConnect={handleAbsConnect}
                onAbsSync={handleAbsSync}
                onAbsDisconnect={() => {
                  setAudiobookshelf(null);
                  setBooks((prev) => prev.filter((b) => b.source !== "audiobookshelf"));
                  showToast("Disconnected from Audiobookshelf");
                }}
              />
            )}

            {navTab === "stats" && (
              <StatsView
                books={books}
                weeklyMinutes={weeklyMinutes}
                onOpenBook={(id) => {
                  setActiveBookId(id);
                  setNavTab("player");
                }}
              />
            )}

            {navTab === "settings" && (
              <SettingsView
                settings={settings}
                dark={baseDark}
                onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
              />
            )}
          </div>
        </main>

        {/* Spotify-Desktop-style Collapsible Right Panel (Chapters / Bookmarks / History) */}
        {rightPanelOpen && activeBook && (
          <RightPanel
            book={activeBook}
            bookmarks={bookmarks}
            history={history}
            playing={playing}
            audioLevel={audioLevel}
            tab={rightPanelTab}
            onTabChange={setRightPanelTab}
            onSelectChapter={handleSelectChapter}
            onJumpToPosition={(posMs) => seekBookGlobal(activeBook, posMs, true)}
            onOpenSaveBookmark={() => setShowSaveBmModal(true)}
            onClose={() => setRightPanelOpen(false)}
          />
        )}
      </div>

      {/* Persistent Spotify-style Bottom Now-Playing Bar (hidden only in Full Immersive Aurora Player) */}
      {!isImmersivePlayer && activeBook && (
        <BottomPlayerBar
          book={activeBook}
          playing={playing}
          skipAmountSec={settings.skipAmountSec}
          sleepTimer={sleepTimer}
          masterVolume={settings.masterVolume}
          rightPanelOpen={rightPanelOpen}
          palette={appPalette}
          onExpandPlayer={() => setNavTab("player")}
          onTogglePlay={() => togglePlayForBook(activeBook)}
          onRewind={handleRewind}
          onFastForward={handleFastForward}
          onSeekChapterLocal={handleSeekChapterLocal}
          onOpenSleepTimer={() => setShowSleepModal(true)}
          onOpenSpeed={() => setShowSpeedModal(true)}
          onQuickSaveBookmark={() => setShowSaveBmModal(true)}
          onToggleSkipSilence={() => {
            const next = !activeBook.skipSilence;
            updateActiveBook({ skipSilence: next });
            showToast(next ? "Skip silence enabled" : "Skip silence disabled");
          }}
          onVolumeChange={(v) => setSettings((s) => ({ ...s, masterVolume: v }))}
          onOpenAudioOptions={() => setShowAudioModal(true)}
          onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
        />
      )}

      {/* Drag & Drop Overlay */}
      {dragOver && (
        <div className="drop-overlay">
          <div className="drop-overlay-card">
            <Upload size={42} />
            <h2 className="book-serif">Drop audiobooks to add to Voice</h2>
            <p>Supports folders and M4B, MP3, M4A, OGG, Opus, FLAC &amp; WAV files</p>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && <div className="voice-toast">{toast}</div>}

      {/* Expressive Sheets / Modals */}
      {showSleepModal && activeBook && (
        <SleepTimerModal
          mode={sleepTimer}
          fadeOut={settings.sleepFadeOut}
          onSelectMinutes={(mins) => {
            const ms = mins * 60 * 1000;
            setSleepTimer({ type: "timed", remainingMs: ms, totalMs: ms });
            pushHistory(activeBook, "sleep_on", `Sleep timer on (${mins} min)`, activeBook.positionMs);
            showToast(`Sleep timer set for ${mins} minutes`);
          }}
          onSelectEndOfChapter={() => {
            setSleepTimer({ type: "end_of_chapter" });
            pushHistory(activeBook, "sleep_on", "Sleep timer on (end of chapter)", activeBook.positionMs);
            showToast("Sleep timer set for end of chapter");
          }}
          onExtend5={() => {
            setSleepTimer((prev) => VoiceEngine.extendSleepTimer(prev, 5 * 60 * 1000));
            showToast("Added 5 minutes to sleep timer");
          }}
          onCancel={() => {
            setSleepTimer({ type: "off" });
            audioRef.current?.setSleepFade(1.0);
            showToast("Sleep timer turned off");
          }}
          onToggleFade={() => setSettings((s) => ({ ...s, sleepFadeOut: !s.sleepFadeOut }))}
          onClose={() => setShowSleepModal(false)}
        />
      )}

      {showSpeedModal && activeBook && (
        <SpeedModal
          speed={activeBook.playbackSpeed}
          onChange={(speed) => updateActiveBook({ playbackSpeed: speed })}
          onClose={() => setShowSpeedModal(false)}
        />
      )}

      {showAudioModal && activeBook && (
        <AudioOptionsModal
          gainDb={activeBook.gainDb}
          skipSilence={activeBook.skipSilence}
          masterVolume={settings.masterVolume}
          onGainChange={(gainDb) => updateActiveBook({ gainDb })}
          onToggleSkipSilence={() => updateActiveBook({ skipSilence: !activeBook.skipSilence })}
          onVolumeChange={(masterVolume) => setSettings((s) => ({ ...s, masterVolume }))}
          onClose={() => setShowAudioModal(false)}
        />
      )}

      {showSaveBmModal && activeBook && (
        <SaveBookmarkModal
          bookTitle={activeBook.title}
          chapterName={activeChName}
          positionMs={activeBook.positionMs}
          durationMs={activeBook.durationMs}
          onSave={handleSaveBookmark}
          onClose={() => setShowSaveBmModal(false)}
        />
      )}

      {editingBook && (
        <EditBookModal
          book={editingBook}
          onSave={(updates) => {
            setBooks((prev) =>
              prev.map((b) => (b.id === editingBook.id ? { ...b, ...updates } : b)),
            );
            showToast("Updated book details");
          }}
          onDownloadOffline={
            editingBook.source === "gdrive"
              ? () => handleDownloadDriveBook(editingBook)
              : undefined
          }
          onDelete={() => {
            setBooks((prev) => prev.filter((b) => b.id !== editingBook.id));
            if (activeBookId === editingBook.id) {
              const remaining = books.filter((b) => b.id !== editingBook.id);
              setActiveBookId(remaining[0]?.id ?? null);
            }
            showToast(`Removed “${editingBook.title}”`);
          }}
          onClose={() => setEditingBook(null)}
        />
      )}
    </div>
  );
};
