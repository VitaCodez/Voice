import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Folder,
  FolderPlus,
  RefreshCw,
  Server,
  Trash2,
  Upload,
} from "lucide-react";
import { AuroraBackground } from "../components/AuroraBackground";
import { PATH_COOKIE_9, ShapedIcon } from "../components/ExpressiveShapes";
import type { AudiobookshelfConfig, M3Palette } from "../types";

interface FoldersSourcesViewProps {
  folders: string[];
  audiobookshelf: AudiobookshelfConfig | null;
  scanning: boolean;
  palette: M3Palette;
  dark: boolean;
  pureBlack: boolean;
  onAddFolder: () => void;
  onImportFiles: () => void;
  onRescanFolder: (folder: string) => void;
  onRemoveFolder: (folder: string) => void;
  onAbsConnect: (serverUrl: string, username: string, password: string) => Promise<void>;
  onAbsSync: () => Promise<void>;
  onAbsDisconnect: () => void;
}

/**
 * Local Folders manager + faithful desktop recreation of Voice Screenshot 8
 * ("Works with Audiobookshelf" starry hero card with server login & sync).
 */
export const FoldersSourcesView: React.FC<FoldersSourcesViewProps> = ({
  folders,
  audiobookshelf,
  scanning,
  palette,
  dark,
  pureBlack,
  onAddFolder,
  onImportFiles,
  onRescanFolder,
  onRemoveFolder,
  onAbsConnect,
  onAbsSync,
  onAbsDisconnect,
}) => {
  const [serverUrl, setServerUrl] = useState(audiobookshelf?.serverUrl ?? "");
  const [username, setUsername] = useState(audiobookshelf?.username ?? "");
  const [password, setPassword] = useState("");
  const [absBusy, setAbsBusy] = useState(false);
  const [absError, setAbsError] = useState<string | null>(null);

  const handleAbsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAbsError(null);
    setAbsBusy(true);
    try {
      await onAbsConnect(serverUrl, username, password);
      setPassword("");
    } catch (err) {
      setAbsError(err instanceof Error ? err.message : "Could not connect to server");
    } finally {
      setAbsBusy(false);
    }
  };

  return (
    <div className="sources-page">
      <header className="settings-header">
        <h1 className="book-serif settings-title">Folders &amp; Sources</h1>
        <p className="settings-subtitle">
          Pick a folder once — Voice scans chapters, embedded covers, and remembers your place in every book.
        </p>
      </header>

      <div className="sources-grid">
        {/* Local Audiobook Folders */}
        <section className="settings-island">
          <div className="sources-card-head">
            <div>
              <h2 className="book-serif island-title" style={{ marginBottom: 4 }}>
                Local folders
              </h2>
              <p className="listening-block-sub" style={{ margin: 0 }}>
                Supports M4B, MP3, M4A, OGG, Opus, FLAC &amp; WAV via ffprobe/ffmpeg
              </p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="tonal-btn" onClick={onImportFiles}>
                <Upload size={15} /> Import files
              </button>
              <button type="button" className="primary-btn" onClick={onAddFolder}>
                <FolderPlus size={15} /> Add folder
              </button>
            </div>
          </div>

          {folders.length === 0 ? (
            <div className="drop-hint-box" onClick={onAddFolder}>
              <Folder size={28} />
              <strong>No local folders added yet</strong>
              <span>
                Click to pick a folder on your PC, or drag and drop audiobook folders &amp; files directly onto Voice.
              </span>
            </div>
          ) : (
            <div className="folder-list">
              {folders.map((folder) => (
                <div key={folder} className="folder-row">
                  <div className="folder-icon-wrap">
                    <Folder size={19} />
                  </div>
                  <div className="folder-path" title={folder}>
                    {folder}
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={scanning}
                    onClick={() => onRescanFolder(folder)}
                    title="Rescan folder"
                  >
                    <RefreshCw size={16} className={scanning ? "spin" : ""} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onRemoveFolder(folder)}
                    title="Remove folder"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Audiobookshelf Hero Card (matches Screenshot 8!) */}
        <section className="abs-hero-card">
          <AuroraBackground
            palette={palette}
            dark={dark}
            pureBlack={pureBlack}
            running={true}
            showStars={true}
            className="abs-aurora-bg"
          />
          <div className="abs-hero-content">
            <ShapedIcon
              shapePath={PATH_COOKIE_9}
              size={84}
              containerColor="var(--m3-primary-container)"
              contentColor="var(--m3-on-primary-container)"
            >
              <Server size={34} />
            </ShapedIcon>

            <h2 className="book-serif abs-title">Connect Audiobookshelf</h2>
            <p className="abs-desc">
              Listen to the books on your own server. Voice keeps your place in step with your other devices.
            </p>

            {audiobookshelf ? (
              <div className="abs-connected-box">
                <div className="abs-connected-row">
                  <CheckCircle2 size={18} style={{ color: "var(--m3-primary)" }} />
                  <div>
                    <strong>{audiobookshelf.serverUrl}</strong>
                    <span>Signed in as {audiobookshelf.username}</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={absBusy}
                    onClick={async () => {
                      setAbsBusy(true);
                      try {
                        await onAbsSync();
                      } finally {
                        setAbsBusy(false);
                      }
                    }}
                  >
                    <RefreshCw size={15} className={absBusy ? "spin" : ""} /> Sync library
                  </button>
                  <button type="button" className="tonal-btn" onClick={onAbsDisconnect}>
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <form className="abs-form" onSubmit={handleAbsSubmit}>
                <label className="field-label">
                  <span>Server address</span>
                  <input
                    type="text"
                    className="m3-input"
                    placeholder="audiobooks.example.com"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    required
                  />
                </label>
                <div className="abs-creds-row">
                  <label className="field-label">
                    <span>Username</span>
                    <input
                      type="text"
                      className="m3-input"
                      placeholder="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field-label">
                    <span>Password</span>
                    <input
                      type="password"
                      className="m3-input"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </label>
                </div>
                {absError && <div className="abs-error">{absError}</div>}
                <button type="submit" className="primary-btn abs-submit" disabled={absBusy}>
                  <span>{absBusy ? "Connecting..." : "Continue"}</span>
                  <ArrowRight size={17} />
                </button>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
