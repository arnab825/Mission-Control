export type ConsoleType = 'xbox' | 'playstation' | 'nintendo' | 'steamdeck' | 'keyboard';
export type GlyphPreference = 'auto' | ConsoleType;
export type ConfirmButtonMode = 'auto' | 'south' | 'east';
export type ControllerContextMode = 'in_game' | 'outside_games' | 'desktop' | 'overlay' | 'console_mode';

export interface ControllerPreferences {
  glyphPreference: GlyphPreference;
  confirmButton: ConfirmButtonMode;
  desktopModeEnabled: boolean;
}

export interface GlyphSet {
  label: string;
  preview: string;
  south: { label: string; color: string };
  east: { label: string; color: string };
  west: { label: string; color: string };
  north: { label: string; color: string };
  lb: string;
  rb: string;
  lt: string;
  rt: string;
  l3: string;
  r3: string;
  select: string;
  start: string;
  guide: string;
}

export const CONTROLLER_PREFS_KEY = 'mc_controller_prefs';
export const CONTROLLER_PREFS_EVENT = 'mc-controller-prefs-changed';

export const DEFAULT_CONTROLLER_PREFS: ControllerPreferences = {
  glyphPreference: 'auto',
  confirmButton: 'auto',
  desktopModeEnabled: false,
};

export function loadControllerPreferences(): ControllerPreferences {
  if (typeof window === 'undefined') return DEFAULT_CONTROLLER_PREFS;
  try {
    const raw = window.localStorage.getItem(CONTROLLER_PREFS_KEY);
    if (!raw) return DEFAULT_CONTROLLER_PREFS;
    const parsed = JSON.parse(raw);
    return {
      glyphPreference: parsed.glyphPreference || 'auto',
      confirmButton: parsed.confirmButton || 'auto',
      desktopModeEnabled: Boolean(parsed.desktopModeEnabled),
    };
  } catch {
    return DEFAULT_CONTROLLER_PREFS;
  }
}

export function saveControllerPreferences(prefs: ControllerPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONTROLLER_PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(CONTROLLER_PREFS_EVENT, { detail: prefs }));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Detects console/controller family from HTML5 Gamepad API `id` string
 * (USB Vendor IDs and common device name patterns).
 */
export function detectConsoleFromGamepadId(id?: string | null): ConsoleType {
  if (!id) return 'xbox';
  const lower = id.toLowerCase();

  // Sony PlayStation (Vendor 054c)
  if (
    lower.includes('054c') ||
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('sony') ||
    lower.includes('ps5') ||
    lower.includes('ps4')
  ) {
    return 'playstation';
  }

  // Nintendo Switch / Pro / Joy-Con (Vendor 057e)
  if (
    lower.includes('057e') ||
    lower.includes('nintendo') ||
    lower.includes('switch') ||
    lower.includes('pro controller') ||
    lower.includes('joy-con') ||
    lower.includes('joycon')
  ) {
    return 'nintendo';
  }

  // Valve Steam Deck (Vendor 28de)
  if (
    lower.includes('28de') ||
    lower.includes('steam deck') ||
    lower.includes('valve')
  ) {
    return 'steamdeck';
  }

  // Default: Microsoft Xbox / XInput (Vendor 045e) and compatible PC pads
  return 'xbox';
}

