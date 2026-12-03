import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, Download, Trash2, FolderOpen, ZoomIn, ZoomOut, Camera } from 'lucide-react';

export interface ScreenshotItem {
  file_name: string;
  file_path: string;
  size_kb: number;
  created_at: number;
  preview?: string;
}

export interface ActiveScreenshotData {
  success: boolean;
  file_name?: string;
  file_path?: string;
  size_kb?: number;
  created_at?: number;
  width?: number;
  height?: number;
  data_url?: string;
  error?: string;
}

interface ScreenshotViewerModalProps {
  isOpen: boolean;
  selectedFilename: string | null;
  screenshots: ScreenshotItem[];
  activeData?: ActiveScreenshotData | null;
  onClose: () => void;
  onSelect: (filename: string) => void;
  onDelete: (filename: string) => void;
  onOpenFolder: () => void;
}

export const ScreenshotViewerModal: React.FC<ScreenshotViewerModalProps> = ({
  isOpen,
  selectedFilename,
  screenshots,
  activeData,
  onClose,
  onSelect,
  onDelete,
  onOpenFolder,
}) => {
  const [zoomed, setZoomed] = useState(false);

  const currentIndex = selectedFilename
    ? screenshots.findIndex((s) => s.file_name === selectedFilename)
    : -1;
  const currentMeta = currentIndex >= 0 ? screenshots[currentIndex] : null;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < screenshots.length - 1;

  useEffect(() => {
    setZoomed(false);
  }, [selectedFilename]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        onSelect(screenshots[currentIndex - 1].file_name);
      } else if (e.key === 'ArrowRight' && hasNext) {
        onSelect(screenshots[currentIndex + 1].file_name);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, hasPrev, hasNext, currentIndex, screenshots, onClose, onSelect]);

  if (!isOpen || !selectedFilename) return null;

  const isLoadedMatch = activeData?.success && activeData.file_name === selectedFilename && activeData.data_url;
  const imageSrc = isLoadedMatch ? activeData.data_url : currentMeta?.preview;
  const isLoadingFullRes = !isLoadedMatch;

  const handleDeleteCurrent = () => {
    const nextTarget =
      hasNext
        ? screenshots[currentIndex + 1].file_name
        : hasPrev
        ? screenshots[currentIndex - 1].file_name
        : null;
    onDelete(selectedFilename);
    if (nextTarget) {
      onSelect(nextTarget);
    } else {
      onClose();
    }
  };

  const modalContent = (
    <div
      className="fixed top-10 inset-x-0 bottom-0 z-[150] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4 md:p-6 font-mono"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing screenshot ${selectedFilename}`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl max-h-full bg-zinc-950/95 border border-white/15 rounded-xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 py-2.5 sm:px-4 sm:py-3 border-b border-white/10 bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="p-1.5 sm:p-2 rounded-xl bg-neon-green/10 border border-neon-green/30 text-neon-green shrink-0">
              <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[11px] sm:text-xs font-black text-white truncate" title={selectedFilename}>
                {selectedFilename}
              </h3>
              <div className="text-[9px] sm:text-[10px] text-zinc-400 flex items-center gap-1.5 sm:gap-2 flex-wrap">
                {isLoadedMatch && activeData.width && activeData.height ? (
                  <span>{activeData.width} × {activeData.height}</span>
                ) : null}
                {currentMeta?.size_kb !== undefined ? (
                  <>
                    <span>·</span>
                    <span>{currentMeta.size_kb} KB</span>
                  </>
                ) : null}
                {currentMeta?.created_at ? (
                  <>
                    <span className="hidden sm:inline">·</span>
                    <span className="hidden sm:inline">{new Date(currentMeta.created_at).toLocaleString()}</span>
                  </>
                ) : null}
                {isLoadingFullRes && (
                  <span className="text-neon-yellow animate-pulse">· Loading full resolution…</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title={zoomed ? 'Fit to screen' : 'Zoom 100%'}
            >
              {zoomed ? <ZoomOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <ZoomIn className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
            {imageSrc && (
              <a
                href={imageSrc}
                download={selectedFilename}
                className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-cyan-400 transition-colors cursor-pointer"
                title="Download / Export screenshot"
              >
                <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onOpenFolder}
              className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Open screenshots folder"
            >
              <FolderOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
            <button
              type="button"
              onClick={handleDeleteCurrent}
              className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-red-500/20 border border-white/10 hover:border-red-500/40 text-zinc-300 hover:text-red-400 transition-colors cursor-pointer"
              title="Delete screenshot"
            >
              <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer ml-0.5 sm:ml-1"
              title="Close viewer (Esc)"
              aria-label="Close screenshot viewer"
            >
              <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>

        {/* Image Viewport */}
        <div
          className={`relative flex-1 min-h-0 bg-black/70 flex items-center justify-center p-2 sm:p-4 ${
            zoomed ? 'overflow-auto items-start justify-start' : 'overflow-hidden'
          }`}
        >
          {hasPrev && (
            <button
              type="button"
              onClick={() => onSelect(screenshots[currentIndex - 1].file_name)}
              className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 z-10 p-1.5 sm:p-2.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/15 text-white transition-all cursor-pointer"
              title="Previous screenshot (Left Arrow)"
              aria-label="Previous screenshot"
            >
              <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          )}

          {imageSrc ? (
            <img
              src={imageSrc}
              alt={selectedFilename}
              onClick={() => setZoomed((z) => !z)}
              className={`rounded-lg border border-white/10 shadow-2xl transition-all cursor-pointer ${
                zoomed ? 'max-w-none max-h-none' : 'max-w-full max-h-full w-auto h-auto object-contain'
              }`}
            />
          ) : activeData?.success === false ? (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-4 py-3 rounded-xl">
              {activeData.error || 'Failed to load screenshot.'}
            </div>
          ) : (
            <div className="text-xs text-zinc-400 animate-pulse">Loading screenshot…</div>
          )}

          {hasNext && (
            <button
              type="button"
              onClick={() => onSelect(screenshots[currentIndex + 1].file_name)}
              className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 z-10 p-1.5 sm:p-2.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/15 text-white transition-all cursor-pointer"
              title="Next screenshot (Right Arrow)"
              aria-label="Next screenshot"
            >
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
