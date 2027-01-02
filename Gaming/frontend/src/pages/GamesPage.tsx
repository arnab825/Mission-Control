import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../lib/safeClerk';
import Fuse from 'fuse.js';
import AuthPage from './AuthPage';
import NodeManagerModal from '../components/NodeManagerModal';
import GameInstallationsModal, { type GameInstallation, normalizeInstallation } from '../components/GameInstallationsModal';
import DiscoverGamesModal from '../components/DiscoverGamesModal';
import { EmulatorsHubModal } from '../components/EmulatorsHubModal';
import { WineProtonModal } from '../components/WineProtonModal';
import ManualGameModal from '../components/ManualGameModal';
import { useGamepadNavigation } from '../hooks/useGamepadNavigation';
import {
  Search,
  Play,
  RefreshCw,
  Gamepad2,
  Loader2,
  CheckCircle2,
  Check,
  X,
  Cpu,
  Layers,
  Sparkles,
  Zap,
  Sun,
  Flame,
  Tag,
  ChevronDown,
  RefreshCcw,
  Filter,
  Terminal,
  Shield,
  Server,
  Globe,
  Disc3,
  Star,
  Plus,
  Pencil,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { TelemetryState } from '../types/telemetry';
import { useDistributedStats, fetchWithFailover } from '../hooks/useDistributedStats';
import { getSteamAppIdForTitle } from '../data/discoverCatalog';

// ── Types ──────────────────────────────────────────────────────────────────────
interface BackendGame {
  name: string;
  platform: string;
  id: string;
  install_path?: string;
  exe_path?: string;
  icon?: string;
  local_banner?: string;
  features?: string[];
  genre?: string;
  type?: string;
  tags?: string[];
  source?: string;
  installations?: GameInstallation[];
  is_emulated?: boolean;
  rom_path?: string;
  discs?: { disc: number; label: string; path: string }[];
  active_disc?: number;
  total_discs?: number;
  launch_args?: string[];
  emulator_id?: string;
  emulator_name?: string;
  emulator_installed?: boolean;
  cover_url?: string;
}

export interface GamesPageProps {
  state: TelemetryState | null;
  sendCommand: (type: string, payload?: any) => void;
  mode?: 'library' | 'auth';
  setMode?: (mode: 'library' | 'auth') => void;
}

// ── Platform color map ─────────────────────────────────────────────────────────
const PLATFORM_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  'Steam': { bg: 'bg-[#1b2838]/80', text: 'text-[#66c0f4]', border: 'border-[#66c0f4]/40' },
  'Epic Games': { bg: 'bg-[#2a1a3e]/80', text: 'text-[#c084fc]', border: 'border-[#c084fc]/40' },
  'EA Desktop': { bg: 'bg-[#1a2a3e]/80', text: 'text-[#ff6602]', border: 'border-[#ff6602]/40' },
  'EA App': { bg: 'bg-[#1a2a3e]/80', text: 'text-[#ff6602]', border: 'border-[#ff6602]/40' },
  'Origin': { bg: 'bg-[#1a2a3e]/80', text: 'text-[#ff6602]', border: 'border-[#ff6602]/40' },
  'Ubisoft Connect': { bg: 'bg-[#1a2040]/80', text: 'text-[#38bdf8]', border: 'border-[#38bdf8]/40' },
  'Riot Games': { bg: 'bg-[#3e1a1a]/80', text: 'text-[#e84057]', border: 'border-[#e84057]/40' },
  'GOG Galaxy': { bg: 'bg-[#2a1a3e]/80', text: 'text-[#a855f7]', border: 'border-[#a855f7]/40' },
  'Battle.net': { bg: 'bg-[#1a2a40]/80', text: 'text-[#0cf]', border: 'border-[#0cf]/40' },
  'Xbox': { bg: 'bg-[#1a2e1a]/80', text: 'text-[#4ade80]', border: 'border-[#4ade80]/40' },
  'Xbox App': { bg: 'bg-[#1a2e1a]/80', text: 'text-[#4ade80]', border: 'border-[#4ade80]/40' },
  'Rockstar Games': { bg: 'bg-[#2e1a1a]/80', text: 'text-[#f87171]', border: 'border-[#f87171]/40' },
  'Amazon Games': { bg: 'bg-[#2e2a1a]/80', text: 'text-[#f59e0b]', border: 'border-[#f59e0b]/40' },
  'Heronite': { bg: 'bg-[#181825]/90', text: 'text-[#89b4fa]', border: 'border-[#89b4fa]/40' },
  'Heroic': { bg: 'bg-[#1e1e2e]/90', text: 'text-[#cdd6f4]', border: 'border-[#cdd6f4]/40' },
  'Itch.io': { bg: 'bg-[#2e1a1a]/80', text: 'text-[#fa5c5c]', border: 'border-[#fa5c5c]/40' },
  'Humble Bundle': { bg: 'bg-[#2e2a1a]/80', text: 'text-[#fbbf24]', border: 'border-[#fbbf24]/40' },
  'PlayStation 3': { bg: 'bg-[#003791]/70', text: 'text-[#66c0f4]', border: 'border-[#003791]/50' },
  'PlayStation 2': { bg: 'bg-[#002060]/70', text: 'text-[#60a5fa]', border: 'border-[#002060]/50' },
  'PlayStation': { bg: 'bg-[#b33939]/70', text: 'text-[#f87171]', border: 'border-[#b33939]/50' },
  'Nintendo Switch': { bg: 'bg-[#e84118]/70', text: 'text-[#f87171]', border: 'border-[#e84118]/50' },
  'Nintendo GameCube': { bg: 'bg-[#0084ff]/70', text: 'text-[#38bdf8]', border: 'border-[#0084ff]/50' },
  'GameCube & Wii': { bg: 'bg-[#0084ff]/70', text: 'text-[#38bdf8]', border: 'border-[#0084ff]/50' },
  'Nintendo Wii': { bg: 'bg-[#00a8ff]/70', text: 'text-[#38bdf8]', border: 'border-[#00a8ff]/50' },
  'Nintendo Wii U': { bg: 'bg-[#00a8ff]/70', text: 'text-[#38bdf8]', border: 'border-[#00a8ff]/50' },
  'Nintendo 3DS': { bg: 'bg-[#e15f41]/70', text: 'text-[#fb923c]', border: 'border-[#e15f41]/50' },
  'Nintendo DS': { bg: 'bg-[#303952]/70', text: 'text-[#94a3b8]', border: 'border-[#303952]/50' },
  'PlayStation Portable': { bg: 'bg-[#218c74]/70', text: 'text-[#34d399]', border: 'border-[#218c74]/50' },
  'PlayStation Vita': { bg: 'bg-[#3dc1d3]/70', text: 'text-[#22d3ee]', border: 'border-[#3dc1d3]/50' },
  'Xbox 360': { bg: 'bg-[#107c10]/70', text: 'text-[#4ade80]', border: 'border-[#107c10]/50' },
  'RetroArch': { bg: 'bg-[#333333]/70', text: 'text-zinc-300', border: 'border-zinc-500/50' },
  'Game Boy Advance': { bg: 'bg-[#574b90]/70', text: 'text-[#a78bfa]', border: 'border-[#574b90]/50' },
  'Super Nintendo': { bg: 'bg-[#596275]/70', text: 'text-[#cbd5e1]', border: 'border-[#596275]/50' },
  'Nintendo 64': { bg: 'bg-[#cf6a87]/70', text: 'text-[#f472b6]', border: 'border-[#cf6a87]/50' },
  'Sega Dreamcast': { bg: 'bg-[#ea8685]/70', text: 'text-[#fca5a5]', border: 'border-[#ea8685]/50' },
  'Sega Genesis': { bg: 'bg-[#2c3e50]/70', text: 'text-[#94a3b8]', border: 'border-[#2c3e50]/50' },
  'Emulated': { bg: 'bg-purple-900/60', text: 'text-purple-300', border: 'border-purple-500/40' },
  'Local': { bg: 'bg-white/[0.04]', text: 'text-zinc-400', border: 'border-white/10' },
};

function getPlatformStyle(platform: string) {
  return PLATFORM_STYLES[platform] || PLATFORM_STYLES['Local'];
}

function getPlatformLabel(platform: string): string {
  const labels: Record<string, string> = {
    'Epic Games': 'EPIC',
    'EA Desktop': 'EA',
    'EA App': 'EA',
    'Ubisoft Connect': 'UBI',
    'GOG Galaxy': 'GOG',
    'Battle.net': 'BNET',
    'Rockstar Games': 'ROCKSTAR',
    'Amazon Games': 'AMAZON',
    'Heronite': 'HERONITE',
    'Heroic': 'HEROIC',
    'Humble Bundle': 'HUMBLE',
    'Itch.io': 'ITCH',
    'Riot Games': 'RIOT',
    'Xbox App': 'XBOX',
    'PlayStation 3': 'PS3',
    'PlayStation 2': 'PS2',
    'PlayStation': 'PS1',
    'Nintendo Switch': 'SWITCH',
    'Nintendo GameCube': 'GAMECUBE',
    'GameCube & Wii': 'GC/WII',
    'Nintendo Wii': 'WII',
    'Nintendo Wii U': 'WII U',
    'Nintendo 3DS': '3DS',
    'Nintendo DS': 'NDS',
    'PlayStation Portable': 'PSP',
    'PlayStation Vita': 'PS VITA',
    'Xbox 360': 'X360',
    'Game Boy Advance': 'GBA',
    'Super Nintendo': 'SNES',
    'Nintendo 64': 'N64',
    'Sega Dreamcast': 'DC',
    'Sega Genesis': 'GENESIS',
    'RetroArch': 'RETRO',
  };
  return labels[platform] || platform.toUpperCase();
}

const KNOWN_LAUNCHER_NAMES = new Set([
  'steam', 'epic games', 'epic games launcher', 'epic', 'ubisoft connect', 'ubisoft', 'uplay',
  'ea desktop', 'ea app', 'origin', 'ea', 'battle.net', 'battlenet', 'gog galaxy', 'gog',
  'rockstar games', 'rockstar games launcher', 'rockstar', 'xbox', 'xbox app',
  'heronite', 'heroic', 'amazon games', 'itch.io', 'itch', 'humble bundle', 'humble', 'riot games', 'riot'
]);