export const GLYPH_SETS: Record<ConsoleType, GlyphSet> = {
  xbox: {
    label: 'Xbox',
    preview: 'A B X Y',
    south: { label: 'A', color: '#22c55e' },
    east: { label: 'B', color: '#ef4444' },
    west: { label: 'X', color: '#3b82f6' },
    north: { label: 'Y', color: '#eab308' },
    lb: 'LB',
    rb: 'RB',
    lt: 'LT',
    rt: 'RT',
    l3: 'L3',
    r3: 'R3',
    select: 'View',
    start: 'Menu',
    guide: 'Guide',
  },
  playstation: {
    label: 'PlayStation',
    preview: '✕ ○ □ △',
    south: { label: '✕', color: '#60a5fa' },
    east: { label: '○', color: '#f87171' },
    west: { label: '□', color: '#e879f9' },
    north: { label: '△', color: '#34d399' },
    lb: 'L1',
    rb: 'R1',
    lt: 'L2',
    rt: 'R2',
    l3: 'L3',
    r3: 'R3',
    select: 'Create',
    start: 'Options',
    guide: 'PS',
  },
  nintendo: {
    label: 'Nintendo',
    preview: 'B A Y X',
    south: { label: 'B', color: '#facc15' },
    east: { label: 'A', color: '#ef4444' },
    west: { label: 'Y', color: '#38bdf8' },
    north: { label: 'X', color: '#22c55e' },
    lb: 'L',
    rb: 'R',
    lt: 'ZL',
    rt: 'ZR',
    l3: 'L3',
    r3: 'R3',
    select: '−',
    start: '+',
    guide: 'Home',
  },
  steamdeck: {
    label: 'Steam Deck',
    preview: 'A B X Y',
    south: { label: 'A', color: '#22c55e' },
    east: { label: 'B', color: '#ef4444' },
    west: { label: 'X', color: '#3b82f6' },
    north: { label: 'Y', color: '#eab308' },
    lb: 'L1',
    rb: 'R1',
    lt: 'L2',
    rt: 'R2',
    l3: 'L3',
    r3: 'R3',
    select: 'View',
    start: 'Menu',
    guide: 'Steam',
  },
  keyboard: {
    label: 'Keyboard',
    preview: 'Enter · Esc',
    south: { label: 'Enter', color: '#76b900' },
    east: { label: 'Esc', color: '#ef4444' },
    west: { label: 'X', color: '#3b82f6' },
    north: { label: 'Ctrl+K', color: '#eab308' },
    lb: 'Q',
    rb: 'E',
    lt: 'PgUp',
    rt: 'PgDn',
    l3: 'Shift',
    r3: 'Ctrl',
    select: 'Tab',
    start: 'M',
    guide: 'Win',
  },
};

export interface ConsoleCapability {
  id: 'vibration' | 'haptics' | 'triggers' | 'audio' | 'gyro' | 'touchpad';
  label: string;
  supported: boolean;
  note: string;
}

export function detectConnectionType(id?: string | null): 'Bluetooth' | 'USB' | 'Wireless' | 'Unknown' {
  if (!id) return 'Unknown';
  const lower = id.toLowerCase();
  if (lower.includes('bluetooth') || lower.includes('bt')) return 'Bluetooth';
  if (lower.includes('usb') || lower.includes('wired') || lower.includes('cable')) return 'USB';
  if (lower.includes('wireless') || lower.includes('receiver') || lower.includes('2.4g')) return 'Wireless';
  return 'Unknown';
}

