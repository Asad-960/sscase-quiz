"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";

interface SecureExamShieldProps {
  active: boolean;
  studentName: string;
  rollNo: string;
  requireFullscreen?: boolean;
  enableBlurShield?: boolean;
  onSilentViolation: (reason: string) => void;
  children: React.ReactNode;
}

export function SecureExamShield({
  active,
  studentName,
  rollNo,
  requireFullscreen = false,
  enableBlurShield = true,
  onSilentViolation,
  children,
}: SecureExamShieldProps) {
  const [isBlurred, setIsBlurred] = useState(false);
  const [needsFullscreen, setNeedsFullscreen] = useState(false);
  const [clockText, setClockText] = useState("");

  const lastViolationAtRef = useRef<number>(0);
  const initialWidthRef = useRef<number>(0);
  const violationCbRef = useRef(onSilentViolation);

  useEffect(() => {
    violationCbRef.current = onSilentViolation;
  }, [onSilentViolation]);

  // Live timestamp for dynamic anti-leak watermark
  useEffect(() => {
    if (!active) return;
    const updateClock = () => setClockText(new Date().toLocaleTimeString());
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!active) {
      setIsBlurred(false);
      setNeedsFullscreen(false);
      return;
    }

    if (!enableBlurShield) setIsBlurred(false);
    if (!requireFullscreen) setNeedsFullscreen(false);

    initialWidthRef.current = window.innerWidth;

    const triggerSilentFlag = (reason: string) => {
      const now = Date.now();
      // Debounce simultaneous blur + visibilitychange events within 1.2s
      if (now - lastViolationAtRef.current < 1200) return;
      lastViolationAtRef.current = now;
      violationCbRef.current(reason);
    };

    const handleBlur = () => {
      if (enableBlurShield) setIsBlurred(true);
      triggerSilentFlag("window_blur");
    };

    const handleFocus = () => {
      if (!enableBlurShield) return;
      const isNarrowSplit =
        initialWidthRef.current > 0 &&
        window.innerWidth < initialWidthRef.current * 0.72;
      if (!isNarrowSplit) {
        setIsBlurred(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (enableBlurShield) setIsBlurred(true);
        triggerSilentFlag("tab_hidden");
      } else if (enableBlurShield && document.hasFocus()) {
        setIsBlurred(false);
      }
    };

    const handleResize = () => {
      if (initialWidthRef.current <= 0) return;
      if (window.innerWidth < initialWidthRef.current * 0.72) {
        if (enableBlurShield) setIsBlurred(true);
        triggerSilentFlag("split_screen_resize");
      } else if (enableBlurShield && document.hasFocus() && !document.hidden) {
        setIsBlurred(false);
      }
    };

    const handleFullscreenChange = () => {
      if (requireFullscreen && !document.fullscreenElement) {
        setNeedsFullscreen(true);
        triggerSilentFlag("fullscreen_exit");
      } else {
        setNeedsFullscreen(false);
      }
    };

    const blockEvent = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      if (e.key === "PrintScreen") {
        e.preventDefault();
        if (enableBlurShield) setIsBlurred(true);
        triggerSilentFlag("print_screen");
        navigator.clipboard?.writeText("").catch(() => {});
        return;
      }

      if (e.key === "F12") {
        e.preventDefault();
        return;
      }

      if (ctrlOrMeta && ["c", "x", "v", "a", "s", "p", "u"].includes(key)) {
        e.preventDefault();
        return;
      }

      if (ctrlOrMeta && e.shiftKey && ["i", "j", "c", "s"].includes(key)) {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") {
        navigator.clipboard?.writeText("").catch(() => {});
      }
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);
    document.addEventListener("fullscreenchange", handleFullscreenChange);

    document.addEventListener("copy", blockEvent, true);
    document.addEventListener("cut", blockEvent, true);
    document.addEventListener("paste", blockEvent, true);
    document.addEventListener("contextmenu", blockEvent, true);
    document.addEventListener("selectstart", blockEvent, true);
    document.addEventListener("dragstart", blockEvent, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);

    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);

      document.removeEventListener("copy", blockEvent, true);
      document.removeEventListener("cut", blockEvent, true);
      document.removeEventListener("paste", blockEvent, true);
      document.removeEventListener("contextmenu", blockEvent, true);
      document.removeEventListener("selectstart", blockEvent, true);
      document.removeEventListener("dragstart", blockEvent, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
    };
  }, [active, requireFullscreen, enableBlurShield]);

  const enterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
      setNeedsFullscreen(false);
      setIsBlurred(false);
    } catch {
      setNeedsFullscreen(false);
    }
  };

  if (!active) return <>{children}</>;

  const watermarkStamp = `${rollNo} • ${studentName} • ${clockText}`;
  const maskContent = (enableBlurShield && isBlurred) || (requireFullscreen && needsFullscreen);

  return (
    <div className="relative select-none print:hidden" style={{ WebkitTouchCallout: "none" }}>
      {/* Block browser Print / Save-as-PDF */}
      <style>{`@media print { body { display: none !important; } }`}</style>

      {/* Subtle high-frequency moiré interference grid against phone cameras */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 opacity-[0.035]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, #0f172a 0px, #0f172a 1px, transparent 1px, transparent 3px), repeating-linear-gradient(90deg, #0f172a 0px, #0f172a 1px, transparent 1px, transparent 3px)",
        }}
      />

      {/* Dynamic diagonal student Roll No + timestamp watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 overflow-hidden flex flex-wrap items-center justify-around gap-12 opacity-[0.055] -rotate-12 scale-125"
      >
        {Array.from({ length: 18 }).map((_, idx) => (
          <span
            key={idx}
            className="font-mono text-xs font-bold tracking-wider text-slate-900 whitespace-nowrap"
          >
            {watermarkStamp}
          </span>
        ))}
      </div>

      {/* Main exam content */}
      <div
        className={`transition-all duration-150 ${
          maskContent ? "blur-xl pointer-events-none" : ""
        }`}
      >
        {children}
      </div>

      {/* Privacy veil shown while window is unfocused or split-screened */}
      {enableBlurShield && isBlurred && !needsFullscreen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/20">
          <div className="bg-white border border-slate-200 rounded-2xl px-6 py-4 shadow-md text-center space-y-1">
            <p className="text-sm font-bold text-slate-900">Assessment Paused</p>
            <p className="text-xs text-slate-500">
              Click inside the exam window in full width to continue.
            </p>
          </div>
        </div>
      )}

      {/* Fullscreen Prompt */}
      {requireFullscreen && needsFullscreen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-lg">
            <ShieldAlert className="w-8 h-8 text-blue-950 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-bold text-base text-slate-900">Fullscreen Required</h3>
              <p className="text-xs text-slate-500">
                Return to fullscreen mode to display your assessment questions.
              </p>
            </div>
            <button
              type="button"
              onClick={enterFullscreen}
              className="w-full bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold py-2.5 rounded-xl"
            >
              Re-enter Fullscreen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Renders question text onto a responsive HTML5 Canvas so DOM-scraping AI extensions
 * (Sider, Monica, ChatGPT sidebars) and Inspect Element cannot extract text.
 */
export function CanvasQuestionText({
  text,
  fontSize = 18,
}: {
  text: string;
  fontSize?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(240, container.clientWidth);
    const lineHeight = Math.round(fontSize * 1.55);
    const font = `700 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.font = font;
    const paragraphs = text.split("\n");
    const lines: string[] = [];

    for (const para of paragraphs) {
      const words = para.split(" ");
      let currentLine = "";
      for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        if (ctx.measureText(testLine).width > width - 8 && currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      lines.push(currentLine);
    }

    const height = Math.max(lineHeight + 8, lines.length * lineHeight + 8);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Subtle anti-OCR background micro-lines
    ctx.strokeStyle = "rgba(15, 23, 42, 0.045)";
    ctx.lineWidth = 1;
    for (let y = 4; y < height; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y + 2);
      ctx.stroke();
    }

    ctx.font = font;
    ctx.fillStyle = "#0f172a";
    ctx.textBaseline = "top";
    lines.forEach((line, i) => {
      ctx.fillText(line, 2, 4 + i * lineHeight);
    });
  }, [text, fontSize]);

  useEffect(() => {
    drawCanvas();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => drawCanvas());
    observer.observe(container);
    return () => observer.disconnect();
  }, [drawCanvas]);

  return (
    <div ref={containerRef} className="w-full min-w-0">
      <canvas ref={canvasRef} className="block max-w-full" />
    </div>
  );
}