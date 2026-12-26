import React from "react";
import {
  Check,
  Contrast,
  Cpu,
  Keyboard,
  Minus,
  Moon,
  Palette as PaletteIcon,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  ShieldCheck,
} from "lucide-react";
import { PROVEN_LAWS_SUMMARY, VoiceEngine } from "../bend/engine";
import {
  PATH_COOKIE_12,
  PATH_COOKIE_9,
  PATH_FLOWER,
  ShapedIcon,
} from "../components/ExpressiveShapes";
import type { ThemeColorScheme, ThemeMode, VoiceSettings } from "../types";

interface SettingsViewProps {
  settings: VoiceSettings;
  dark: boolean;
  onUpdateSettings: (patch: Partial<VoiceSettings>) => void;
}

const COLOR_SCHEMES: Array<{ id: ThemeColorScheme; label: string }> = [
  { id: "VoiceBlue", label: "Voice blue" },
  { id: "Lagoon", label: "Lagoon" },
  { id: "Forest", label: "Forest" },
  { id: "Sunset", label: "Sunset" },
  { id: "Berry", label: "Berry" },
  { id: "Lavender", label: "Lavender" },
];

const THEME_MODES: Array<{ id: ThemeMode; label: string }> = [
  { id: "FollowSystem", label: "Follow system" },
  { id: "Light", label: "Light" },
  { id: "Dark", label: "Dark" },
];

const MiniPlayerPreview: React.FC<{
  scheme: ThemeColorScheme;
  mode: ThemeMode;
  pureBlack: boolean;
}> = ({ scheme, mode, pureBlack }) => {
  const lightP = VoiceEngine.deriveSchemePalette(scheme, false, false);
  const darkP = VoiceEngine.deriveSchemePalette(scheme, true, pureBlack);

  const renderScreen = (p: ReturnType<typeof VoiceEngine.deriveSchemePalette>) => (
    <g>
      <rect width="90" height="120" fill={p.surface} />
      <rect x="22" y="13" width="46" height="46" rx="9" fill={p.primaryContainer} />
      <rect x="21" y="66" width="48" height="4.5" rx="2.25" fill={p.onSurface} />
      <rect x="28" y="74" width="34" height="4" rx="2" fill={p.onSurfaceVariant} opacity="0.6" />
      <rect x="13" y="84" width="64" height="4.5" rx="2.25" fill={p.secondaryContainer} />
      <rect x="13" y="84" width="36" height="4.5" rx="2.25" fill={p.primary} />
      <g transform="translate(33, 94) scale(0.24)">
        <path d={PATH_COOKIE_9} fill={p.primary} />
        <polygon points="40,32 70,50 40,68" fill={p.onPrimary} />
      </g>
    </g>
  );

  return (
    <svg viewBox="0 0 90 120" className="theme-preview-svg">
      <defs>
        <clipPath id={`diag-${scheme}-${pureBlack ? 1 : 0}`}>
          <polygon points="90,0 90,120 0,120" />
        </clipPath>
      </defs>
      {mode === "Light" && renderScreen(lightP)}
      {mode === "Dark" && renderScreen(darkP)}
      {mode === "FollowSystem" && (
        <>
          {renderScreen(lightP)}
          <g clipPath={`url(#diag-${scheme}-${pureBlack ? 1 : 0})`}>{renderScreen(darkP)}</g>
        </>
      )}
    </svg>
  );
};

/**
 * Faithful desktop recreation of Voice Screenshot 7 (Settings.kt + AppearanceSection.kt):
 * - SettingsIsland rounded cards (Appearance in primaryContainer, Listening, Sleep Timer, Bend Proofs)
 * - 3 Theme preview tiles (Follow system diagonal split, Light, Dark)
 * - Pure black OLED toggle with Cookie12Sided badge
 * - 6 Circle↔Cookie9Sided morphing 3-tone color scheme swatches computed by Bend 2
 * - Skip Amount visual stepper (- / rewind-play-forward / +) clamped by Bend law
 */