export function getConsoleCapabilities(consoleType: ConsoleType): ConsoleCapability[] {
  switch (consoleType) {
    case 'playstation':
      return [
        { id: 'vibration', label: 'Vibration', supported: true, note: 'Dual-motor rumble' },
        { id: 'haptics', label: 'HD Haptics', supported: true, note: 'DualSense voice-coil (USB)' },
        { id: 'triggers', label: 'Adaptive Triggers', supported: true, note: 'DualSense L2/R2 tension' },
        { id: 'audio', label: 'Speaker & Audio', supported: true, note: 'Built-in mic / speaker & 3.5mm' },
        { id: 'gyro', label: 'Gyro Motion', supported: true, note: '6-axis accelerometer' },
        { id: 'touchpad', label: 'Touchpad', supported: true, note: 'Multi-touch surface' },
      ];
    case 'nintendo':
      return [
        { id: 'vibration', label: 'HD Rumble', supported: true, note: 'Linear resonant actuators' },
        { id: 'haptics', label: 'Haptics', supported: true, note: 'Precision HD rumble pulses' },
        { id: 'triggers', label: 'Adaptive Triggers', supported: false, note: 'Digital ZL/ZR triggers' },
        { id: 'audio', label: 'Speaker & Audio', supported: false, note: 'No built-in controller audio' },
        { id: 'gyro', label: 'Gyro Motion', supported: true, note: 'Integrated motion controls' },
        { id: 'touchpad', label: 'Touchpad', supported: false, note: 'Not available on Switch pads' },
      ];
    case 'steamdeck':
      return [
        { id: 'vibration', label: 'Vibration', supported: true, note: 'Dual LRA motors' },
        { id: 'haptics', label: 'HD Haptics', supported: true, note: 'Trackpad + grip haptics' },
        { id: 'triggers', label: 'Analog Triggers', supported: false, note: 'Standard analog L2/R2' },
        { id: 'audio', label: 'Speaker & Audio', supported: true, note: 'Integrated stereo speakers' },
        { id: 'gyro', label: 'Gyro Motion', supported: true, note: 'Capacitive stick-activated gyro' },
        { id: 'touchpad', label: 'Dual Trackpads', supported: true, note: 'Left & right haptic pads' },
      ];
    case 'xbox':
    default:
      return [
        { id: 'vibration', label: 'Vibration', supported: true, note: 'Dual rumble motors' },
        { id: 'haptics', label: 'Impulse Triggers', supported: true, note: 'Independent LT/RT rumble' },
        { id: 'triggers', label: 'Adaptive Triggers', supported: false, note: 'Not supported on Xbox pads' },
        { id: 'audio', label: 'Headset Audio', supported: true, note: '3.5mm audio jack support' },
        { id: 'gyro', label: 'Gyro Motion', supported: false, note: 'Not built into Xbox pads' },
        { id: 'touchpad', label: 'Touchpad', supported: false, note: 'Not available on Xbox pads' },
      ];
  }
}

export function getEffectiveConsole(preference: GlyphPreference, detected: ConsoleType): ConsoleType {
  return preference === 'auto' ? detected : preference;
}

export function getEffectiveConfirmButton(
  mode: ConfirmButtonMode,
  effectiveConsole: ConsoleType
): 'south' | 'east' {
  if (mode === 'auto') {
    return effectiveConsole === 'nintendo' ? 'east' : 'south';
  }
  return mode;
}

export interface ContextBindingRow {
  id: string;
  action: string;
  buttons: (g: GlyphSet, confirmIsEast: boolean) => Array<{ label: string; color?: string }>;
  keyboard: string;
}

export const CONTEXT_MODE_TABS: Array<{ id: ControllerContextMode; label: string; subtitle: string }> = [
  { id: 'in_game', label: 'In a game', subtitle: 'Hold L3 + R3 and press a button for a shortcut.' },
  { id: 'outside_games', label: 'Outside games', subtitle: 'Inside Mission Control Library while no game is running.' },
  { id: 'desktop', label: 'On the desktop', subtitle: 'When desktop navigation is enabled outside games.' },
  { id: 'overlay', label: 'Overlay open', subtitle: 'While the Mission Control HUD overlay is on screen.' },
  { id: 'console_mode', label: 'Console mode', subtitle: 'Full-screen controller navigation for handhelds & TVs.' },
];

