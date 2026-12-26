import { VoiceEngine } from "../bend/engine";
import type {
  Book,
  Bookmark,
  BookmarkKind,
  SyncedBook,
  SyncedBookmark,
  SyncFile,
} from "../types";

/**
 * Converts a book-global position into Voice Android's `(fileIndex, positionInFileMs)` tuple.
 * For single-file M4B/MP3 audiobooks, `fileIndex = 0` and `positionInFileMs = posMs`.
 * For multi-file chapter folders, `fileIndex` is the chapter's file index and `position` is offset inside that file.
 */
function globalPosToFilePos(book: Book, globalPosMs: number): { file: number; position: number } {
  const clamped = VoiceEngine.clampPos(globalPosMs, book.durationMs);
  const chPos = VoiceEngine.chapterAtPos(book.chapters, clamped);
  const ch = book.chapters[chPos.index];
  if (!ch) return { file: 0, position: clamped };
  const fileIndex = ch.fileIndex ?? 0;
  return {
    file: fileIndex,
    position: ch.fileOffsetMs + chPos.localMs,
  };
}

/**
 * Converts a Voice Android `(fileIndex, positionInFileMs)` tuple back into global book position.
 */
function filePosToGlobalPos(book: Book, fileIndex: number, posInFileMs: number): number {
  const ch =
    book.chapters.find((c) => (c.fileIndex ?? 0) === fileIndex) ??
    book.chapters[fileIndex] ??
    book.chapters[0];
  if (!ch) return VoiceEngine.clampPos(posInFileMs, book.durationMs);
  // Single-file book (fileOffsetMs matches chapter starts) vs multi-file book (fileOffsetMs = 0)
  const sameFileChaps = book.chapters.filter((c) => (c.fileIndex ?? 0) === fileIndex);
  if (sameFileChaps.length > 1) {
    return VoiceEngine.clampPos(posInFileMs, book.durationMs);
  }
  return VoiceEngine.clampPos(ch.startMs + posInFileMs, book.durationMs);
}

function categoryToWire(posMs: number, durationMs: number): "NOT_STARTED" | "CURRENT" | "FINISHED" {
  const cat = VoiceEngine.classifyCategory(posMs, durationMs);
  if (cat === "Finished") return "FINISHED";
  if (cat === "Current") return "CURRENT";
  return "NOT_STARTED";
}

function normalizeBookmarkKind(kind: string | undefined): BookmarkKind {
  if (kind === "Favorite" || kind === "Quote" || kind === "Revisit") return kind;
  return "Note";
}

/**
 * Builds this device's Voice-compatible `SyncFile` for books belonging to `targetFolderKey`.
 */
export function buildOwnSyncFile(
  books: Book[],
  bookmarks: Bookmark[],
  deletedBookmarks: Record<string, number>,
  previousOwn: SyncFile | undefined,
  folderMatcher: (book: Book) => boolean,
): SyncFile {
  const outBooks: Record<string, SyncedBook> = { ...(previousOwn?.books ?? {}) };

  for (const book of books) {
    if (!book.syncKey || !folderMatcher(book)) continue;
    const bookBms = bookmarks.filter((bm) => bm.bookId === book.id);
    const bmMap: Record<string, SyncedBookmark> = {};
    for (const bm of bookBms) {
      const fp = globalPosToFilePos(book, bm.positionMs);
      bmMap[bm.id] = {
        file: fp.file,
        time: fp.position,
        title: bm.title,
        kind: bm.kind,
        addedAt: bm.createdAt,
        changedAt: bm.changedAt ?? bm.createdAt,
      };
    }

    const prevBook = previousOwn?.books?.[book.syncKey];
    const delMap: Record<string, number> = { ...(prevBook?.deletedBookmarks ?? {}) };
    for (const [id, ts] of Object.entries(deletedBookmarks)) {
      if (!bmMap[id]) delMap[id] = Math.max(delMap[id] ?? 0, ts);
    }

    const fp = globalPosToFilePos(book, book.positionMs);
    const hasProgress = book.lastPlayedAt > 0 || book.positionMs > 0;
    const synced: SyncedBook = {
      place: hasProgress
        ? {
            file: fp.file,
            position: fp.position,
            playedAt: book.lastPlayedAt || Date.now(),
            status: categoryToWire(book.positionMs, book.durationMs),
            speed: Math.abs(book.playbackSpeed - 1.0) > 0.01 ? book.playbackSpeed : 0,
          }
        : prevBook?.place ?? null,
      name: prevBook?.name ?? null,
      author: prevBook?.author ?? null,
      series: prevBook?.series ?? null,
      hidden: book.hidden ? { value: true, changedAt: Date.now() } : prevBook?.hidden ?? null,
      bookmarks: bmMap,
      deletedBookmarks: delMap,
    };

    if (synced.place || Object.keys(bmMap).length > 0 || Object.keys(delMap).length > 0 || synced.hidden) {
      outBooks[book.syncKey] = synced;
    }
  }

  return { books: outBooks };
}