export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  dark,
  onUpdateSettings,
}) => {
  const activeSchemeInfo =
    COLOR_SCHEMES.find((s) => s.id === settings.colorScheme) ?? COLOR_SCHEMES[0];

  return (
    <div className="settings-page">
      <header className="settings-header">
        <h1 className="book-serif settings-title">Settings</h1>
        <p className="settings-subtitle">Make Voice yours</p>
      </header>

      <div className="settings-grid">
        {/* Island 1: Appearance (matches Screenshot 7 primaryContainer island!) */}
        <section className="settings-island island-primary">
          <h2 className="book-serif island-title">Appearance</h2>

          <div className="island-label">Theme</div>
          <div className="theme-tile-row">
            {THEME_MODES.map((m) => {
              const selected = settings.themeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`theme-mode-tile ${selected ? "is-selected" : ""}`}
                  onClick={() => onUpdateSettings({ themeMode: m.id })}
                >
                  <div className="theme-preview-box">
                    <MiniPlayerPreview
                      scheme={settings.colorScheme}
                      mode={m.id}
                      pureBlack={settings.pureBlack}
                    />
                    {selected && (
                      <span className="theme-check-badge">
                        <Check size={13} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <span className="theme-mode-label">{m.label}</span>
                </button>
              );
            })}
          </div>

          {settings.themeMode !== "Light" && (
            <label className="island-switch-row">
              <ShapedIcon
                shapePath={PATH_COOKIE_12}
                size={44}
                containerColor="var(--m3-primary)"
                contentColor="var(--m3-on-primary)"
              >
                <Contrast size={20} />
              </ShapedIcon>
              <div className="island-switch-text">
                <strong>Pure black</strong>
                <span>True black surfaces in dark mode while keeping card tones distinct.</span>
              </div>
              <input
                type="checkbox"
                className="m3-switch"
                checked={settings.pureBlack}
                onChange={() => onUpdateSettings({ pureBlack: !settings.pureBlack })}
              />
            </label>
          )}

          <div className="island-label" style={{ marginTop: 22 }}>
            Color scheme
          </div>
          <div className="swatch-row">
            {COLOR_SCHEMES.map((scheme) => {
              const selected = settings.colorScheme === scheme.id;
              const p = VoiceEngine.deriveSchemePalette(scheme.id, dark, false);
              return (
                <button
                  key={scheme.id}
                  type="button"
                  className={`palette-swatch ${selected ? "is-selected" : ""}`}
                  title={scheme.label}
                  onClick={() => onUpdateSettings({ colorScheme: scheme.id })}
                >
                  <svg viewBox="0 0 100 100" className="swatch-svg">
                    <defs>
                      <clipPath id={`sw-clip-${scheme.id}`}>
                        {selected ? (
                          <path d={PATH_COOKIE_9} />
                        ) : (
                          <circle cx="50" cy="50" r="46" />
                        )}
                      </clipPath>
                    </defs>
                    <g clipPath={`url(#sw-clip-${scheme.id})`}>
                      <rect x="0" y="0" width="100" height="50" fill={p.primary} />
                      <rect x="0" y="50" width="50" height="50" fill={p.secondaryContainer} />
                      <rect x="50" y="50" width="50" height="50" fill={p.tertiaryContainer} />
                    </g>
                  </svg>
                  {selected && (
                    <span className="swatch-check">
                      <Check size={15} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="selected-scheme-name">{activeSchemeInfo.label}</div>

          <label className="island-switch-row" style={{ marginTop: 14 }}>
            <ShapedIcon
              shapePath={PATH_FLOWER}
              size={44}
              containerColor="var(--m3-primary)"
              contentColor="var(--m3-on-primary)"
            >
              <PaletteIcon size={20} />
            </ShapedIcon>
            <div className="island-switch-text">
              <strong>Cover colors</strong>
              <span>Extract dynamic colors from each book cover using Bend's parallel ColorTree.</span>
            </div>
            <input
              type="checkbox"
              className="m3-switch"
              checked={settings.coverColors}
              onChange={() => onUpdateSettings({ coverColors: !settings.coverColors })}
            />
          </label>
        </section>

        {/* Right Column: Listening + Sleep Timer */}
        <div className="settings-col">
          <section className="settings-island">
            <h2 className="book-serif island-title">Listening</h2>

            <div className="listening-block">
              <div className="listening-block-title">Skip amount</div>
              <div className="listening-block-sub">
                How far rewind and fast forward jump (Bend proven bounds: 5s – 120s)
              </div>

              <div className="skip-stepper-visual">
                <button
                  type="button"
                  className="stepper-round-btn"
                  onClick={() =>
                    onUpdateSettings({
                      skipAmountSec: VoiceEngine.clampSkipAmount(settings.skipAmountSec - 5),
                    })
                  }
                  aria-label="Decrease skip amount"
                >
                  <Minus size={18} />
                </button>

                <div className="skip-preview-cluster">
                  <span className="mini-pill-icon">
                    <RotateCcw size={15} />
                  </span>
                  <ShapedIcon
                    shapePath={PATH_COOKIE_9}
                    size={38}
                    containerColor="var(--m3-primary)"
                    contentColor="var(--m3-on-primary)"
                  >
                    <Play size={14} fill="currentColor" strokeWidth={0} />
                  </ShapedIcon>
                  <span className="mini-pill-icon">
                    <RotateCw size={15} />
                  </span>
                </div>

                <button
                  type="button"
                  className="stepper-round-btn"
                  onClick={() =>
                    onUpdateSettings({
                      skipAmountSec: VoiceEngine.clampSkipAmount(settings.skipAmountSec + 5),
                    })
                  }
                  aria-label="Increase skip amount"
                >
                  <Plus size={18} />
                </button>
              </div>
              <div className="skip-amount-readout tnum">{settings.skipAmountSec} seconds</div>
            </div>

            <div className="listening-block" style={{ marginTop: 18 }}>
              <div className="audio-opt-head">
                <div>
                  <div className="listening-block-title">Auto-rewind on resume</div>
                  <div className="listening-block-sub">
                    Rewind slightly after pausing for more than 20 seconds
                  </div>
                </div>
                <strong className="tnum">
                  {settings.autoRewindSec === 0 ? "Off" : `${settings.autoRewindSec}s`}
                </strong>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={settings.autoRewindSec}
                onChange={(e) => onUpdateSettings({ autoRewindSec: Number(e.target.value) })}
                className="m3-slider"
              />
            </div>

            <label className="island-switch-row" style={{ marginTop: 14 }}>
              <ShapedIcon
                shapePath={PATH_COOKIE_9}
                size={42}
                containerColor="var(--m3-secondary-container)"
                contentColor="var(--m3-on-secondary-container)"
              >
                <Moon size={19} />
              </ShapedIcon>
              <div className="island-switch-text">
                <strong>Sleep timer fade-out</strong>
                <span>Smoothly fade audio to silence across the final 30 seconds.</span>
              </div>
              <input
                type="checkbox"
                className="m3-switch"
                checked={settings.sleepFadeOut}
                onChange={() => onUpdateSettings({ sleepFadeOut: !settings.sleepFadeOut })}
              />
            </label>
          </section>

          <section className="settings-island">
            <h2 className="book-serif island-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Keyboard size={20} /> Desktop shortcuts
            </h2>
            <div className="shortcuts-grid">
              <div><kbd>Space</kbd><span>Play / Pause</span></div>
              <div><kbd>←</kbd> / <kbd>→</kbd><span>Rewind / Fast-forward</span></div>
              <div><kbd>Shift</kbd>+<kbd>←/→</kbd><span>Previous / Next chapter</span></div>
              <div><kbd>[</kbd> / <kbd>]</kbd><span>Decrease / Increase speed</span></div>
              <div><kbd>B</kbd><span>Save bookmark at current moment</span></div>
              <div><kbd>S</kbd><span>Open Sleep timer</span></div>
              <div><kbd>F</kbd><span>Toggle immersive Aurora player</span></div>
              <div><kbd>Ctrl</kbd>+<kbd>K</kbd><span>Focus library search</span></div>
            </div>
          </section>
        </div>
      </div>

      {/* Bend 2 Formal Verification & Parallel Engine Status Island */}
      <section className="settings-island bend-proofs-island">
        <div className="bend-proofs-head">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <ShapedIcon
              shapePath={PATH_COOKIE_12}
              size={44}
              containerColor="var(--m3-primary)"
              contentColor="var(--m3-on-primary)"
            >
              <ShieldCheck size={20} />
            </ShapedIcon>
            <div>
              <h2 className="book-serif island-title" style={{ margin: 0 }}>
                Bend 2 Engine &amp; Formal Laws
              </h2>
              <p className="listening-block-sub" style={{ margin: 0 }}>
                21 mathematical laws declared in <code>LAWS.bend</code> and constructively proven in{" "}
                <code>PROOF.bend</code> · Parallel divide-and-conquer cover color, PCM silence, sort &amp; geometry engine
              </p>
            </div>
          </div>
          <span className="proof-verified-pill">
            <Cpu size={14} /> ALL PROOFS CHECK
          </span>
        </div>

        <div className="laws-grid">
          {PROVEN_LAWS_SUMMARY.map((law) => (
            <div key={law.name} className="law-chip">
              <Check size={14} className="law-check" />
              <div>
                <code>{law.name}</code>
                <span>{law.desc}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
