import React, { useState } from "react";
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  Gauge,
  Moon,
  Plus,
  Scissors,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { VoiceEngine, formatTime } from "../core/engine";
import { BookmarkBadge, bookmarkShapeInfo } from "./ExpressiveShapes";
import type { Book, BookmarkKind, SleepTimerMode } from "../types";

const ModalBackdrop: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, children }) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
      <div className="modal-head">
        <div>
          <h3 className="book-serif modal-title">{title}</h3>
          {subtitle && <p className="modal-sub">{subtitle}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </div>
  </div>
);

export const SleepTimerModal: React.FC<{
  mode: SleepTimerMode;
  fadeOut: boolean;
  onSelectMinutes: (mins: number) => void;
  onSelectEndOfChapter: () => void;
  onExtend5: () => void;
  onCancel: () => void;
  onToggleFade: () => void;
  onClose: () => void;
}> = ({
  mode,
  fadeOut,
  onSelectMinutes,
  onSelectEndOfChapter,
  onExtend5,
  onCancel,
  onToggleFade,
  onClose,
}) => {
  const [customMin, setCustomMin] = useState(25);
  const presets = [5, 10, 15, 20, 30, 45, 60, 90];

  return (
    <ModalBackdrop
      title="Sleep timer"
      subtitle="Drift off without losing your place"
      onClose={onClose}
    >
      {mode.type !== "off" && (
        <div className="sleep-active-banner">
          <div className="sleep-active-info">
            <Moon size={20} />
            <div>
              <strong>
                {mode.type === "end_of_chapter"
                  ? "Stops at end of chapter"
                  : `${formatTime(mode.remainingMs)} remaining`}
              </strong>
              <span>Night aurora &amp; twinkling stars active</span>
            </div>
          </div>
          <div className="sleep-active-actions">
            {mode.type === "timed" && (
              <button type="button" className="tonal-btn" onClick={onExtend5}>
                <Plus size={15} /> 5 min
              </button>
            )}
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                onCancel();
                onClose();
              }}
            >
              Turn off
            </button>
          </div>
        </div>
      )}

      <div className="preset-grid">
        {presets.map((m) => (
          <button
            key={m}
            type="button"
            className="preset-chip"
            onClick={() => {
              onSelectMinutes(m);
              onClose();
            }}
          >
            {m} min
          </button>
        ))}
      </div>

      <button
        type="button"
        className={`wide-option-btn ${mode.type === "end_of_chapter" ? "is-active" : ""}`}
        onClick={() => {
          onSelectEndOfChapter();
          onClose();
        }}
      >
        <Moon size={18} />
        <span>End of current chapter</span>
        {mode.type === "end_of_chapter" && <Check size={16} />}
      </button>

      <div className="custom-stepper-row">
        <span>Custom minutes</span>
        <div className="stepper-group">
          <button
            type="button"
            className="icon-btn tonal"
            onClick={() => setCustomMin((v) => Math.max(1, v - 5))}
          >
            −
          </button>
          <span className="tnum stepper-val">{customMin} min</span>
          <button
            type="button"
            className="icon-btn tonal"
            onClick={() => setCustomMin((v) => Math.min(240, v + 5))}
          >
            +
          </button>
          <button
            type="button"
            className="primary-btn compact"
            onClick={() => {
              onSelectMinutes(customMin);
              onClose();
            }}
          >
            Start
          </button>
        </div>
      </div>

      <label className="modal-switch-row">
        <div>
          <strong>Gentle fade-out</strong>
          <span>Softly lowers volume over the final 30 seconds</span>
        </div>
        <input type="checkbox" checked={fadeOut} onChange={onToggleFade} className="m3-switch" />
      </label>
    </ModalBackdrop>
  );
};

export const SpeedModal: React.FC<{
  speed: number;
  onChange: (speed: number) => void;
  onClose: () => void;
}> = ({ speed, onChange, onClose }) => {
  const presets = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

  return (
    <ModalBackdrop
      title="Playback speed"
      subtitle="Adjust narration speed from 0.5× to 3.5×"
      onClose={onClose}
    >
      <div className="big-metric">
        <Gauge size={24} />
        <span className="tnum">{speed.toFixed(2)}×</span>
      </div>
      <input
        type="range"
        min={0.5}
        max={3.5}
        step={0.05}
        value={speed}
        onChange={(e) => onChange(VoiceEngine.clampSpeed(Number(e.target.value)))}
        className="m3-slider"
      />
      <div className="slider-ticks">
        <span>0.5×</span>
        <span>1.0×</span>
        <span>2.0×</span>
        <span>3.5×</span>
      </div>
      <div className="preset-grid">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            className={`preset-chip ${Math.abs(speed - p) < 0.02 ? "is-selected" : ""}`}
            onClick={() => onChange(VoiceEngine.clampSpeed(p))}
          >
            {p.toFixed(p % 1 === 0 ? 1 : 2).replace(/0$/, "")}×
          </button>
        ))}
      </div>
    </ModalBackdrop>
  );
};

