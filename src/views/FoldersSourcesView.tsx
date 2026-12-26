import React, { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  ExternalLink,
  Folder,
  FolderPlus,
  HelpCircle,
  RefreshCw,
  Server,
  Trash2,
  Upload,
} from "lucide-react";
import { AuroraBackground } from "../components/AuroraBackground";
import { PATH_COOKIE_9, ShapedIcon } from "../components/ExpressiveShapes";
import { DesktopBridge } from "../desktop/bridge";
import type {
  AudiobookshelfConfig,
  DriveFolderItem,
  GoogleDriveAuth,
  M3Palette,
} from "../types";

interface FoldersSourcesViewProps {
  folders: string[];
  folderSyncEnabled: boolean;
  gdriveAuth: GoogleDriveAuth | null;
  audiobookshelf: AudiobookshelfConfig | null;
  scanning: boolean;
  syncing: boolean;
  lastSyncAt: number | null;
  palette: M3Palette;
  dark: boolean;
  pureBlack: boolean;
  onAddFolder: () => void;
  onImportFiles: () => void;
  onRescanFolder: (folder: string) => void;
  onRemoveFolder: (folder: string) => void;
  onToggleFolderSync: () => void;
  onSyncAllNow: () => Promise<void>;
  onGDriveConnect: (clientId: string, clientSecret: string) => Promise<void>;
  onGDriveSelectFolder: (folderId: string, folderName: string) => Promise<void>;
  onGDriveSync: () => Promise<void>;
  onGDriveDisconnect: () => Promise<void>;
  onAbsConnect: (serverUrl: string, username: string, password: string) => Promise<void>;
  onAbsSync: () => Promise<void>;
  onAbsDisconnect: () => void;
}