export function getContextBindings(mode: ControllerContextMode): ContextBindingRow[] {
  const confirmBtn = (g: GlyphSet, east: boolean) => (east ? [g.east] : [g.south]);
  const backBtn = (g: GlyphSet, east: boolean) => (east ? [g.south] : [g.east]);

  switch (mode) {
    case 'in_game':
      return [
        { id: 'overlay', action: 'Open the overlay', buttons: (g) => [{ label: g.l3 }, { label: g.r3 }], keyboard: 'Ctrl + Shift + G' },
        { id: 'screenshot', action: 'Take a screenshot', buttons: (g) => [{ label: g.l3 }, { label: g.r3 }, { label: g.rb }], keyboard: 'Ctrl + Alt + P' },
        { id: 'moment', action: 'Mark a moment', buttons: (g) => [g.north], keyboard: 'F10' },
        { id: 'volume', action: 'Volume up / down', buttons: () => [{ label: 'D-Pad ↑/↓' }], keyboard: 'Media Vol' },
      ];
    case 'outside_games':
      return [
        { id: 'move', action: 'Move focus', buttons: () => [{ label: 'D-Pad' }], keyboard: 'Arrows' },
        { id: 'confirm', action: 'Confirm · play', buttons: confirmBtn, keyboard: 'Enter' },
        { id: 'back', action: 'Back · close', buttons: backBtn, keyboard: 'Esc' },
        { id: 'search', action: 'Search everything', buttons: (g) => [g.north], keyboard: 'Ctrl + K' },
        { id: 'actions', action: 'Game actions', buttons: (g) => [g.west], keyboard: '—' },
        { id: 'pages', action: 'Page before / after', buttons: (g) => [{ label: g.lb }, { label: g.rb }], keyboard: 'Q / E' },
        { id: 'scroll', action: 'Scroll', buttons: () => [{ label: 'L Stick' }], keyboard: 'Wheel' },
      ];
    case 'desktop':
      return [
        { id: 'console', action: 'Enter console mode', buttons: (g) => [{ label: `Hold ${g.guide}` }], keyboard: '—' },
        { id: 'overlay', action: 'Open the overlay', buttons: (g) => [{ label: g.l3 }, { label: g.r3 }], keyboard: 'Ctrl + Shift + G' },
        { id: 'pointer', action: 'Move pointer', buttons: () => [{ label: 'R Stick' }], keyboard: 'Mouse' },
        { id: 'click', action: 'Click · right-click', buttons: (g) => [{ label: g.rt }, { label: g.lt }], keyboard: 'Click' },
      ];
    case 'overlay':
      return [
        { id: 'move', action: 'Move focus', buttons: () => [{ label: 'L Stick' }, { label: 'D-Pad' }], keyboard: 'Arrows' },
        { id: 'select', action: 'Select', buttons: confirmBtn, keyboard: 'Enter' },
        { id: 'back', action: 'Back · close', buttons: backBtn, keyboard: 'Esc' },
        { id: 'tabs', action: 'Previous / next tab', buttons: (g) => [{ label: g.lb }, { label: g.rb }], keyboard: 'Q / E' },
        { id: 'moment', action: 'Mark a moment in Notes', buttons: (g) => [g.north], keyboard: '—' },
        { id: 'close', action: 'Close the overlay', buttons: (g) => [{ label: g.l3 }, { label: g.r3 }], keyboard: 'Ctrl + Shift + G' },
      ];
    case 'console_mode':
      return [
        { id: 'open', action: 'Open the game page', buttons: confirmBtn, keyboard: 'Enter' },
        { id: 'play', action: 'Play', buttons: (g) => [g.west], keyboard: 'X' },
        { id: 'back', action: 'Back · sidebar', buttons: backBtn, keyboard: 'Esc' },
        { id: 'search', action: 'Search and filters', buttons: (g) => [g.north], keyboard: 'Y' },
        { id: 'tabs', action: 'Previous / next tab', buttons: (g) => [{ label: g.lb }, { label: g.rb }], keyboard: 'Q / E' },
        { id: 'jump', action: 'Jump by letter', buttons: (g) => [{ label: g.lt }, { label: g.rt }], keyboard: 'PgUp / PgDn' },
        { id: 'menu', action: 'Open the menu', buttons: (g) => [{ label: g.start }], keyboard: 'M' },
        { id: 'move', action: 'Move', buttons: () => [{ label: 'L Stick' }, { label: 'D-Pad' }], keyboard: 'Arrows' },
      ];
  }
}