export function isLauncherOrPlatform(game?: { name?: string; platform?: string; type?: string; genre?: string; id?: string; exe_path?: string } | null): boolean {
  if (!game) return false;
  if (game.type?.toUpperCase() === 'GAME' || (game as any).is_emulated) return false;
  if (game.type?.toUpperCase() === 'LAUNCHER') return true;
  if (game.id && (game.id.endsWith('_launcher') || game.id.startsWith('fallback_'))) return true;
  const nameLower = (game.name || '').toLowerCase().trim();
  const platformLower = (game.platform || '').toLowerCase().trim();
  if (KNOWN_LAUNCHER_NAMES.has(nameLower)) return true;
  if (nameLower && nameLower === platformLower && !game.id?.match(/^\d+$/)) return true;
  if (game.genre?.toUpperCase() === 'PLATFORM' && !game.id?.match(/^\d+$/)) return true;
  return false;
}

export function hasRealGames(list?: BackendGame[] | null): boolean {
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.some(g => {
    if ((g as any).is_emulated) return true;
    const t = (g.type || '').toUpperCase();
    if (t === 'GAME') return true;
    return !isLauncherOrPlatform(g);
  });
}

// ── Game Card ──────────────────────────────────────────────────────────────────
const GameCard: React.FC<{
  game: BackendGame;
  sendCommand: (type: string, payload?: any) => void;
  isRtxGpu?: boolean;
  isNvidiaGpu?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (gameId: string) => void;
  onLaunched?: (gameId: string) => void;
  onEditMetadata?: (game: BackendGame) => void;
  onOpenInstallations?: (data: { title: string; coverUrl?: string; primaryGenre?: string; installations: GameInstallation[] }) => void;
  onOpenEmulators?: () => void;
}> = React.memo(({ game, sendCommand, isFavorite, onToggleFavorite, onLaunched, onEditMetadata, onOpenInstallations, onOpenEmulators }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [selectedDisc, setSelectedDisc] = useState<string>(() => {
    if (game.discs && game.discs.length > 0) {
      return game.discs[0].path;
    }
    return game.rom_path || '';
  });

  // High-fidelity cover art strategy: Local Banner > Steam Header > Verified Provider > Branded Title Placeholder
  let coverUrl = '';

  // Modern, high-resolution official launcher emblems & brand assets (bundled locally in public/launchers)
  const LAUNCHER_BANNERS: Record<string, string> = {
    'Steam': '/launchers/steam.png',
    'Epic Games': '/launchers/epic-games.png',
    'Epic': '/launchers/epic-games.png',
    'Xbox': '/launchers/xbox.png',
    'Xbox App': '/launchers/xbox.png',
    'EA Desktop': '/launchers/ea.png',
    'EA App': '/launchers/ea.png',
    'Origin': '/launchers/ea.png',
    'EA': '/launchers/ea.png',
    'Ubisoft Connect': '/launchers/ubisoft.png',
    'Ubisoft': '/launchers/ubisoft.png',
    'Battle.net': '/launchers/battlenet.svg',
    'GOG Galaxy': '/launchers/gog.svg',
    'Riot Games': '/launchers/riot.svg',
    'Rockstar Games': '/launchers/rockstar.png',
    'Rockstar': '/launchers/rockstar.png',
    'Heronite': '/launchers/heronite.png',
    'Heroic': '/launchers/heronite.png'
  };

  // Explicit launcher detection
  const isLauncher = isLauncherOrPlatform(game);

  const normPlatform = (game.platform || game.name || '').trim();
  const launcherBanner = isLauncher ? (
    LAUNCHER_BANNERS[game.platform] ||
    LAUNCHER_BANNERS[normPlatform] ||
    (normPlatform.toLowerCase().includes('heronite') || normPlatform.toLowerCase().includes('hero') ? LAUNCHER_BANNERS['Heronite'] : null) ||
    (normPlatform.toLowerCase().includes('epic') ? LAUNCHER_BANNERS['Epic Games'] : null) ||
    (normPlatform.toLowerCase().includes('ea') || normPlatform.toLowerCase().includes('origin') ? LAUNCHER_BANNERS['EA Desktop'] : null) ||
    (normPlatform.toLowerCase().includes('ubisoft') || normPlatform.toLowerCase().includes('uplay') ? LAUNCHER_BANNERS['Ubisoft Connect'] : null) ||
    (normPlatform.toLowerCase().includes('steam') ? LAUNCHER_BANNERS['Steam'] : null) ||
    (normPlatform.toLowerCase().includes('steam') ? LAUNCHER_BANNERS['Steam'] : null) ||
    (normPlatform.toLowerCase().includes('xbox') ? LAUNCHER_BANNERS['Xbox'] : null) ||
    (normPlatform.toLowerCase().includes('rockstar') ? LAUNCHER_BANNERS['Rockstar Games'] : null) ||
    (normPlatform.toLowerCase().includes('battle') ? LAUNCHER_BANNERS['Battle.net'] : null) ||
    (normPlatform.toLowerCase().includes('gog') ? LAUNCHER_BANNERS['GOG Galaxy'] : null) ||
    (normPlatform.toLowerCase().includes('riot') ? LAUNCHER_BANNERS['Riot Games'] : null)
  ) : null;

  const nameLower = (game.name || '').toLowerCase();
  const is007 = !isLauncher && nameLower.includes('007') && (nameLower.includes('first light') || nameLower.includes('firstlight') || nameLower.includes('light'));
  const default007Icon = '/games/007firstlight.png';

  const isGtaV = !isLauncher && (
    nameLower.includes('gta') ||
    nameLower.includes('grand theft auto') ||
    (Boolean(game.exe_path) && (game.exe_path!.toLowerCase().includes('gta5') || game.exe_path!.toLowerCase().includes('gtav')))
  );
  const defaultGtaVIcon = '/games/gtav.png';

  const isRERequiem = !isLauncher && (
    nameLower.includes('requiem') ||
    nameLower.includes('resident evil 9') ||
    nameLower.includes('biohazard requiem') ||
    nameLower === 're9' ||
    nameLower === 're 9' ||
    (Boolean(game.exe_path) && (game.exe_path!.toLowerCase().includes('requiem') || game.exe_path!.toLowerCase().includes('re9')))
  );
  const defaultRERequiemIcon = '/games/re-requiem.png';

  const steamAppId = (!isLauncher && game.platform === 'Steam' && /^\d+$/.test(game.id))
    ? game.id
    : (!isLauncher ? (getSteamAppIdForTitle(game.name) || (isGtaV ? '271590' : isRERequiem ? '3764200' : null)) : null);

  const localBannerUrl = game.local_banner && game.local_banner !== 'null' && !game.local_banner.includes('firstlight.webp')
    ? (game.local_banner.startsWith('http') ? game.local_banner : (game.local_banner.startsWith('/') ? game.local_banner : `asset:///${game.local_banner.replace(/\\/g, '/')}`))
    : null;

  const localIconUrl = (game.icon && game.icon !== 'null')
    ? (game.icon.startsWith('http') ? game.icon : (game.icon.startsWith('/') ? game.icon : `asset:///${game.icon.replace(/\\/g, '/')}`))
    : (is007 ? default007Icon : isGtaV ? defaultGtaVIcon : isRERequiem ? defaultRERequiemIcon : null);

  if (isLauncher && launcherBanner) {
    coverUrl = launcherBanner;
  } else if (localBannerUrl) {
    coverUrl = localBannerUrl;
  } else if (isRERequiem && (steamAppId === '3764200' || !steamAppId || !localBannerUrl)) {
    coverUrl = defaultRERequiemIcon;
  } else if (steamAppId) {
    coverUrl = steamAppId === '3764200'
      ? defaultRERequiemIcon
      : `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`;
  } else if ((game as any).banner_url && typeof (game as any).banner_url === 'string' && !(game as any).banner_url.includes('2842100')) {
    coverUrl = (game as any).banner_url;
  } else if ((game as any).cover_url && typeof (game as any).cover_url === 'string' && !(game as any).cover_url.includes('2842100') && !(game as any).cover_url.includes('capsule_616x353')) {
    coverUrl = (game as any).cover_url;
  } else if (localIconUrl) {
    coverUrl = localIconUrl;
  } else if (is007) {
    coverUrl = default007Icon;
  } else if (isGtaV) {
    coverUrl = defaultGtaVIcon;
  } else if (isRERequiem) {
    coverUrl = defaultRERequiemIcon;
  } else if (launcherBanner) {
    coverUrl = launcherBanner;
  }

  const getLaunchUri = () => {
    if (game.is_emulated) {
      return game.exe_path || 'configure_emulator';
    }

    if (game.platform === 'Steam' && game.id && !isLauncher) return `steam://rungameid/${game.id}`;
    if ((game.platform === 'Epic Games' || game.platform === 'Epic') && game.id && !isLauncher) return `com.epicgames.launcher://apps/${game.id}?action=launch&silent=true`;
    if ((game.platform === 'EA Desktop' || game.platform === 'EA App' || game.platform === 'Origin' || game.platform === 'EA') && game.id && !isLauncher) return `origin://launchgame/${game.id}`;
    if (game.platform === 'Ubisoft Connect' && game.id && !isLauncher) return `uplay://launch/${game.id}`;
    if (game.platform === 'GOG Galaxy' && game.id && !isLauncher) return `goggalaxy://openGameView/${game.id}`;
    if (game.platform === 'Battle.net' && game.id && !isLauncher) return `battlenet://play/${game.id}`;

    if (game.exe_path) return game.exe_path;

    if (game.platform === 'Steam') return 'steam://open/main';
    if (game.platform === 'Epic Games' || game.platform === 'Epic') return 'com.epicgames.launcher://store';
    if (game.platform === 'EA Desktop' || game.platform === 'Origin' || game.platform === 'EA App') return 'origin://';
    if (game.platform === 'Ubisoft Connect') return 'uplay://';
    if (game.platform === 'GOG Galaxy') return 'goggalaxy://';
    if (game.platform === 'Battle.net') return 'battlenet://';
    if (game.platform === 'Xbox' || game.platform === 'Xbox App') return 'xbox:';
    return null;
  };

  const launchUri = getLaunchUri();

  const handleLaunch = () => {
    if (game.is_emulated) {
      if (game.exe_path) {
        sendCommand('launch_game', {
          exe_path: game.exe_path,
          args: game.launch_args || (selectedDisc ? [selectedDisc] : [game.rom_path]),
          rom_path: selectedDisc || game.rom_path,
          emulator_id: game.emulator_id,
        });
      } else {
        onOpenEmulators?.();
      }
      return;
    }
    if (launchUri) {
      onLaunched?.(String(game.id || game.name));
      if ((window as any).electronAPI?.launchGame) {
        (window as any).electronAPI.launchGame(launchUri);
      } else {
        sendCommand('launch_game', { exe_path: launchUri });
      }
    }
  };

  const platformStyle = getPlatformStyle(game.platform);
  const showPlaceholder = imgFailed || !coverUrl;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      className="group relative bg-white/2 hover:bg-white/4 border border-white/5 hover:border-white/20 rounded-2xl overflow-hidden transition-colors flex flex-col justify-between"
    >
      {/* Banner / Poster */}
      <div className="relative aspect-[16/9] w-full bg-zinc-950 overflow-hidden flex items-center justify-center">
        {showPlaceholder ? (
          <div className="w-full h-full flex flex-col items-center justify-center px-4 text-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-black border-b border-white/5">
            <span className="text-lg font-black tracking-tight text-white/85 line-clamp-2">{game.name}</span>
            <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-neon-green/70">
              {isLauncher ? 'PLATFORM' : (game.genre && game.genre !== 'N/A' ? game.genre : game.platform)}
            </span>
          </div>
        ) : (
        <img
          src={coverUrl}
          alt={game.name}
          loading="lazy"
          decoding="async"
          className={`w-full h-full ${isLauncher ? 'object-contain p-6 sm:p-7 xl:p-8 group-hover:scale-105' : 'object-cover object-[center_25%] group-hover:scale-105'} transition-transform duration-500`}
          onError={(e) => {
            const target = e.target as HTMLImageElement;
            if (launcherBanner && target.src !== launcherBanner) {
              target.src = launcherBanner;
            } else if (!isLauncher) {
              if (is007 && !target.src.includes('007firstlight.png')) {
                target.src = default007Icon;
                return;
              }
              if (isGtaV && !target.src.includes('gtav.png')) {
                target.src = defaultGtaVIcon;
                return;
              }
              if (isRERequiem && !target.src.includes('re-requiem.png')) {
                target.src = defaultRERequiemIcon;
                return;
              }
              if (localIconUrl && target.src !== localIconUrl) {
                target.src = localIconUrl;
                return;
              }
              const fallbackAppId = getSteamAppIdForTitle(game.name) || steamAppId;
              const fallbackHeader = fallbackAppId
                ? (fallbackAppId === '3764200'
                    ? defaultRERequiemIcon
                    : `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${fallbackAppId}/header.jpg`)
                : null;
              const fallbackCover = fallbackAppId
                ? (fallbackAppId === '3764200'
                    ? defaultRERequiemIcon
                    : `https://cdn.cloudflare.steamstatic.com/steam/apps/${fallbackAppId}/library_600x900_2x.jpg`)
                : null;
              if (fallbackHeader && target.src !== fallbackHeader) {
                target.src = fallbackHeader;
                return;
              }
              if (fallbackCover && target.src !== fallbackCover) {
                target.src = fallbackCover;
                return;
              }
              if (isRERequiem) {
                target.src = defaultRERequiemIcon;
                return;
              }
              if (isGtaV) {
                target.src = defaultGtaVIcon;
                return;
              }
              setImgFailed(true);
            } else {
              setImgFailed(true);
            }
          }}
        />
        )}
        <div className="absolute inset-0 bg-linear-to-t from-black/80 via-transparent to-transparent pointer-events-none z-10" />

        {/* Favorite & Edit Metadata Toggles for Games */}
        {!isLauncher && (
          <div className="absolute top-3 right-3 flex items-center gap-1.5 z-20">
            {onEditMetadata && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditMetadata(game);
                }}
                title="Edit Game Metadata"
                className="p-1.5 rounded-lg bg-black/50 hover:bg-black/80 border border-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {onToggleFavorite && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(String(game.id || game.name));
                }}
                title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                className="p-1.5 rounded-lg bg-black/50 hover:bg-black/80 border border-white/10 transition-colors cursor-pointer"
              >
                <Star className={`w-3.5 h-3.5 ${isFavorite ? 'text-neon-yellow fill-neon-yellow' : 'text-zinc-400'}`} />
              </button>
            )}
          </div>
        )}

        {/* Platform Badge */}
        <div className={`absolute top-3 left-3 px-2 py-0.5 rounded-lg border backdrop-blur-md shadow-lg ${platformStyle.bg} ${platformStyle.text} ${platformStyle.border} z-20`}>
          <span className="text-[8px] font-black uppercase tracking-widest">{getPlatformLabel(game.platform)}</span>
        </div>

        {/* Multi-Node Installations Badge */}
        {game.installations && game.installations.length > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenInstallations?.({
                title: game.name,
                coverUrl,
                primaryGenre: game.genre,
                installations: game.installations || [],
              });
            }}
            className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/30 bg-[#071d2b]/80 backdrop-blur-md shadow-lg text-cyan-400 hover:text-cyan-200 hover:border-cyan-400/60 transition-all cursor-pointer z-10"
            title="Inspect Installations Across Distributed Nodes"
          >
            <Server className="w-3 h-3 text-cyan-400" />
            <span className="text-[8px] font-black tracking-wider uppercase">
              {game.installations.length} {game.installations.length === 1 ? 'Node' : 'Nodes'}
            </span>
          </button>
        )}
      </div>

      {/* Info */}
      <div className="p-4 xl:p-5 space-y-3 xl:space-y-3.5 flex-1 flex flex-col justify-between">
        <div className="space-y-2">
          <div onClick={handleLaunch} className="min-h-10 cursor-pointer">
            <h4 className="text-sm xl:text-base font-black text-white tracking-tight group-hover:text-neon-green transition-colors truncate leading-tight">
              {game.name}
            </h4>
            <p className="text-[9px] xl:text-[10px] font-bold text-zinc-500 uppercase tracking-widest mt-0.5">
              {isLauncher ? 'PLATFORM' : (game.genre === 'N/A' || !game.genre ? 'GAME' : game.genre)}
            </p>
          </div>

          {/* Hardware Feature Badges (NVIDIA DLSS, Frame Gen, RTX, Reflex, HDR, FSR) */}
          {!isLauncher && game.features && game.features.length > 0 && (
            <div className="flex gap-1 flex-wrap pt-0.5">
              {game.features.map((feat) => {
                const f = feat.toUpperCase();
                let colorClass = 'bg-white/5 text-zinc-300 border-white/10';
                let IconComp = Cpu;
                if (f.includes('DLSS') || f.includes('FRAME_GEN') || f.includes('FRAME GEN')) {
                  colorClass = 'bg-neon-yellow/10 text-neon-yellow border-neon-yellow/30 shadow-[0_0_8px_rgba(223,255,0,0.12)]';
                  IconComp = f.includes('FRAME') ? Layers : Sparkles;
                } else if (f.includes('RTX') || f.includes('RAY_TRACING') || f.includes('PATH_TRACING')) {
                  colorClass = 'bg-neon-green/10 text-neon-green border-neon-green/30 shadow-[0_0_8px_rgba(118,185,0,0.12)]';
                  IconComp = Flame;
                } else if (f.includes('REFLEX')) {
                  colorClass = 'bg-amber-500/10 text-amber-400 border-amber-500/30';
                  IconComp = Zap;
                } else if (f.includes('HDR')) {
                  colorClass = 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30';
                  IconComp = Sun;
                } else if (f.includes('FSR')) {
                  colorClass = 'bg-rose-500/10 text-rose-300 border-rose-500/30';
                  IconComp = Cpu;
                }
                const label = feat.replace('_', ' ');
                return (
                  <span
                    key={feat}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border ${colorClass}`}
                  >
                    <IconComp className="w-2.5 h-2.5 shrink-0" />
                    <span>{label}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Multi-Disc Switcher */}
        {game.discs && game.discs.length > 1 && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-[9px] my-1">
            <span className="text-purple-300 font-bold flex items-center gap-1.5 shrink-0">
              <Disc3 className="w-3 h-3 text-purple-400 shrink-0" />
              <span>Multi-Disc:</span>
            </span>
            <select
              value={selectedDisc}
              onChange={(e) => setSelectedDisc(e.target.value)}
              className="px-2 py-0.5 rounded bg-black/60 border border-white/10 text-[9px] font-mono text-zinc-200 focus:outline-none focus:border-purple-400 cursor-pointer"
            >
              {game.discs.map((d) => (
                <option key={d.path} value={d.path} className="bg-zinc-950 text-white">
                  {d.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Action Button */}
        <div className="flex items-center gap-2 pt-2 border-t border-white/5">
          <button
            aria-label="button"
            type="button"
            onClick={handleLaunch}
            disabled={!launchUri}
            className={`flex-1 flex items-center justify-center gap-2 py-2 xl:py-2.5 px-3 xl:px-4 rounded-xl font-black text-[10px] xl:text-[11px] uppercase tracking-widest transition-all cursor-pointer ${
              launchUri
                ? 'bg-white/10 hover:bg-neon-green text-white hover:text-black shadow-lg hover:shadow-[0_0_20px_rgba(118,185,0,0.4)]'
                : 'bg-white/5 text-zinc-600 border border-white/5 cursor-not-allowed'
            }`}
          >
            {game.is_emulated ? (
              game.exe_path ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play ROM</span>
                </>
              ) : (
                <>
                  <Gamepad2 className="w-3.5 h-3.5 text-purple-400" />
                  <span>Setup {game.emulator_name || 'Emulator'}</span>
                </>
              )
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{launchUri ? (isLauncher ? 'Launch Platform' : 'Execute') : 'Unavailable'}</span>
              </>
            )}
          </button>

          {game.installations && game.installations.length > 1 && (
            <button
              aria-label="button"
              type="button"
              onClick={() => onOpenInstallations?.({
                title: game.name,
                coverUrl,
                primaryGenre: game.genre,
                installations: game.installations || [],
              })}
              className="px-3 py-2 bg-white/5 hover:bg-white/10 text-cyan-400 border border-white/10 hover:border-cyan-500/40 rounded-xl transition-all text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              title="Inspect All Node Installations"
            >
              <Server className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
});
GameCard.displayName = 'GameCard';

// ── Scanning Dashboard ─────────────────────────────────────────────────────────
interface ScanningDashboardProps {
  scanProgress: number;
  scanStatus: string;
  gpuName: string;
  isRtxGpu: boolean;
  scanLogs: { time: string; message: string }[];
  onRunInBackground?: () => void;
}

const ScanningDashboard: React.FC<ScanningDashboardProps> = ({ scanProgress, scanStatus, gpuName, isRtxGpu, scanLogs, onRunInBackground }) => {
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (scanProgress / 100) * circumference;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8"
    >
      <div className="bg-black/30 backdrop-blur-xl border border-white/10 rounded-3xl p-6 sm:p-10 flex flex-col items-center max-w-xl w-full shadow-[0_0_80px_rgba(118,185,0,0.1)]">
        {/* Progress Gauge */}
        <div className="relative w-36 h-36 sm:w-44 sm:h-44 flex items-center justify-center mb-6">
          <svg className="w-full h-full -rotate-90">
            <circle cx="50%" cy="50%" r={radius} className="stroke-white/5" strokeWidth="8" fill="transparent" />
            <circle
              cx="50%"
              cy="50%"
              r={radius}
              className="stroke-neon-green transition-all duration-300 ease-out"
              strokeWidth="8"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              fill="transparent"
            />
          </svg>
          <div className="absolute flex flex-col items-center justify-center">
            <span className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tighter">
              {scanProgress}%
            </span>
            <span className="text-[8px] sm:text-[9px] font-black text-neon-green tracking-widest uppercase mt-0.5">
              Analyzing
            </span>
          </div>
        </div>

        {/* Current status */}
        <h3 className="text-xs sm:text-sm font-black tracking-[0.25em] text-white uppercase text-center mb-1">
          Deep Registry & Filesystem Harvest
        </h3>
        <p className="text-[9px] sm:text-[10px] font-bold text-zinc-400 uppercase tracking-widest text-center truncate max-w-full px-4 mb-6">
          {scanStatus}
        </p>

        {/* Hardware & Cloud Sync Badges */}
        <div className="grid grid-cols-2 gap-3 w-full mb-6">
          <div className="bg-white/5 border border-white/5 rounded-xl p-3 flex items-start gap-3 min-w-0">
            <Cpu className="w-4 h-4 text-neon-yellow mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[8px] font-bold text-zinc-500 uppercase tracking-widest">Host GPU</div>
              <div className="text-[10px] font-black text-white uppercase tracking-wider truncate" title={gpuName || 'Standard GPU'}>{gpuName || 'Standard GPU'}</div>
              <div className="text-[8px] font-bold text-neon-yellow uppercase tracking-widest mt-0.5 truncate">{isRtxGpu ? 'RTX Framework Active' : 'Standard Framework'}</div>
            </div>
          </div>
          <div className="bg-white/5 border border-white/5 rounded-xl p-3 flex items-start gap-3 min-w-0">
            <Shield className="w-4 h-4 text-neon-green mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[8px] font-bold text-zinc-500 uppercase tracking-widest">Database Node</div>
              <div className="text-[10px] font-black text-white uppercase tracking-wider truncate" title="Supabase Core">Supabase Core</div>
              <div className="text-[8px] font-bold text-neon-green uppercase tracking-widest mt-0.5 truncate">E2E Shield Active</div>
            </div>
          </div>
        </div>

        {/* Live log stream */}
        <div className="w-full bg-black/50 border border-white/5 rounded-2xl p-3.5 space-y-1.5 font-mono text-[9px]">
          <div className="flex items-center gap-2 text-zinc-500 text-[8px] font-bold tracking-widest uppercase border-b border-white/5 pb-1.5 mb-2">
            <Terminal className="w-3 h-3 text-neon-green" />
            <span>Real-time Discovery Telemetry</span>
          </div>
          <div className="space-y-1 max-h-24 overflow-hidden flex flex-col justify-end">
            {scanLogs.length === 0 ? (
              <div className="text-zinc-600 italic">Initializing scanner threads...</div>
            ) : (
              scanLogs.map((log, idx) => (
                <div key={idx} className="flex items-center gap-2 truncate">
                  <span className="text-zinc-600 select-none">[{log.time}]</span>
                  <span className={idx === scanLogs.length - 1 ? "text-neon-green font-bold" : "text-zinc-400"}>
                    {log.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Run in background button */}
        {onRunInBackground && (
          <button
            aria-label="Run in background"
            type="button"
            onClick={onRunInBackground}
            className="mt-6 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 text-zinc-400 hover:text-white text-[9px] font-black uppercase tracking-widest rounded-xl transition-all shadow-sm cursor-pointer"
          >
            Run in Background
          </button>
        )}
      </div>
    </motion.div>
  );
};

const CacheLoadingScreen: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center p-8">
    <div className="bg-black/20 backdrop-blur-md border border-white/5 rounded-3xl p-10 flex flex-col items-center max-w-md w-full shadow-[0_0_50px_rgba(118, 185, 0,0.05)]">
      <div className="relative w-20 h-20 flex items-center justify-center mb-6">
        <div className="absolute inset-0 rounded-full border-t border-neon-green animate-spin [animation-duration:1.5s]" />
        <div className="absolute inset-2 rounded-full border-b border-indigo-500 animate-spin [animation-duration:2s]" />
        <img src="./logo.png" className="w-10 h-10 object-contain animate-pulse" alt="Mission Control Logo" />
      </div>
      <h3 className="text-sm font-black tracking-[0.3em] text-white uppercase text-center mb-2">
        Retrieving Neural Archive
      </h3>
      <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest text-center leading-relaxed">
        Establishing connection with secure DB node and fetching local game profiles.
      </p>
    </div>
  </div>
);

// ── Cyber Filter Dropdown Component ───────────────────────────────────────────
interface CyberFilterDropdownOption {
  value: string;
  label: string;
}

interface CyberFilterDropdownProps {
  label: string;
  icon: React.ReactNode;
  value: string;
  options: CyberFilterDropdownOption[];
  onChange: (val: string) => void;
  accent?: 'green' | 'yellow';
}

const CyberFilterDropdown: React.FC<CyberFilterDropdownProps> = ({
  label,
  icon,
  value,
  options,
  onChange,
  accent = 'green',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  const selectedOption = options.find((o) => o.value === value) || options[0];
  const isCustomActive = value !== 'All';

  const accentStyles = accent === 'yellow' ? {
    btnBorder: isCustomActive ? 'border-neon-yellow/40 bg-neon-yellow/10' : 'border-white/10 hover:border-white/20 bg-black/40',
    btnText: isCustomActive ? 'text-neon-yellow' : 'text-zinc-300 hover:text-white',
    chevron: isCustomActive ? 'text-neon-yellow' : 'text-zinc-500',
    itemActive: 'bg-neon-yellow/15 text-neon-yellow font-black border-l-2 border-neon-yellow',
    itemCheck: 'text-neon-yellow',
    popoverBorder: 'border-neon-yellow/30 shadow-[0_0_25px_rgba(250,204,21,0.15)]',
  } : {
    btnBorder: isCustomActive ? 'border-neon-green/40 bg-neon-green/10' : 'border-white/10 hover:border-white/20 bg-black/40',
    btnText: isCustomActive ? 'text-neon-green' : 'text-zinc-300 hover:text-white',
    chevron: isCustomActive ? 'text-neon-green' : 'text-zinc-500',
    itemActive: 'bg-neon-green/15 text-neon-green font-black border-l-2 border-neon-green',
    itemCheck: 'text-neon-green',
    popoverBorder: 'border-neon-green/30 shadow-[0_0_25px_rgba(118,185,0,0.15)]',
  };

  return (
    <div className="relative inline-flex items-center gap-2 z-40" ref={dropdownRef}>
      <div className="flex items-center gap-1.5 shrink-0 select-none">
        {icon}
        <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest">{label}</span>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className={`flex items-center justify-between gap-2.5 px-3 py-1.5 rounded-xl border text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer min-w-32 sm:min-w-36 ${accentStyles.btnBorder} ${accentStyles.btnText}`}
        >
          <span className="truncate">{selectedOption?.label || value}</span>
          <ChevronDown
            className={`w-3 h-3 shrink-0 transition-transform duration-200 ${accentStyles.chevron} ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {isOpen && (
          <div
            className={`absolute top-full left-0 mt-1.5 min-w-[180px] max-h-56 overflow-y-auto custom-scrollbar bg-[#0d0e15] border ${accentStyles.popoverBorder} rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.9)] z-50 p-1 flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-150`}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-[9px] uppercase tracking-wider text-left flex items-center justify-between transition-all cursor-pointer ${
                    isSelected
                      ? accentStyles.itemActive
                      : 'text-zinc-400 hover:text-white hover:bg-white/5 font-semibold'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className={`w-3 h-3 shrink-0 ml-2 ${accentStyles.itemCheck}`} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Main Library Content ───────────────────────────────────────────────────────
const GamesLibraryContent: React.FC<GamesPageProps> = ({ state, sendCommand, setMode: _setMode }) => {
  const { isSignedIn, userId } = useAuth();

  // Detect GPU tier for library feature badge coloring
  const gpuCaps = state?.system_specs?.hardware?.gpu_capabilities;
  const gpuName = (state?.system_specs?.hardware?.gpu || state?.gpu_metrics?.gpu_name || '').toLowerCase();
  const driverVersion = state?.gpu_metrics?.driver_version;

  const isNvidiaGpu = gpuCaps
    ? (gpuCaps.brand === 'NVIDIA')
    : !!(gpuName.includes('nvidia') || gpuName.includes('geforce') || gpuName.includes('rtx') || gpuName.includes('gtx') || (driverVersion && driverVersion !== 'Unknown' && driverVersion !== '---'));

  const isRtxGpu = gpuCaps
    ? (gpuCaps.is_rtx ?? false)
    : (isNvidiaGpu && (gpuName.includes('rtx') || gpuName.includes('quadro rtx') || gpuName.includes('titan rtx')));

  const [filter, setFilter] = useState('All');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [selectedFeature, setSelectedFeature] = useState('All');
  const [selectedType, setSelectedType] = useState('All');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('mc_favorite_games');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [recentPlayedIds, setRecentPlayedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('mc_recent_played_games');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const toggleFavorite = (id: string) => {
    setFavoriteIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      try { localStorage.setItem('mc_favorite_games', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const recordLaunched = (id: string) => {
    setRecentPlayedIds(prev => {
      const next = [id, ...prev.filter(x => x !== id)].slice(0, 20);
      try { localStorage.setItem('mc_recent_played_games', JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showNodeManager, setShowNodeManager] = useState(false);
  const [showDiscoverModal, setShowDiscoverModal] = useState(false);
  const [manualModal, setManualModal] = useState<{ mode: 'add' | 'edit'; game?: BackendGame | null } | null>(null);
  const [showEmulatorsModal, setShowEmulatorsModal] = useState(false);
  const [showWineModal, setShowWineModal] = useState(false);
  const [installationsModal, setInstallationsModal] = useState<{ title: string; coverUrl?: string; primaryGenre?: string; installations: GameInstallation[] } | null>(null);
  const { stats: distributedStats, serverOnline: libraryServerOnline } = useDistributedStats(userId);

  // Instant Local-First Cache: Load from localStorage on Frame-0 to eliminate loading screen delay
  const getPersistedGames = useCallback((): BackendGame[] => {
    try {
      const keys = [
        `mc_cached_library_${userId || 'guest'}`,
        'mc_cached_library_guest',
      ];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('mc_cached_library_') && !keys.includes(k)) {
          keys.push(k);
        }
      }
      for (const k of keys) {
        const stored = localStorage.getItem(k);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            let changed = false;
            const sanitized = parsed.map((g: any) => {
              let item = g;
              const nameLower = (g.name || '').toLowerCase();
              const is007 = nameLower.includes('007') && (nameLower.includes('first light') || nameLower.includes('firstlight') || nameLower.includes('light'));
              if (is007) {
                if (!item.icon || item.icon === 'null' || item.icon.includes('firstlight.webp')) {
                  item = { ...item, icon: '/games/007firstlight.png' };
                  changed = true;
                }
                if (item.genre === 'CLASSIC') {
                  item = { ...item, genre: 'ACTION' };
                  changed = true;
                }
              }
              if (item.local_banner && typeof item.local_banner === 'string' && item.local_banner.includes('firstlight.webp')) {
                item = { ...item, local_banner: null };
                changed = true;
              }

              const isMirage = (nameLower.includes('mirage') && (nameLower.includes('assassin') || nameLower.includes('ac '))) || (item.id || '').includes('mirage');
              if (isMirage) {
                if (!item.local_banner || (typeof item.local_banner === 'string' && item.local_banner.includes('2842100'))) {
                  item = { ...item, local_banner: 'https://cdn.cloudflare.steamstatic.com/steam/apps/3035570/header.jpg' };
                  changed = true;
                }
                if (!item.banner_url || (typeof item.banner_url === 'string' && item.banner_url.includes('2842100'))) {
                  item = { ...item, banner_url: 'https://cdn.cloudflare.steamstatic.com/steam/apps/3035570/header.jpg' };
                  changed = true;
                }
                if (!item.cover_url || (typeof item.cover_url === 'string' && (item.cover_url.includes('2842100') || item.cover_url.includes('capsule_616x353')))) {
                  item = { ...item, cover_url: 'https://cdn.cloudflare.steamstatic.com/steam/apps/3035570/library_600x900_2x.jpg' };
                  changed = true;
                }
                if (item.store_app_id === '2842100' || !item.store_app_id) {
                  item = { ...item, store_app_id: '3035570' };
                  changed = true;
                }
              }

              const isRequiemEntry = (
                nameLower.includes('requiem') ||
                nameLower.includes('resident evil 9') ||
                nameLower.includes('biohazard requiem') ||
                nameLower === 're9' ||
                nameLower === 're 9' ||
                (Boolean(item.exe_path) && (item.exe_path.toLowerCase().includes('requiem') || item.exe_path.toLowerCase().includes('re9')))
              );
              if (isRequiemEntry) {
                if (!item.icon || item.icon === 'null' || !item.icon.includes('re-requiem.png')) {
                  item = { ...item, icon: '/games/re-requiem.png' };
                  changed = true;
                }
                if (!item.cover_url || (typeof item.cover_url === 'string' && (item.cover_url.includes('capsule_231x87') || item.cover_url.includes('hero_bg')))) {
                  item = { ...item, cover_url: '/games/re-requiem.png' };
                  changed = true;
                }
                if (item.genre === 'CLASSIC' || !item.genre) {
                  item = { ...item, genre: 'SURVIVAL HORROR' };
                  changed = true;
                }
                if (item.type === 'LAUNCHER') {
                  item = { ...item, type: 'GAME' };
                  changed = true;
                }
              }

              const isLauncherEntry = isLauncherOrPlatform(item);
              if (isLauncherEntry) {
                if (item.genre !== 'PLATFORM' || item.type !== 'LAUNCHER' || (item.features && item.features.length > 0)) {
                  item = { ...item, genre: 'PLATFORM', type: 'LAUNCHER', features: [] };
                  changed = true;
                }
              }

              return item;
            });
            if (changed) {
              try {
                localStorage.setItem(k, JSON.stringify(sanitized));
              } catch (_) {}
            }
            return sanitized;
          }
        }
      }
    } catch { }
    return [];
  }, [userId]);

  const persisted = useMemo(() => getPersistedGames(), [getPersistedGames]);
  const initialGames = (state as any)?.game_library || (persisted.length > 0 ? persisted : []);
  const initialLoaded = (state as any)?.game_library !== undefined || (persisted.length > 0 && hasRealGames(persisted));

  const [games, setGames] = useState<BackendGame[]>(initialGames);
  const [scanStatus, setScanStatus] = useState<string>('idle');
  const [scanProgress, setScanProgress] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [scanLogs, setScanLogs] = useState<{ time: string; message: string }[]>([]);
  const [gamesLoaded, setGamesLoaded] = useState(initialLoaded);

  const lastGamesRequestRef = useRef<number>(0);
  const gamesRequestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAuthStateRef = useRef<string>('');
  const lastUserIdRef = useRef<string | null | undefined>(userId);
  const prevLibraryRef = useRef<any>(null);
  const lastSavedGamesRef = useRef<string>('');

  // Persist library cache to localStorage safely only when content actually changes
  useEffect(() => {
    if (games.length > 0) {
      try {
        const serialized = JSON.stringify(games);
        if (serialized !== lastSavedGamesRef.current) {
          lastSavedGamesRef.current = serialized;
          localStorage.setItem(`mc_cached_library_${userId || 'guest'}`, serialized);
        }
      } catch { }
    }
  }, [games, userId]);

  const handlePlatformChange = (p: string) => setFilter(p);
  const handleGenreChange = (g: string) => setSelectedGenre(g);
  const handleFeatureChange = (f: string) => setSelectedFeature(f);
  const handleTypeChange = (t: string) => setSelectedType(t);
  const handleResetFilters = () => {
    setFilter('All');
    setSelectedGenre('All');
    setSelectedFeature('All');
    setSelectedType('All');
  };

  // Sync game_library and scan state from WebSocket bridge state with change detection to prevent render thrash
  useEffect(() => {
    if (!state) return;
    const s = state as any;
    if (s.game_library !== undefined && s.game_library !== prevLibraryRef.current) {
      prevLibraryRef.current = s.game_library;
      const dedupedMap = new Map<string, any>();
      for (const g of (s.game_library || [])) {
        if (String((g as any).classification || '').toUpperCase() === 'UNKNOWN') {
          continue;
        }
        const isLauncher = isLauncherOrPlatform(g);
        const processed = isLauncher
          ? { ...g, genre: 'PLATFORM', type: 'LAUNCHER', features: [] }
          : g;

        const normTitle = (g.name || '')
          .toLowerCase()
          .replace(/[™®\u2122\u00ae]/g, '')
          .replace(/[^a-z0-9]/g, '');

        const key = isLauncher ? `launcher_${normTitle}` : `game_${normTitle}`;
        if (!dedupedMap.has(key)) {
          dedupedMap.set(key, processed);
        } else {
          const existing = dedupedMap.get(key);
          const combinedFeatures = Array.from(new Set([...(existing.features || []), ...(processed.features || [])]));
          const existingInst = (existing.installations && existing.installations.length > 0)
            ? existing.installations.map(normalizeInstallation)
            : (existing.platform ? [normalizeInstallation(existing)] : []);
          const newInst = (processed.installations && processed.installations.length > 0)
            ? processed.installations.map(normalizeInstallation)
            : (processed.platform ? [normalizeInstallation(processed)] : []);
          const preferNew = (processed.platform === 'Steam' && existing.platform !== 'Steam') ||
            (Boolean(processed.exe_path) && !existing.exe_path);
          const chosen = preferNew ? { ...processed } : { ...existing };
          chosen.features = combinedFeatures;
          const mergedInst = [...existingInst];
          for (const ni of newInst) {
            const niStore = (ni.store || '').toLowerCase();
            const niPath = ni.installPath || ni.exePath || '';
            if (!mergedInst.some((ei: any) => {
              const eiStore = (ei.store || '').toLowerCase();
              const eiPath = ei.installPath || ei.exePath || '';
              return eiStore === niStore && (eiPath === niPath || (!eiPath && !niPath));
            })) {
              mergedInst.push(ni);
            }
          }
          chosen.installations = mergedInst;
          dedupedMap.set(key, chosen);
        }
      }
      const newGames = Array.from(dedupedMap.values());
      setGames(newGames);
      setGamesLoaded(true);
    }
    if (s.scan_state) {
      const status = s.scan_state.status || 'idle';
      const progress = s.scan_state.progress || 0;
      const running = s.scan_state.is_running || false;
      setScanStatus(prev => prev !== status ? status : prev);
      setScanProgress(prev => prev !== progress ? progress : prev);
      setIsScanning(prev => prev !== running ? running : prev);
    }
  }, [state]);

  // Track scanning logs
  useEffect(() => {
    if (!isScanning) {
      if (scanStatus === 'Complete') {
        const timer = setTimeout(() => setScanLogs([]), 2000);
        return () => clearTimeout(timer);
      } else {
        setScanLogs([]);
      }
      return;
    }
    if (scanStatus && scanStatus !== 'idle') {
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setScanLogs(prev => {
        if (prev.length > 0 && prev[prev.length - 1].message === scanStatus) {
          return prev;
        }
        return [...prev, { time, message: scanStatus }].slice(-10);
      });
    }
  }, [scanStatus, isScanning]);

  // Push scan progress to Windows Taskbar Icon
  useEffect(() => {
    if ((window as any).electronAPI?.setProgressBar) {
      if (isScanning) {
        (window as any).electronAPI.setProgressBar(scanProgress / 100);
      } else {
        (window as any).electronAPI.setProgressBar(-1);
      }
    }
  }, [isScanning, scanProgress]);

  // On login, user change, or sign out: load games (with debouncing to prevent request spam)
  useEffect(() => {
    const s = state as any;
    const authKey = `${isSignedIn ? '1' : '0'}_${userId || 'guest'}`;
    const isNewAuthState = lastAuthStateRef.current !== authKey;

    if (isNewAuthState) {
      lastAuthStateRef.current = authKey;
      const persistedNow = getPersistedGames();
      if (persistedNow.length > 0) {
        setGames(persistedNow);
        setGamesLoaded(hasRealGames(persistedNow));
      } else if (isSignedIn) {
        setGamesLoaded(false);
      }

      const prevUserId = lastUserIdRef.current;
      if (prevUserId !== undefined && prevUserId !== userId) {
        setIsScanning(false);
        setScanProgress(0);
        setScanStatus('idle');
        setScanLogs([]);
      }
      lastUserIdRef.current = userId;
    }

    const hasAnyRealGames = hasRealGames(s?.game_library) || hasRealGames(games);
    const isScanActive = Boolean(s?.scan_state?.is_running);

    if (s?.game_library !== undefined && (hasAnyRealGames || !isScanActive)) {
      setGamesLoaded(true);
      if (gamesRequestTimeoutRef.current) {
        clearTimeout(gamesRequestTimeoutRef.current);
        gamesRequestTimeoutRef.current = null;
      }
    } else if (!isScanActive && !gamesLoaded && (isNewAuthState || s?.game_library === undefined)) {
      const now = Date.now();
      if (now - lastGamesRequestRef.current > 2000) {
        lastGamesRequestRef.current = now;

        // Query local backend immediately
        sendCommand('get_cached_games', { userId: userId || undefined });
        sendCommand('get_emulation_state');

        // If distributed server is online, fetch with strict 1.5s timeout
        if (libraryServerOnline && userId) {
          const controller = new AbortController();
          const timerId = setTimeout(() => controller.abort(), 1500);

          fetchWithFailover(`/api/games?installed_only=true&clerk_id=${encodeURIComponent(userId)}`, { signal: controller.signal })
            .then((res: Response) => res.json())
            .then((data: any) => {
              clearTimeout(timerId);
              if (data && Array.isArray(data.games) && data.games.length > 0) {
                const mappedGames: BackendGame[] = data.games.map((g: any) => {
                  const firstInst = g.installations?.[0];
                  return {
                    id: firstInst?.storeAppId || g.id,
                    name: g.title || g.name,
                    platform: firstInst?.store || (Array.isArray(g.platforms) ? g.platforms[0] : g.platforms) || 'Local',
                    genre: g.primaryGenre || g.primary_genre || g.genre || 'Action',
                    features: g.features || [],
                    tags: g.tags || [],
                    type: g.type || 'game',
                    install_path: firstInst?.installPath || firstInst?.install_path,
                    exe_path: firstInst?.exePath || firstInst?.exe_path,
                    icon: g.cover_url || g.coverUrl,
                    local_banner: g.banner_url || g.bannerUrl,
                    installations: Array.isArray(g.installations) ? g.installations.map(normalizeInstallation) : undefined,
                  };
                });
                setGames(mappedGames);
                setGamesLoaded(true);
              }
            })
            .catch(() => {
              clearTimeout(timerId);
            });
        }
      }

      if (!gamesRequestTimeoutRef.current) {
        gamesRequestTimeoutRef.current = setTimeout(() => {
          gamesRequestTimeoutRef.current = null;
          const currentState = state as any;
          if (currentState?.game_library === undefined && !currentState?.scan_state?.is_running && Date.now() - lastGamesRequestRef.current > 2000) {
            lastGamesRequestRef.current = Date.now();
            sendCommand('get_cached_games', { userId: userId || undefined });
          }
        }, 2000);
      }
    }

    return () => {
      if (gamesRequestTimeoutRef.current) {
        clearTimeout(gamesRequestTimeoutRef.current);
        gamesRequestTimeoutRef.current = null;
      }
    };
  }, [state, userId, isSignedIn, games.length, gamesLoaded, sendCommand, libraryServerOnline, getPersistedGames]);

  // On sign-out, switch to guest cache without blanking out locally installed games
  useEffect(() => {
    if (!isSignedIn) {
      const guestGames = getPersistedGames();
      if (guestGames.length > 0) {
        setGames(guestGames);
      }
      setScanStatus('idle');
      setScanProgress(0);
      setIsScanning(false);
      setScanLogs([]);
    }
  }, [isSignedIn, getPersistedGames]);

  const triggerFullScan = () => {
    setScanStatus('Starting scan...');
    setScanProgress(0);
    setIsScanning(true);
    setGames([]);
    sendCommand('scan_games', { userId: userId || undefined });
  };

  // Platform filter tabs
  const platforms = useMemo(() => {
    const unique = [...new Set(games.map(g => g.platform))].filter(Boolean);
    return unique;
  }, [games]);

  // Genre dynamic options
  const genres = useMemo(() => {
    const unique = [...new Set(games.map(g => g.genre))].filter((g): g is string => Boolean(g));
    return unique.sort();
  }, [games]);

  const genreOptions = useMemo(() => [
    { value: 'All', label: 'All Genres' },
    ...genres.map(g => ({ value: g, label: g }))
  ], [genres]);

  const techOptions = useMemo(() => [
    { value: 'All', label: 'All Tech' },
    { value: 'DLSS', label: 'Nvidia DLSS' },
    { value: 'RTX', label: 'Nvidia RTX' },
    { value: 'REFLEX', label: 'Nvidia Reflex' },
    { value: 'LEGACY', label: 'Nvidia Legacy (GTX)' },
  ], []);

  // Quick type counts
  const launchersCount = useMemo(
    () => games.filter(g => isLauncherOrPlatform(g)).length,
    [games]
  );
  const emulatedCount = useMemo(
    () => games.filter(g => g.is_emulated || g.type?.toUpperCase() === 'EMULATED' || g.type?.toUpperCase() === 'EMULATION').length,
    [games]
  );
  const gamesOnlyCount = Math.max(0, games.length - launchersCount - emulatedCount);

  // Memoized Fuse instance
  const fuse = useMemo(() => {
    return new Fuse(games, {
      keys: [
        { name: 'name', weight: 0.7 },
        { name: 'platform', weight: 0.2 },
        { name: 'genre', weight: 0.1 },
      ],
      threshold: 0.4,
      ignoreLocation: true,
      minMatchCharLength: 2,
    });
  }, [games]);

  // Local Filtering
  const filteredGames = useMemo(() => {
    let result = games;

    if (filter !== 'All') {
      result = result.filter(g => g.platform === filter);
    }

    if (selectedGenre !== 'All') {
      result = result.filter(g => g.genre?.toUpperCase() === selectedGenre.toUpperCase());
    }

    if (selectedFeature !== 'All') {
      if (selectedFeature.toUpperCase() === 'LEGACY') {
        result = result.filter(g =>
          g.features?.some(f => ['LEGACY', 'PHYSX', 'ANSEL'].includes(f.toUpperCase())) ||
          (g.features?.some(f => f.toUpperCase() === 'REFLEX') && !g.features?.some(f => f.toUpperCase() === 'DLSS'))
        );
      } else {
        result = result.filter(g => g.features?.some(f => f.toUpperCase() === selectedFeature.toUpperCase()));
      }
    }

    if (selectedType !== 'All') {
      if (selectedType === 'GAME') {
        result = result.filter(g =>
          !g.is_emulated &&
          g.type?.toUpperCase() !== 'EMULATED' &&
          g.type?.toUpperCase() !== 'EMULATION' &&
          !isLauncherOrPlatform(g)
        );
      } else if (selectedType === 'LAUNCHER') {
        result = result.filter(g => isLauncherOrPlatform(g));
      } else if (selectedType === 'EMULATION') {
        result = result.filter(g =>
          Boolean(g.is_emulated) ||
          g.type?.toUpperCase() === 'EMULATED' ||
          g.type?.toUpperCase() === 'EMULATION'
        );
      } else if (selectedType === 'FAVORITES') {
        result = result.filter(g => favoriteIds.includes(String(g.id || g.name)));
      } else if (selectedType === 'RECENTLY_PLAYED') {
        result = result.filter(g => recentPlayedIds.includes(String(g.id || g.name)));
      } else if (selectedType === 'RECENTLY_ADDED') {
        result = result.filter(g => !isLauncherOrPlatform(g)).slice(-12).reverse();
      }
    }

    if (searchQuery.trim()) {
      result = fuse.search(searchQuery.trim()).map(r => r.item);
      // Re-apply platform & type constraints if search is active
      if (filter !== 'All') result = result.filter(g => g.platform === filter);
      if (selectedType === 'GAME') {
        result = result.filter(g =>
          !g.is_emulated &&
          g.type?.toUpperCase() !== 'EMULATED' &&
          g.type?.toUpperCase() !== 'EMULATION' &&
          !isLauncherOrPlatform(g)
        );
      } else if (selectedType === 'LAUNCHER') {
        result = result.filter(g => isLauncherOrPlatform(g));
      } else if (selectedType === 'EMULATION') {
        result = result.filter(g =>
          Boolean(g.is_emulated) ||
          g.type?.toUpperCase() === 'EMULATED' ||
          g.type?.toUpperCase() === 'EMULATION'
        );
      } else if (selectedType === 'FAVORITES') {
        result = result.filter(g => favoriteIds.includes(String(g.id || g.name)));
      } else if (selectedType === 'RECENTLY_PLAYED') {
        result = result.filter(g => recentPlayedIds.includes(String(g.id || g.name)));
      } else if (selectedType === 'RECENTLY_ADDED') {
        result = result.filter(g => !isLauncherOrPlatform(g)).slice(-12).reverse();
      }
    }

    return result;
  }, [games, filter, selectedGenre, selectedFeature, selectedType, searchQuery, fuse]);

  const LIBRARY_TAB_ORDER = ['ALL', 'GAME', 'EMULATED', 'LAUNCHER', 'FAVORITE', 'RECENTLY_PLAYED'] as const;

  const {
    connected: gamepadConnected,
    glyphs: gamepadGlyphs,
    confirmIsEast: gamepadConfirmIsEast,
    focusedIndex: gamepadFocusIndex,
  } = useGamepadNavigation({
    itemCount: filteredGames.length,
    columns: 3,
    enabled: !manualModal && !installationsModal && !showEmulatorsModal && !showDiscoverModal && !showNodeManager && !showWineModal,
    onSelect: (idx) => {
      const target = filteredGames[idx];
      if (!target) return;
      const exePath = target.exe_path || (target as any).launch_uri || (target as any).path;
      if (exePath) {
        sendCommand('launch_game', { exe_path: exePath, game_id: String(target.id || target.name) });
        recordLaunched(String(target.id || target.name));
      }
    },
    onSearch: () => {
      const input = document.querySelector<HTMLInputElement>('input[placeholder*="Search neural game archive"]');
      input?.focus();
    },
    onPrevTab: () => {
      const cur = LIBRARY_TAB_ORDER.indexOf(selectedType as any);
      const next = cur <= 0 ? LIBRARY_TAB_ORDER.length - 1 : cur - 1;
      setSelectedType(LIBRARY_TAB_ORDER[next]);
    },
    onNextTab: () => {
      const cur = LIBRARY_TAB_ORDER.indexOf(selectedType as any);
      const next = cur < 0 || cur >= LIBRARY_TAB_ORDER.length - 1 ? 0 : cur + 1;
      setSelectedType(LIBRARY_TAB_ORDER[next]);
    },
  });

  return (
    <div className="flex-1 p-4 sm:p-6 xl:p-8 2xl:p-10 flex flex-col overflow-y-auto custom-scrollbar gap-y-4 sm:gap-y-6 xl:gap-y-8">

      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 sm:gap-4">
        <div className="shrink-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-2xl sm:text-3xl xl:text-4xl font-black text-white tracking-tighter">GAME INTELLIGENCE</h2>
            {gamepadConnected && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neon-green/10 border border-neon-green/30 text-[9px] font-mono font-black uppercase tracking-wider text-neon-green">
                <span className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
                {gamepadGlyphs.label} · {gamepadConfirmIsEast ? gamepadGlyphs.east.label : gamepadGlyphs.south.label} Play · {gamepadGlyphs.north.label} Search · {gamepadGlyphs.lb}/{gamepadGlyphs.rb} Tabs
              </span>
            )}
          </div>
          <p className="text-[10px] sm:text-xs xl:text-sm font-bold text-zinc-500 uppercase tracking-[0.3em] mt-0.5">
            Neural Library Orchestration
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 xl:justify-end">
          {/* Manual Add Game button */}
          <button
            id="add-manual-game-btn"
            type="button"
            onClick={() => setManualModal({ mode: 'add', game: null })}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 xl:px-4 py-2 sm:py-2.5 bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 hover:border-neon-green/40 text-zinc-200 hover:text-neon-green font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl transition-all duration-150 cursor-pointer shrink-0"
            title="Manually add a repack, standalone, or custom game"
          >
            <Plus className="w-3.5 h-3.5 xl:w-4 xl:h-4" />
            <span className="whitespace-nowrap">Add Game</span>
          </button>

          {/* Web Discovery button — always accessible */}
          <button
            id="discover-games-btn"
            type="button"
            onClick={() => setShowDiscoverModal(true)}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 xl:px-4 py-2 sm:py-2.5 bg-neon-green/10 hover:bg-neon-green/20 active:scale-95 border border-neon-green/30 hover:border-neon-green/50 text-neon-green font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl transition-all duration-150 transform-gpu will-change-transform shadow-[0_0_15px_rgba(118,185,0,0.15)] hover:shadow-[0_0_22px_rgba(118,185,0,0.3)] cursor-pointer shrink-0"
            title="Search and add games from Steam, Epic, GOG, and RAWG"
          >
            <Globe className="w-3.5 h-3.5 xl:w-4 xl:h-4 transition-transform duration-200 group-hover:rotate-12" />
            <span className="whitespace-nowrap">Discover from Web</span>
          </button>

          {/* Node Manager button — always accessible */}
          <button
            id="manage-nodes-btn"
            type="button"
            onClick={() => setShowNodeManager(true)}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 xl:px-4 py-2 sm:py-2.5 bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 hover:border-white/20 text-zinc-300 hover:text-white font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl transition-all duration-150 transform-gpu will-change-transform hover:shadow-[0_0_18px_rgba(255,255,255,0.06)] cursor-pointer shrink-0"
            title="Manage Local & Remote Cluster Nodes"
          >
            <Server className="w-3.5 h-3.5 xl:w-4 xl:h-4 transition-transform duration-200 group-hover:scale-110" />
            <span className="whitespace-nowrap">Manage Nodes</span>
          </button>

          {/* Emulators & ROMs button — always accessible */}
          <button
            id="emulators-roms-btn"
            type="button"
            onClick={() => setShowEmulatorsModal(true)}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 xl:px-4 py-2 sm:py-2.5 bg-purple-500/10 hover:bg-purple-500/20 active:scale-95 border border-purple-500/30 hover:border-purple-500/50 text-purple-300 hover:text-purple-100 font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl transition-all duration-150 transform-gpu will-change-transform shadow-[0_0_15px_rgba(168,85,247,0.15)] hover:shadow-[0_0_22px_rgba(168,85,247,0.3)] cursor-pointer shrink-0"
            title="Configure Emulators and Scan ROM Folders"
          >
            <Gamepad2 className="w-3.5 h-3.5 xl:w-4 xl:h-4 text-purple-400 transition-transform duration-200 group-hover:scale-110" />
            <span className="whitespace-nowrap">Emulators & ROMs</span>
            {state?.emulation_state && (
              <span className="px-1.5 py-0.5 bg-purple-500/20 text-purple-300 text-[8px] xl:text-[9px] rounded-md font-mono font-bold">
                {state.emulation_state.installed_count ?? (state.emulation_state.emulators || []).filter(e => e.is_installed).length}
              </span>
            )}
          </button>

          {/* Wine & Proton Launcher button */}
          <button
            id="wine-proton-btn"
            type="button"
            onClick={() => setShowWineModal(true)}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 xl:px-4 py-2 sm:py-2.5 bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 border border-rose-500/30 hover:border-rose-500/50 text-rose-300 hover:text-rose-100 font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl transition-all duration-150 transform-gpu will-change-transform shadow-[0_0_15px_rgba(244,63,94,0.15)] hover:shadow-[0_0_22px_rgba(244,63,94,0.3)] cursor-pointer shrink-0"
            title="Configure Wine & Proton Runners and Prefixes"
          >
            <Layers className="w-3.5 h-3.5 xl:w-4 xl:h-4 text-rose-400 transition-transform duration-200 group-hover:scale-110" />
            <span className="whitespace-nowrap">Wine &amp; Proton</span>
            {state?.wine_proton_state && (
              <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-300 text-[8px] xl:text-[9px] rounded-md font-mono font-bold">
                {state.wine_proton_state.installed_count}
              </span>
            )}
          </button>

          {/* Scan progress indicator */}
          {isScanning && (
            <div className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 bg-neon-green/10 border border-neon-green/20 rounded-xl max-w-full shrink-0">
              <Loader2 className="w-3.5 h-3.5 xl:w-4 xl:h-4 text-neon-green animate-spin shrink-0" />
              <span className="text-[10px] xl:text-xs font-black text-neon-green uppercase tracking-wider truncate">
                {scanProgress}% — {scanStatus}
              </span>
            </div>
          )}
          {scanStatus === 'done' && (
            <div className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 bg-neon-yellow/10 border border-neon-yellow/20 rounded-xl max-w-full shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 xl:w-4 xl:h-4 text-neon-yellow shrink-0" />
              <span className="text-[10px] xl:text-xs font-black text-neon-yellow uppercase tracking-wider truncate">
                {games.length} Games Found
              </span>
            </div>
          )}

          <button aria-label="button" type="button"
            onClick={triggerFullScan}
            disabled={isScanning}
            className="flex items-center gap-1.5 sm:gap-2 px-4 xl:px-5 py-2 sm:py-2.5 bg-neon-green text-black font-black text-[10px] xl:text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(118,185,0,0.3)] hover:shadow-[0_0_30px_rgba(118,185,0,0.5)] transition-all disabled:opacity-60 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 ${isScanning ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">{isScanning ? 'Scanning...' : 'Full Scan'}</span>
          </button>
        </div>
      </div>

      {/* Multi-Node Cluster Status Bar (Only shown when remote cluster nodes exist) */}
      {distributedStats?.nodes && distributedStats.nodes.length > 1 && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center gap-3 px-4 py-2.5 bg-white/3 border border-white/6 rounded-2xl"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <Server className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest mr-1">Cluster Nodes:</span>
            {distributedStats.nodes.map(n => (
              <span
                key={n.node_id}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-widest transition-all ${
                  n.status === 'online'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                    : 'bg-red-500/10 text-red-400 border-red-500/20 opacity-60'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${n.status === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'}`} />
                {n.name}
              </span>
            ))}
          </div>
        </motion.div>
      )}

      {isScanning && !state?.scan_state?.is_background ? (
        <ScanningDashboard
          scanProgress={scanProgress}
          scanStatus={scanStatus}
          gpuName={gpuName}
          isRtxGpu={isRtxGpu}
          scanLogs={scanLogs}
          onRunInBackground={() => sendCommand('set_scan_background', { is_background: true })}
        />
      ) : !gamesLoaded ? (
        <CacheLoadingScreen />
      ) : (
        <>
          {/* HUD Tactical Filters Console */}
          <div className="relative z-30 bg-white/[0.03] backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 space-y-3 shadow-[0_8px_30px_rgba(0,0,0,0.35)]">
            {/* Row 1: Primary View Tabs (Underline Navigation) */}
            <div className="flex items-center gap-1 sm:gap-2 border-b border-white/10 overflow-x-auto no-scrollbar">
              {[
                { id: 'All', label: 'All', count: games.length },
                { id: 'GAME', label: 'Games', count: gamesOnlyCount },
                { id: 'EMULATION', label: 'Emulation', count: emulatedCount },
                { id: 'LAUNCHER', label: 'Launchers', count: launchersCount },
                { id: 'FAVORITES', label: 'Favorites', count: games.filter(g => favoriteIds.includes(String(g.id || g.name))).length },
                { id: 'RECENTLY_PLAYED', label: 'Recent', count: games.filter(g => recentPlayedIds.includes(String(g.id || g.name))).length },
              ].map(t => {
                const isActive = selectedType === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleTypeChange(t.id)}
                    className={`shrink-0 px-3 pb-2.5 pt-1 text-[10px] font-black uppercase tracking-widest border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      isActive
                        ? 'border-neon-green text-neon-green'
                        : 'border-transparent text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span className={`px-1.5 py-0.5 rounded-md text-[8.5px] font-mono ${
                      isActive ? 'bg-neon-green/15 text-neon-green' : 'bg-white/5 text-zinc-500'
                    }`}>
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Row 2: Search + Filters */}
            <div className="flex items-center gap-2.5 w-full">
              <div className="flex-1 relative min-w-0">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Search neural game archive, platforms, tags, engine types..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-9 bg-black/45 border border-white/10 rounded-xl pl-9 pr-8 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-neon-green/50 transition-all font-medium"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className={`h-9 shrink-0 px-3.5 rounded-xl border text-[10px] font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer ${
                  showAdvanced || selectedGenre !== 'All' || selectedFeature !== 'All'
                    ? 'bg-neon-green/15 border-neon-green/40 text-neon-green'
                    : 'bg-black/40 border-white/10 text-zinc-300 hover:text-white hover:border-white/20'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filters</span>
                {(selectedGenre !== 'All' || selectedFeature !== 'All') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-neon-green" />
                )}
              </button>
            </div>

            {/* Row 3: Compact Store / Platform Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              <span className="text-[8.5px] font-black text-zinc-500 uppercase tracking-widest mr-1.5 shrink-0">
                Store:
              </span>
              <button
                aria-label="All stores"
                type="button"
                onClick={() => handlePlatformChange('All')}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider transition-all border cursor-pointer whitespace-nowrap ${
                  filter === 'All'
                    ? 'bg-white/12 text-white border-white/25'
                    : 'bg-white/[0.03] text-zinc-400 border-white/10 hover:text-zinc-200 hover:bg-white/[0.06]'
                }`}
              >
                All Stores
              </button>
              {platforms.map(p => {
                const style = getPlatformStyle(p);
                const count = games.filter(g => g.platform === p).length;
                return (
                  <button
                    aria-label={p}
                    type="button"
                    key={p}
                    onClick={() => handlePlatformChange(p)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider transition-all border cursor-pointer whitespace-nowrap ${
                      filter === p
                        ? `${style.bg} ${style.text} ${style.border} shadow-md`
                        : 'bg-white/[0.03] text-zinc-400 border-white/10 hover:text-zinc-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    {getPlatformLabel(p)} ({count})
                  </button>
                );
              })}
            </div>

            {/* Tier 2: Collapsible Filters */}
            {showAdvanced && (
              <div className="pt-3 border-t border-white/5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                  {/* Genre Filter */}
                  <CyberFilterDropdown
                    label="Genre:"
                    icon={<Tag className="w-3.5 h-3.5 text-zinc-500" />}
                    value={selectedGenre}
                    options={genreOptions}
                    onChange={handleGenreChange}
                    accent="green"
                  />

                  {/* Hardware Feature / Tech Filter */}
                  <CyberFilterDropdown
                    label="Tech:"
                    icon={<Cpu className="w-3.5 h-3.5 text-neon-yellow" />}
                    value={selectedFeature}
                    options={techOptions}
                    onChange={handleFeatureChange}
                    accent="yellow"
                  />
                </div>

                {/* Reset Filters */}
                {(filter !== 'All' || selectedGenre !== 'All' || selectedFeature !== 'All' || selectedType !== 'All' || searchQuery !== '') && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="flex items-center gap-1.5 text-[9px] font-bold text-zinc-400 hover:text-white uppercase tracking-wider transition-colors ml-auto cursor-pointer"
                  >
                    <RefreshCcw className="w-3 h-3" />
                    <span>Reset Filters</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Games Grid — Ultra-responsive multi-column layout for 1080p, 1440p, and wide screens */}
          {filteredGames.length > 0 ? (
            <div className="relative z-0 isolate grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 min-[2000px]:grid-cols-5 min-[2500px]:grid-cols-6 gap-5 xl:gap-6">
              <AnimatePresence mode="popLayout">
                {filteredGames.map((game, i) => (
                  <div
                    key={`${game.id}-${i}`}
                    ref={(el) => {
                      if (el && gamepadFocusIndex === i) {
                        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                      }
                    }}
                    className={gamepadFocusIndex === i ? 'rounded-3xl ring-2 ring-neon-green shadow-[0_0_24px_rgba(118,185,0,0.35)] transition-all' : ''}
                  >
                    <GameCard
                      game={game}
                      sendCommand={sendCommand}
                      isRtxGpu={isRtxGpu}
                      isNvidiaGpu={isNvidiaGpu}
                      isFavorite={favoriteIds.includes(String(game.id || game.name))}
                      onToggleFavorite={toggleFavorite}
                      onLaunched={recordLaunched}
                      onEditMetadata={(g) => setManualModal({ mode: 'edit', game: g })}
                      onOpenInstallations={setInstallationsModal}
                      onOpenEmulators={() => setShowEmulatorsModal(true)}
                    />
                  </div>
                ))}
              </AnimatePresence>
            </div>
          ) : selectedType === 'EMULATION' ? (
            <div className="py-20 xl:py-28 min-h-[380px] xl:min-h-[460px] flex flex-col items-center justify-center text-zinc-500 border border-purple-500/20 border-dashed rounded-3xl bg-purple-950/5 p-6 xl:p-10 text-center">
              <Gamepad2 className="w-12 h-12 xl:w-16 xl:h-16 mb-4 text-purple-400/50" />
              <h4 className="text-xs sm:text-sm xl:text-base font-black text-white uppercase tracking-widest mb-1.5">
                No Emulated Games or ROMs Found
              </h4>
              <p className="text-[11px] sm:text-xs xl:text-sm text-zinc-400 max-w-lg mb-5 xl:mb-6 leading-relaxed">
                Configure your ROM folders or standalone emulators (RPCS3, PCSX2, Dolphin, DuckStation, Ryujinx, Cemu, RetroArch) to merge console titles directly into your unified library.
              </p>
              <button
                type="button"
                onClick={() => setShowEmulatorsModal(true)}
                className="px-5 xl:px-6 py-2.5 xl:py-3 bg-purple-500/15 border border-purple-500/35 hover:bg-purple-500/25 text-purple-300 hover:text-white rounded-xl text-[10px] xl:text-xs font-black uppercase tracking-widest transition-all cursor-pointer shadow-[0_0_20px_rgba(168,85,247,0.2)] flex items-center gap-2"
              >
                <Gamepad2 className="w-4 h-4" />
                <span>Configure Emulators & Scan ROMs</span>
              </button>
            </div>
          ) : (
            <div className="py-24 xl:py-32 min-h-[380px] xl:min-h-[480px] flex flex-col items-center justify-center text-zinc-600 border border-white/5 border-dashed rounded-3xl bg-white/1 p-6 xl:p-10 text-center">
              <Gamepad2 className="w-10 h-10 xl:w-14 xl:h-14 mb-4 opacity-30 text-white" />
              <p className="text-xs sm:text-sm xl:text-base font-bold tracking-widest uppercase text-zinc-300 mb-2">
                {games.length === 0 ? 'Run a Full Scan to Discover Games' : 'No Results Found'}
              </p>
              <p className="text-[10px] sm:text-xs xl:text-sm text-zinc-500 max-w-md mb-6 leading-relaxed">
                {games.length === 0
                  ? 'Search across local launchers, Steam, Epic Games, EA, Ubisoft, Xbox, or connect your console ROM folders and emulators.'
                  : 'Try adjusting your search criteria, platform filters, or genre selection.'}
              </p>
              {games.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-3 xl:gap-4">
                  <button
                    aria-label="button"
                    type="button"
                    onClick={triggerFullScan}
                    className="px-5 xl:px-6 py-2.5 xl:py-3 bg-neon-green/10 border border-neon-green/30 rounded-xl text-[10px] xl:text-xs font-black text-neon-green hover:bg-neon-green/20 transition-all uppercase tracking-widest cursor-pointer shadow-[0_0_15px_rgba(118,185,0,0.15)] flex items-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5 xl:w-4 xl:h-4" />
                    <span>Start Full Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEmulatorsModal(true)}
                    className="px-5 xl:px-6 py-2.5 xl:py-3 bg-purple-500/10 border border-purple-500/30 rounded-xl text-[10px] xl:text-xs font-black text-purple-300 hover:bg-purple-500/20 transition-all uppercase tracking-widest cursor-pointer shadow-[0_0_15px_rgba(168,85,247,0.15)] flex items-center gap-2"
                  >
                    <Gamepad2 className="w-3.5 h-3.5 xl:w-4 xl:h-4" />
                    <span>Emulators & ROMs Hub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDiscoverModal(true)}
                    className="px-5 xl:px-6 py-2.5 xl:py-3 bg-cyan-500/10 border border-cyan-500/30 rounded-xl text-[10px] xl:text-xs font-black text-cyan-300 hover:bg-cyan-500/20 transition-all uppercase tracking-widest cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.15)] flex items-center gap-2"
                  >
                    <Globe className="w-3.5 h-3.5 xl:w-4 xl:h-4" />
                    <span>Discover from Web</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Node Manager Modal */}
      <AnimatePresence>
        {showNodeManager && <NodeManagerModal onClose={() => setShowNodeManager(false)} sendCommand={sendCommand} />}
      </AnimatePresence>

      {/* Manual Add / Edit Game Modal */}
      <AnimatePresence>
        {manualModal && (
          <ManualGameModal
            mode={manualModal.mode}
            initialGame={manualModal.game}
            sendCommand={sendCommand}
            userId={userId || undefined}
            onClose={() => setManualModal(null)}
          />
        )}
      </AnimatePresence>

      {/* Emulators & ROMs Hub Modal */}
      <AnimatePresence>
        {showEmulatorsModal && (
          <EmulatorsHubModal
            onClose={() => setShowEmulatorsModal(false)}
            emulationState={state?.emulation_state}
            sendCommand={sendCommand}
            userId={userId || undefined}
          />
        )}
      </AnimatePresence>

      {/* Wine & Proton Launcher Modal */}
      <AnimatePresence>
        {showWineModal && (
          <WineProtonModal
            onClose={() => setShowWineModal(false)}
            wineState={state?.wine_proton_state}
            launchStatus={state?.wine_launch_status}
            diagnosticReport={state?.wine_diagnostic_report}
            errorMessage={state?.wine_proton_error}
            libraryGames={games}
            sendCommand={sendCommand}
          />
        )}
      </AnimatePresence>

      {/* Discover Games Modal */}
      <AnimatePresence>
        {showDiscoverModal && (
          <DiscoverGamesModal
            onClose={() => setShowDiscoverModal(false)}
            installedGames={games}
            onGameAdded={() => {
              // Trigger reload or signal update
              sendCommand('get_cached_games', { userId: userId || undefined });
            }}
          />
        )}
      </AnimatePresence>

      {/* Game Installations Modal */}
      <AnimatePresence>
        {installationsModal && (
          <GameInstallationsModal
            gameTitle={installationsModal.title}
            coverUrl={installationsModal.coverUrl}
            primaryGenre={installationsModal.primaryGenre}
            installations={installationsModal.installations}
            onClose={() => setInstallationsModal(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

// ── Protected Page Wrapper ─────────────────────────────────────────────────────
const GamesPage: React.FC<GamesPageProps> = (props) => {
  const { isSignedIn } = useAuth();

  if (isSignedIn) {
    return <GamesLibraryContent {...props} />;
  }

  if (props.mode === 'auth') {
    return <AuthPage onBackToLibrary={() => props.setMode?.('library')} />;
  }

  return <GamesLibraryContent {...props} />;
};

export default GamesPage;
