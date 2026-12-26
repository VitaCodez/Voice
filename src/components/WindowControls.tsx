import React, { useEffect, useState } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { DesktopBridge } from "../desktop/bridge";

export const WindowControls: React.FC = () => {
  const [maximized, setMaximized] = useState(false);
  const isDesktop = DesktopBridge.isDesktop();

  useEffect(() => {
    if (!isDesktop) return;
    DesktopBridge.isMaximized().then(setMaximized).catch(() => {});
    const onResize = () => {
      DesktopBridge.isMaximized().then(setMaximized).catch(() => {});
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isDesktop]);

  if (!isDesktop) return null;

  return (
    <div className="win-controls">
      <button
        type="button"
        className="win-btn"
        aria-label="Minimize"
        onClick={() => DesktopBridge.minimizeWindow()}
      >
        <Minus size={14} strokeWidth={2} />
      </button>
      <button
        type="button"
        className="win-btn"
        aria-label={maximized ? "Restore" : "Maximize"}
        onClick={async () => {
          const next = await DesktopBridge.toggleMaximizeWindow();
          setMaximized(next);
        }}
      >
        {maximized ? <Copy size={12} strokeWidth={2} /> : <Square size={12} strokeWidth={2} />}
      </button>
      <button
        type="button"
        className="win-btn win-close"
        aria-label="Close"
        onClick={() => DesktopBridge.closeWindow()}
      >
        <X size={15} strokeWidth={2} />
      </button>
    </div>
  );
};