export const AudioOptionsModal: React.FC<{
  gainDb: number;
  skipSilence: boolean;
  masterVolume: number;
  onGainChange: (db: number) => void;
  onToggleSkipSilence: () => void;
  onVolumeChange: (v: number) => void;
  onClose: () => void;
}> = ({
  gainDb,
  skipSilence,
  masterVolume,
  onGainChange,
  onToggleSkipSilence,
  onVolumeChange,
  onClose,
}) => (
  <ModalBackdrop
    title="Audio & Volume Boost"
    subtitle="Boost quiet recordings or trim silent pauses"
    onClose={onClose}
  >
    <div className="audio-opt-block">
      <div className="audio-opt-head">
        <span className="audio-opt-label">
          <Volume2 size={17} /> Volume boost
        </span>
        <strong className="tnum">{gainDb === 0 ? "Off (0 dB)" : `+${gainDb} dB`}</strong>
      </div>
      <input
        type="range"
        min={0}
        max={18}
        step={1}
        value={gainDb}
        onChange={(e) => onGainChange(VoiceEngine.clampGainDb(Number(e.target.value)))}
        className="m3-slider"
      />
      <div className="slider-ticks">
        <span>0 dB</span>
        <span>+6 dB</span>
        <span>+12 dB</span>
        <span>+18 dB</span>
      </div>
    </div>

    <div className="audio-opt-block">
      <div className="audio-opt-head">
        <span className="audio-opt-label">Master desktop volume</span>
        <strong className="tnum">{Math.round(masterVolume * 100)}%</strong>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={masterVolume}
        onChange={(e) => onVolumeChange(Number(e.target.value))}
        className="m3-slider"
      />
    </div>

    <label className="modal-switch-row">
      <div>
        <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Scissors size={15} /> Skip silence
        </strong>
        <span>Speeds smoothly through silent pauses</span>
      </div>
      <input
        type="checkbox"
        checked={skipSilence}
        onChange={onToggleSkipSilence}
        className="m3-switch"
      />
    </label>
  </ModalBackdrop>
);

export const SaveBookmarkModal: React.FC<{
  bookTitle: string;
  chapterName: string;
  positionMs: number;
  durationMs: number;
  onSave: (title: string, kind: BookmarkKind) => void;
  onClose: () => void;
}> = ({ bookTitle, chapterName, positionMs, durationMs, onSave, onClose }) => {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<BookmarkKind>("Note");
  const kinds: BookmarkKind[] = ["Note", "Favorite", "Quote", "Revisit"];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(title.trim() || `${chapterName} · ${formatTime(positionMs, durationMs)}`, kind);
    onClose();
  };

  return (
    <ModalBackdrop
      title="Save this moment"
      subtitle={`${bookTitle} · ${chapterName} (${formatTime(positionMs, durationMs)})`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="modal-form">
        <div className="kind-picker-grid">
          {kinds.map((k) => {
            const info = bookmarkShapeInfo(k);
            return (
              <button
                key={k}
                type="button"
                className={`kind-picker-btn ${kind === k ? "is-selected" : ""}`}
                onClick={() => setKind(k)}
              >
                <BookmarkBadge kind={k} size={34} />
                <span>{info.label}</span>
              </button>
            );
          })}
        </div>

        <label className="field-label">
          <span>Note or quote title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Mira's theory about the signal..."
            className="m3-input"
            autoFocus
          />
        </label>

        <div className="modal-actions">
          <button type="button" className="tonal-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary-btn">
            <BookmarkPlus size={16} /> Save bookmark
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

export const EditBookModal: React.FC<{
  book: Book;
  onSave: (updates: Partial<Book>) => void;
  onDelete: () => void;
  onDownloadOffline?: () => Promise<void>;
  onClose: () => void;
}> = ({ book, onSave, onDelete, onDownloadOffline, onClose }) => {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? "");
  const [series, setSeries] = useState(book.series ?? "");
  const [downloading, setDownloading] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      title: title.trim() || book.title,
      author: author.trim() || null,
      series: series.trim() || null,
    });
    onClose();
  };

  return (
    <ModalBackdrop title="Book actions" subtitle={book.title} onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <label className="field-label">
          <span>Title</span>
          <input className="m3-input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field-label">
          <span>Author</span>
          <input className="m3-input" value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label className="field-label">
          <span>Series</span>
          <input className="m3-input" value={series} onChange={(e) => setSeries(e.target.value)} />
        </label>

        {book.source === "gdrive" && onDownloadOffline && (
          <button
            type="button"
            className={`wide-option-btn ${book.downloaded ? "is-active" : ""}`}
            disabled={downloading || Boolean(book.downloaded)}
            onClick={async () => {
              setDownloading(true);
              try {
                await onDownloadOffline();
              } finally {
                setDownloading(false);
              }
            }}
          >
            {book.downloaded ? <CheckCircle2 size={17} /> : <Download size={17} />}
            <span>
              {book.downloaded
                ? "Downloaded for offline listening"
                : downloading
                  ? "Downloading from Google Drive..."
                  : "Download for offline listening"}
            </span>
          </button>
        )}

        <div className="quick-state-row">
          <button
            type="button"
            className="tonal-btn"
            onClick={() => {
              onSave({ positionMs: 0 });
              onClose();
            }}
          >
            Mark not started
          </button>
          <button
            type="button"
            className="tonal-btn"
            onClick={() => {
              onSave({ positionMs: book.durationMs });
              onClose();
            }}
          >
            Mark completed
          </button>
          <button
            type="button"
            className="tonal-btn"
            onClick={() => {
              onSave({ hidden: !book.hidden });
              onClose();
            }}
          >
            {book.hidden ? "Unhide book" : "Hide book"}
          </button>
        </div>

        <div className="modal-actions between">
          <button
            type="button"
            className="danger-btn"
            onClick={() => {
              onDelete();
              onClose();
            }}
          >
            <Trash2 size={15} /> Remove
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="tonal-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-btn">
              Save changes
            </button>
          </div>
        </div>
      </form>
    </ModalBackdrop>
  );
};