/**
 * Merges all remote devices' `.voice/sync-*.json` files into local books & bookmarks
 * using the verified LWW merge engine.
 */
export function mergeRemoteSyncFiles(
  books: Book[],
  bookmarks: Bookmark[],
  deletedBookmarks: Record<string, number>,
  allDeviceFiles: Record<string, SyncFile>,
  ownFilename: string,
  folderMatcher: (book: Book) => boolean,
): {
  books: Book[];
  bookmarks: Bookmark[];
  deletedBookmarks: Record<string, number>;
  updatedBooksCount: number;
  updatedBookmarksCount: number;
} {
  const remoteFiles = Object.entries(allDeviceFiles)
    .filter(([fname]) => fname !== ownFilename)
    .map(([, sf]) => sf);

  if (remoteFiles.length === 0) {
    return {
      books,
      bookmarks,
      deletedBookmarks,
      updatedBooksCount: 0,
      updatedBookmarksCount: 0,
    };
  }

  let updatedBooksCount = 0;
  let updatedBookmarksCount = 0;
  const nextBookmarks = [...bookmarks];
  const nextDeleted = { ...deletedBookmarks };

  const nextBooks = books.map((book) => {
    if (!book.syncKey || !folderMatcher(book)) return book;

    const remoteEntries: SyncedBook[] = [];
    for (const rf of remoteFiles) {
      const entry = rf.books?.[book.syncKey];
      if (entry) remoteEntries.push(entry);
    }
    if (remoteEntries.length === 0) return book;

    // 1. Merge playback position across this device + all remote devices in parallel
    const localFp = globalPosToFilePos(book, book.positionMs);
    const placeCandidates = [
      {
        fileIdx: localFp.file,
        posMs: localFp.position,
        playedAt: book.lastPlayedAt,
      },
      ...remoteEntries
        .filter((e) => e.place && e.place.playedAt > 0)
        .map((e) => ({
          fileIdx: e.place!.file,
          posMs: e.place!.position,
          playedAt: e.place!.playedAt,
        })),
    ];

    const winner = VoiceEngine.mergeSyncPlacesParallel(placeCandidates);
    let updatedBook = book;

    if (winner && winner.playedAt > book.lastPlayedAt) {
      const winningRemote = remoteEntries.find((e) => e.place?.playedAt === winner.playedAt);
      let nextGlobalPos = filePosToGlobalPos(book, winner.fileIdx, winner.posMs);
      if (winningRemote?.place?.status === "FINISHED") {
        nextGlobalPos = book.durationMs;
      } else if (winningRemote?.place?.status === "NOT_STARTED") {
        nextGlobalPos = 0;
      }
      const clamped = VoiceEngine.clampSyncPlace(
        { fileIdx: winner.fileIdx, posMs: nextGlobalPos, playedAt: winner.playedAt },
        book.durationMs,
      );
      const remoteSpeed = winningRemote?.place?.speed;
      const nextSpeed =
        typeof remoteSpeed === "number" && remoteSpeed >= 0.5 && remoteSpeed <= 3.5
          ? VoiceEngine.clampSpeed(remoteSpeed)
          : updatedBook.playbackSpeed;
      updatedBook = {
        ...updatedBook,
        positionMs: clamped.posMs,
        lastPlayedAt: clamped.playedAt,
        playbackSpeed: nextSpeed,
      };
      updatedBooksCount++;
    }

    // 2. Merge custom metadata (title / author / series / hidden) by latest changedAt
    for (const remote of remoteEntries) {
      if (remote.name?.value && remote.name.changedAt > updatedBook.addedAt && remote.name.value !== updatedBook.title) {
        updatedBook = { ...updatedBook, title: remote.name.value };
      }
      if (remote.author?.value && remote.author.changedAt > updatedBook.addedAt && remote.author.value !== updatedBook.author) {
        updatedBook = { ...updatedBook, author: remote.author.value };
      }
      if (remote.series?.value && remote.series.changedAt > updatedBook.addedAt && remote.series.value !== updatedBook.series) {
        updatedBook = { ...updatedBook, series: remote.series.value };
      }
    }

    // 3. Merge bookmarks & tombstones using verified LWW conflict resolution
    const allBmIds = new Set<string>();
    const localBmById = new Map<string, Bookmark>();
    for (const bm of nextBookmarks) {
      if (bm.bookId === book.id) {
        allBmIds.add(bm.id);
        localBmById.set(bm.id, bm);
      }
    }
    for (const remote of remoteEntries) {
      for (const id of Object.keys(remote.bookmarks ?? {})) allBmIds.add(id);
      for (const id of Object.keys(remote.deletedBookmarks ?? {})) allBmIds.add(id);
    }

    for (const bmId of allBmIds) {
      const localBm = localBmById.get(bmId);
      const localTs = localBm ? (localBm.changedAt ?? localBm.createdAt) : 0;

      let bestRemoteBm: SyncedBookmark | null = null;
      let bestRemoteTs = 0;
      let bestDeletedTs = nextDeleted[bmId] ?? 0;

      for (const remote of remoteEntries) {
        const rbm = remote.bookmarks?.[bmId];
        if (rbm && rbm.changedAt > bestRemoteTs) {
          bestRemoteTs = rbm.changedAt;
          bestRemoteBm = rbm;
        }
        const delTs = remote.deletedBookmarks?.[bmId] ?? 0;
        if (delTs > bestDeletedTs) bestDeletedTs = delTs;
      }

      const decision = VoiceEngine.resolveBookmarkConflict(localTs, bestRemoteTs, bestDeletedTs);
      if (decision === "Tombstoned") {
        nextDeleted[bmId] = bestDeletedTs;
        const idx = nextBookmarks.findIndex((b) => b.id === bmId);
        if (idx >= 0) {
          nextBookmarks.splice(idx, 1);
          updatedBookmarksCount++;
        }
      } else if (decision === "TakeRemote" && bestRemoteBm) {
        delete nextDeleted[bmId];
        const globalPos = filePosToGlobalPos(updatedBook, bestRemoteBm.file, bestRemoteBm.time);
        const imported: Bookmark = {
          id: bmId,
          bookId: book.id,
          positionMs: VoiceEngine.clampPos(globalPos, updatedBook.durationMs),
          title: bestRemoteBm.title?.trim() || "Bookmark",
          kind: normalizeBookmarkKind(bestRemoteBm.kind),
          createdAt: bestRemoteBm.addedAt || Date.now(),
          changedAt: bestRemoteBm.changedAt || Date.now(),
        };
        const idx = nextBookmarks.findIndex((b) => b.id === bmId);
        if (idx >= 0) nextBookmarks[idx] = imported;
        else nextBookmarks.push(imported);
        updatedBookmarksCount++;
      }
    }

    return updatedBook;
  });

  return {
    books: nextBooks,
    bookmarks: nextBookmarks,
    deletedBookmarks: nextDeleted,
    updatedBooksCount,
    updatedBookmarksCount,
  };
}