export const FoldersSourcesView: React.FC<FoldersSourcesViewProps> = ({
  folders,
  folderSyncEnabled,
  gdriveAuth,
  audiobookshelf,
  scanning,
  syncing,
  lastSyncAt,
  palette,
  dark,
  pureBlack,
  onAddFolder,
  onImportFiles,
  onRescanFolder,
  onRemoveFolder,
  onToggleFolderSync,
  onSyncAllNow,
  onGDriveConnect,
  onGDriveSelectFolder,
  onGDriveSync,
  onGDriveDisconnect,
  onAbsConnect,
  onAbsSync,
  onAbsDisconnect,
}) => {
  // Google Drive OAuth & folder browser state
  const [gdClientId, setGdClientId] = useState(gdriveAuth?.clientId ?? "");
  const [gdClientSecret, setGdClientSecret] = useState(gdriveAuth?.clientSecret ?? "");
  const [gdBusy, setGdBusy] = useState(false);
  const [gdError, setGdError] = useState<string | null>(null);
  const [showSetupHelp, setShowSetupHelp] = useState(false);

  const [browsingDrive, setBrowsingDrive] = useState(false);
  const [driveStack, setDriveStack] = useState<Array<{ id: string; name: string }>>([
    { id: "root", name: "My Drive" },
  ]);
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);

  // Audiobookshelf state
  const [serverUrl, setServerUrl] = useState(audiobookshelf?.serverUrl ?? "");
  const [username, setUsername] = useState(audiobookshelf?.username ?? "");
  const [password, setPassword] = useState("");
  const [absBusy, setAbsBusy] = useState(false);
  const [absError, setAbsError] = useState<string | null>(null);

  const openDriveBrowser = async (parentId = "root", stack?: Array<{ id: string; name: string }>) => {
    setBrowsingDrive(true);
    setLoadingFolders(true);
    setGdError(null);
    if (stack) setDriveStack(stack);
    try {
      const list = await DesktopBridge.gdriveListFolders(parentId);
      setDriveFolders(list);
    } catch (err) {
      setGdError(err instanceof Error ? err.message : "Could not list Google Drive folders");
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleGDriveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGdError(null);
    setGdBusy(true);
    try {
      await onGDriveConnect(gdClientId, gdClientSecret);
      await openDriveBrowser("root", [{ id: "root", name: "My Drive" }]);
    } catch (err) {
      setGdError(err instanceof Error ? err.message : "Could not sign in to Google Drive");
    } finally {
      setGdBusy(false);
    }
  };

  const handleChooseCurrentDriveFolder = async () => {
    const cur = driveStack[driveStack.length - 1];
    if (!cur) return;
    setGdBusy(true);
    setGdError(null);
    try {
      await onGDriveSelectFolder(cur.id, cur.name);
      setBrowsingDrive(false);
    } catch (err) {
      setGdError(err instanceof Error ? err.message : "Failed to scan Google Drive folder");
    } finally {
      setGdBusy(false);
    }
  };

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

  const currentDriveCrumb = driveStack[driveStack.length - 1];

  return (
    <div className="sources-page">
      <header className="sources-top-header">
        <div>
          <h1 className="book-serif settings-title">Folders &amp; Cloud Sync</h1>
          <p className="settings-subtitle">
            Stream audiobooks directly from Google Drive or sync local folders across PC and Android Voice.
          </p>
        </div>
        {(folders.length > 0 || gdriveAuth?.folderId) && (
          <button
            type="button"
            className="primary-btn"
            disabled={syncing || scanning}
            onClick={onSyncAllNow}
          >
            <RefreshCw size={15} className={syncing ? "spin" : ""} />
            <span>{syncing ? "Syncing..." : "Sync progress now"}</span>
          </button>
        )}
      </header>

      <div className="sources-grid">
        {/* Card 1: Google Drive Direct Cloud Connection */}
        <section className="abs-hero-card gdrive-hero-card">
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
              size={80}
              containerColor="var(--m3-primary-container)"
              contentColor="var(--m3-on-primary-container)"
            >
              <Cloud size={34} />
            </ShapedIcon>

            <h2 className="book-serif abs-title">Google Drive</h2>
            <p className="abs-desc">
              Read and stream your audiobooks straight from Google Drive and share playback progress and bookmarks across devices via <code>.voice</code> sync files.
            </p>

            {gdriveAuth ? (
              <div className="abs-connected-box">
                <div className="abs-connected-row">
                  <CheckCircle2 size={18} style={{ color: "var(--m3-primary)" }} />
                  <div>
                    <strong>{gdriveAuth.displayName || gdriveAuth.email}</strong>
                    <span>
                      {gdriveAuth.folderName
                        ? `Library folder: ${gdriveAuth.folderName}`
                        : "Connected · Choose an audiobook folder"}
                    </span>
                  </div>
                </div>

                {browsingDrive ? (
                  <div className="drive-browser">
                    <div className="drive-browser-head">
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={driveStack.length <= 1 || loadingFolders}
                        onClick={() => {
                          const nextStack = driveStack.slice(0, -1);
                          const parent = nextStack[nextStack.length - 1];
                          if (parent) openDriveBrowser(parent.id, nextStack);
                        }}
                        title="Up one folder"
                      >
                        <ArrowLeft size={16} />
                      </button>
                      <span className="drive-crumb">{currentDriveCrumb?.name ?? "My Drive"}</span>
                      <button
                        type="button"
                        className="primary-btn compact"
                        disabled={gdBusy}
                        onClick={handleChooseCurrentDriveFolder}
                      >
                        <Check size={14} /> {gdBusy ? "Scanning..." : "Use this folder"}
                      </button>
                    </div>

                    <div className="drive-folder-list">
                      {loadingFolders ? (
                        <div className="drive-empty">Loading folders...</div>
                      ) : driveFolders.length === 0 ? (
                        <div className="drive-empty">
                          No subfolders here — click &ldquo;Use this folder&rdquo; if your audiobooks are in this folder.
                        </div>
                      ) : (
                        driveFolders.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className="drive-folder-item"
                            onClick={() =>
                              openDriveBrowser(f.id, [...driveStack, { id: f.id, name: f.name }])
                            }
                          >
                            <Folder size={16} />
                            <span>{f.name}</span>
                            <ChevronRight size={15} style={{ opacity: 0.6 }} />
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="drive-connected-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={gdBusy || scanning}
                      onClick={() => openDriveBrowser("root", [{ id: "root", name: "My Drive" }])}
                    >
                      <Folder size={15} />
                      <span>{gdriveAuth.folderId ? "Change folder" : "Pick Drive folder"}</span>
                    </button>
                    {gdriveAuth.folderId && (
                      <button
                        type="button"
                        className="tonal-btn"
                        disabled={gdBusy || syncing}
                        onClick={async () => {
                          setGdBusy(true);
                          setGdError(null);
                          try {
                            await onGDriveSync();
                          } catch (err) {
                            setGdError(err instanceof Error ? err.message : "Sync failed");
                          } finally {
                            setGdBusy(false);
                          }
                        }}
                      >
                        <RefreshCw size={15} className={gdBusy || syncing ? "spin" : ""} /> Sync now
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        setBrowsingDrive(false);
                        onGDriveDisconnect();
                      }}
                    >
                      Disconnect
                    </button>
                  </div>
                )}

                {gdError && (
                  <div className="abs-error" style={{ marginTop: 10 }}>
                    {gdError}
                  </div>
                )}
              </div>
            ) : (
              <form className="abs-form" onSubmit={handleGDriveSubmit}>
                <label className="field-label">
                  <span>Google OAuth Desktop Client ID</span>
                  <input
                    type="text"
                    className="m3-input"
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    value={gdClientId}
                    onChange={(e) => setGdClientId(e.target.value)}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Client Secret</span>
                  <input
                    type="password"
                    className="m3-input"
                    placeholder="GOCSPX-..."
                    value={gdClientSecret}
                    onChange={(e) => setGdClientSecret(e.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className="setup-help-toggle"
                  onClick={() => setShowSetupHelp((v) => !v)}
                >
                  <HelpCircle size={14} />
                  <span>How do I create a free Google Drive Client ID?</span>
                </button>

                {showSetupHelp && (
                  <div className="setup-help-box">
                    <ol>
                      <li>Open Google Cloud Console and create a project.</li>
                      <li>Enable the <strong>Google Drive API</strong>.</li>
                      <li>
                        Go to <strong>Credentials → Create OAuth client ID → Desktop app</strong>.
                      </li>
                      <li>
                        Add your Google email under <strong>OAuth consent screen → Test users</strong>, then paste the Client ID &amp; Secret above.
                      </li>
                    </ol>
                    <button
                      type="button"
                      className="tonal-btn compact-btn"
                      onClick={() =>
                        DesktopBridge.openExternal(
                          "https://console.cloud.google.com/apis/credentials",
                        )
                      }
                    >
                      <ExternalLink size={14} /> Open Google Cloud Console
                    </button>
                  </div>
                )}

                {gdError && <div className="abs-error">{gdError}</div>}

                <button type="submit" className="primary-btn abs-submit" disabled={gdBusy}>
                  <span>{gdBusy ? "Waiting for browser sign-in..." : "Sign in with Google"}</span>
                  <ArrowRight size={17} />
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Right Column: Local Folders (works with Google Drive for Desktop / Syncthing / Android Voice!) + Audiobookshelf */}
        <div className="sources-right-col">
          <section className="settings-island">
            <div className="sources-card-head">
              <div>
                <h2 className="book-serif island-title" style={{ marginBottom: 4 }}>
                  Local &amp; synced folders
                </h2>
                <p className="listening-block-sub" style={{ margin: 0 }}>
                  Supports M4B, MP3, M4A, OGG, Opus, FLAC, and WAV. Works directly with Google Drive for Desktop, OneDrive, Dropbox, Syncthing, and Android Voice.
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

            <label className="modal-switch-row" style={{ marginBottom: 14 }}>
              <div>
                <strong>Sync progress &amp; bookmarks in folder</strong>
                <span>
                  Reads and writes <code>.voice/sync-*.json</code> inside each folder — compatible with Voice on Android
                  {lastSyncAt
                    ? ` · Last synced ${new Date(lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                    : ""}
                </span>
              </div>
              <input
                type="checkbox"
                className="m3-switch"
                checked={folderSyncEnabled}
                onChange={onToggleFolderSync}
              />
            </label>

            {folders.length === 0 ? (
              <div className="drop-hint-box" onClick={onAddFolder}>
                <Folder size={28} />
                <strong>Pick a local or cloud-synced folder</strong>
                <span>
                  Tip: If you have Google Drive for Desktop installed, pick your{" "}
                  <code>G:\My Drive\Audiobooks</code> folder for zero-setup syncing across PC and Android!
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
                      title="Rescan & sync folder"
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

          {/* Audiobookshelf Server Card */}
          <section className="settings-island">
            <div className="sources-card-head" style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <ShapedIcon
                  shapePath={PATH_COOKIE_9}
                  size={44}
                  containerColor="var(--m3-secondary-container)"
                  contentColor="var(--m3-on-secondary-container)"
                >
                  <Server size={20} />
                </ShapedIcon>
                <div>
                  <h2 className="book-serif island-title" style={{ margin: 0, fontSize: 21 }}>
                    Audiobookshelf
                  </h2>
                  <p className="listening-block-sub" style={{ margin: 0 }}>
                    Stream from your self-hosted Audiobookshelf server
                  </p>
                </div>
              </div>
            </div>

            {audiobookshelf ? (
              <div className="abs-connected-box" style={{ background: "var(--m3-surface)" }}>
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
                <button type="submit" className="tonal-btn abs-submit" disabled={absBusy}>
                  <span>{absBusy ? "Connecting..." : "Connect server"}</span>
                  <ArrowRight size={16} />
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
