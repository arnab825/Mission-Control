import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, FolderOpen, FileCode2, Image as ImageIcon, Save, AlertCircle } from 'lucide-react';

export interface ManualGameInitial {
  id?: string;
  name?: string;
  genre?: string;
  platform?: string;
  installation_source?: string;
  install_path?: string;
  exe_path?: string;
  cover_url?: string;
  local_banner?: string;
}

interface ManualGameModalProps {
  mode: 'add' | 'edit';
  initialGame?: ManualGameInitial | null;
  sendCommand: (type: string, payload?: any) => void;
  userId?: string;
  onClose: () => void;
}

const SOURCE_OPTIONS = [
  { value: 'STANDALONE', label: 'Standalone / DRM-Free' },
  { value: 'FITGIRL', label: 'FitGirl Repack' },
  { value: 'DODI', label: 'DODI Repack' },
  { value: 'STEAM', label: 'Steam' },
  { value: 'EPIC', label: 'Epic Games' },
  { value: 'GOG', label: 'GOG' },
  { value: 'XBOX', label: 'Xbox' },
  { value: 'EA', label: 'EA App' },
  { value: 'UBISOFT', label: 'Ubisoft Connect' },
  { value: 'BATTLENET', label: 'Battle.net' },
  { value: 'ROCKSTAR', label: 'Rockstar Games' },
  { value: 'EMULATOR', label: 'Emulator / ROM' },
];

const GENRE_OPTIONS = [
  'Action',
  'Adventure',
  'RPG',
  'Racing',
  'Horror',
  'Simulation',
  'Strategy',
  'Multiplayer',
  'FPS',
  'Sports',
  'Indie',
];

const ManualGameModal: React.FC<ManualGameModalProps> = ({
  mode,
  initialGame,
  sendCommand,
  userId,
  onClose,
}) => {
  const [title, setTitle] = useState(initialGame?.name || '');
  const [genre, setGenre] = useState(initialGame?.genre && initialGame.genre !== 'N/A' ? initialGame.genre : 'Action');
  const [installationSource, setInstallationSource] = useState(initialGame?.installation_source || 'STANDALONE');
  const [installPath, setInstallPath] = useState(initialGame?.install_path || '');
  const [exePath, setExePath] = useState(initialGame?.exe_path || '');
  const [coverUrl, setCoverUrl] = useState(initialGame?.cover_url || initialGame?.local_banner || '');
  const [error, setError] = useState<string | null>(null);

  const pickDirectory = async () => {
    try {
      const selected = await (window as any).electronAPI?.selectDirectory?.();
      if (selected) {
        setInstallPath(selected);
      }
    } catch {
      setError('Directory picker unavailable outside Electron.');
    }
  };

  const pickExe = async () => {
    try {
      const selected = await (window as any).electronAPI?.selectFile?.({
        title: 'Select Main Game Executable',
        extensions: ['exe', 'bat', 'cmd', 'sh', 'AppImage'],
      });
      if (selected) {
        setExePath(selected);
        if (!installPath) {
          const sep = selected.includes('\\') ? '\\' : '/';
          const idx = selected.lastIndexOf(sep);
          if (idx > 0) setInstallPath(selected.slice(0, idx));
        }
        if (!title) {
          const base = selected.split(/[/\\]/).pop() || '';
          setTitle(base.replace(/\.[^.]+$/, ''));
        }
      }
    } catch {
      setError('File picker unavailable outside Electron.');
    }
  };

  const pickArtwork = async () => {
    try {
      const selected = await (window as any).electronAPI?.selectFile?.({
        title: 'Select Custom Game Artwork',
        extensions: ['png', 'jpg', 'jpeg', 'webp'],
      });
      if (selected) {
        setCoverUrl(selected);
      }
    } catch {
      setError('Image picker unavailable outside Electron.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Please enter a game title.');
      return;
    }
    if (mode === 'add' && !exePath.trim()) {
      setError('Please select the main game executable.');
      return;
    }

    if (mode === 'add') {
      sendCommand('add_manual_game', {
        title: title.trim(),
        genre,
        installation_source: installationSource,
        install_path: installPath.trim(),
        exe_path: exePath.trim(),
        cover_url: coverUrl.trim(),
        userId: userId || undefined,
      });
    } else if (initialGame?.id) {
      sendCommand('update_game_metadata', {
        id: initialGame.id,
        title: title.trim(),
        genre,
        installation_source: installationSource,
        install_path: installPath.trim(),
        exe_path: exePath.trim(),
        cover_url: coverUrl.trim(),
        userId: userId || undefined,
      });
    }
    onClose();
  };

  const modal = (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
        <motion.div
          className="relative z-10 w-full max-w-lg bg-zinc-950 border border-white/10 rounded-2xl p-5 shadow-2xl space-y-4"
          initial={{ scale: 0.96, opacity: 0, y: 8 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.96, opacity: 0 }}
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-white uppercase tracking-wider">
                {mode === 'add' ? 'Add Game Manually' : 'Edit Game Metadata'}
              </h3>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Supports standalone, FitGirl/DODI repacks, DRM-free, and store installs.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                Game Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Alan Wake"
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-neon-green/50"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                  Installation Source
                </label>
                <select
                  value={installationSource}
                  onChange={(e) => setInstallationSource(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-neon-green/50"
                >
                  {SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-zinc-900">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                  Genre
                </label>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-neon-green/50"
                >
                  {GENRE_OPTIONS.map((g) => (
                    <option key={g} value={g} className="bg-zinc-900">
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                Main Game Executable
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={exePath}
                  onChange={(e) => setExePath(e.target.value)}
                  placeholder="D:\Games\Alan Wake\AlanWake.exe"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-neon-green/50"
                />
                <button
                  type="button"
                  onClick={pickExe}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" /> Browse
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                Installation Directory
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={installPath}
                  onChange={(e) => setInstallPath(e.target.value)}
                  placeholder="D:\Games\Alan Wake"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-neon-green/50"
                />
                <button
                  type="button"
                  onClick={pickDirectory}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> Browse
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
                Custom Artwork (Optional URL or Image File)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://... or C:\path\cover.png"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-neon-green/50"
                />
                <button
                  type="button"
                  onClick={pickArtwork}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" /> Browse
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-zinc-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-neon-green text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110"
              >
                <Save className="w-3.5 h-3.5" />
                {mode === 'add' ? 'Save to Library' : 'Update Metadata'}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export default ManualGameModal;
