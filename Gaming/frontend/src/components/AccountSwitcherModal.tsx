import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useUser, useClerk, useSignIn } from '../lib/safeClerk';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  User,
  LogOut,
  Check,
  Loader2,
  Mail,
  Lock,
  LogIn,
  KeyRound,
  ArrowLeftRight,
  Trash2,
} from 'lucide-react';

import type { TelemetryState } from '../types/telemetry';
import { isDiscordAvatarUrl, isGoogleAvatarUrl } from '../utils/avatarUtils';

interface AccountSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  sendCommand?: (type: string, payload?: any) => void;
  onNavigate?: (page: string, options?: any) => void;
  state?: TelemetryState;
}

export const AccountSwitcherModal: React.FC<AccountSwitcherModalProps> = ({
  isOpen,
  onClose,
  sendCommand,
  onNavigate,
  state
}) => {
  const { user, isSignedIn } = useUser();
  const clerk = useClerk();
  const { isLoaded: isSignInLoaded, signIn } = useSignIn();

  const readCachedUser = React.useCallback(() => {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem('mc_authenticated_user');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }, []);

  const readSavedAccounts = React.useCallback((): any[] => {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = window.localStorage.getItem('mc_saved_accounts');
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }, []);

  const [cachedUser, setCachedUser] = useState<any>(readCachedUser);
  const [savedAccounts, setSavedAccounts] = useState<any[]>(readSavedAccounts);

  React.useEffect(() => {
    const handleUpdate = () => {
      setCachedUser(readCachedUser());
      setSavedAccounts(readSavedAccounts());
    };
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('mc-auth-state-changed', handleUpdate);
    const unsub = (window as any).electronAPI?.onAuthCompleted?.((payload?: any) => {
      if (payload?.userEmail || payload?.userId || payload?.sessionId) {
        const prov = (payload.provider || '').toLowerCase().includes('discord') ? 'discord' : 'google';
        setCachedUser({
          id: payload.userId || '',
          email: payload.userEmail || '',
          username: payload.username || (payload.userEmail ? payload.userEmail.split('@')[0] : 'Guest'),
          firstName: payload.firstName || 'Guest',
          lastName: payload.lastName || '',
          imageUrl: payload.imageUrl || '',
          sessionId: payload.sessionId || '',
          provider: payload.provider || (prov === 'discord' ? 'oauth_discord' : 'oauth_google'),
          externalAccounts: payload.externalAccounts || [{ provider: prov, emailAddress: payload.userEmail }],
        });
        setSavedAccounts(readSavedAccounts());
      } else {
        handleUpdate();
      }
    });
    const unsubCleared = (window as any).electronAPI?.onAuthCleared?.(() => {
      setCachedUser(null);
      setSavedAccounts(readSavedAccounts());
    });
    return () => {
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('mc-auth-state-changed', handleUpdate);
      unsub?.();
      unsubCleared?.();
    };
  }, [readCachedUser, readSavedAccounts]);

  // Request ONLY the authenticated user's authorized linked identities from backend
  React.useEffect(() => {
    if (isOpen && sendCommand) {
      const activeId = cachedUser?.id || user?.id;
      if (activeId) {
        sendCommand('get_user_accounts', { userId: activeId });
      }
    }
  }, [isOpen, sendCommand, cachedUser?.id, user?.id]);

  // Synchronize backend authorized linked accounts (strictly scoped to current userId)
  React.useEffect(() => {
    const activeId = cachedUser?.id || user?.id || '';
    if (Array.isArray(state?.user_accounts)) {
      const scoped = state.user_accounts.filter((a: any) => {
        const owner = a.ownerUserId || a.id || '';
        return !activeId || !owner || owner === activeId;
      });
      setSavedAccounts(scoped);
      try {
        localStorage.setItem('mc_saved_accounts', JSON.stringify(scoped));
      } catch (_) {}
    }
  }, [state?.user_accounts, cachedUser?.id, user?.id]);

  const effectiveIsSignedIn = Boolean(isSignedIn || cachedUser);
  const effectiveUser = user || (cachedUser ? {
    id: cachedUser.id || 'guest-node',
    username: cachedUser.username || (cachedUser.email ? cachedUser.email.split('@')[0] : 'Guest'),
    firstName: cachedUser.firstName || (cachedUser.email ? cachedUser.email.split('@')[0] : 'Guest'),
    lastName: cachedUser.lastName || '',
    fullName: `${cachedUser.firstName || ''} ${cachedUser.lastName || ''}`.trim() || cachedUser.username || 'Guest',
    imageUrl: cachedUser.imageUrl || '',
    primaryEmailAddress: cachedUser.email ? { emailAddress: cachedUser.email } : undefined,
    emailAddresses: cachedUser.email ? [{ emailAddress: cachedUser.email }] : [],
    externalAccounts: cachedUser.externalAccounts || (
      (cachedUser.provider?.includes('discord'))
        ? [{ provider: 'discord', emailAddress: cachedUser.email, username: cachedUser.username }]
        : [{ provider: 'google', emailAddress: cachedUser.email }]
    ),
  } as any : null);

  const [switchingSessionId, setSwitchingSessionId] = useState<string | null>(null);
  const [isAddingEmailAccount, setIsAddingEmailAccount] = useState(false);
  const [emailIdentifier, setEmailIdentifier] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadingStrategy, setLoadingStrategy] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);

  const renderProviderIcon = (isDiscord: boolean, sizeClass = 'w-3 h-3') =>
    isDiscord ? (
      <svg className={`${sizeClass} shrink-0 text-[#5865F2]`} fill="currentColor" viewBox="0 0 24 24">
        <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
      </svg>
    ) : (
      <svg className={`${sizeClass} shrink-0`} viewBox="0 0 24 24">
        <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.3 9 5 12 5z" />
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z" />
        <path fill="#FBBC05" d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12 0 14.5s.7 4.8 1.9 7.2l3.7-2.9z" />
        <path fill="#34A853" d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.3-6.4-5.2L1.9 16.5C3.7 20.2 7.5 23.5 12 23.5z" />
      </svg>
    );

  const allExtAccounts = React.useMemo(() => [
    ...(user?.externalAccounts || []),
    ...(cachedUser?.externalAccounts || []),
    ...(effectiveUser?.externalAccounts || []),
    ...(Array.isArray(savedAccounts) ? savedAccounts.flatMap((a: any) => a.externalAccounts || []) : []),
  ], [user?.externalAccounts, cachedUser?.externalAccounts, effectiveUser?.externalAccounts, savedAccounts]);

  // Isolate Google vs Discord avatar URLs to prevent cross-pollination
  const getCleanAvatarUrl = React.useCallback((acc: any, provider: string, isCurrentActive: boolean = false): string => {
    if (!acc) return '';
    const isDisc = (provider || '').toLowerCase().includes('discord');
    const extAccounts = isCurrentActive
      ? [
          ...(acc.externalAccounts || []),
          ...(effectiveUser?.externalAccounts || []),
          ...(user?.externalAccounts || []),
          ...(allExtAccounts || []),
        ]
      : (acc.externalAccounts || []);

    const googleExt = extAccounts.find((a: any) =>
      (a.provider || '').toLowerCase().includes('google') ||
      (a.verification?.strategy || '').toLowerCase().includes('google') ||
      (a.verificationStrategy || '').toLowerCase().includes('google')
    );
    const discordExt = extAccounts.find((a: any) =>
      (a.provider || '').toLowerCase().includes('discord') ||
      (a.verification?.strategy || '').toLowerCase().includes('discord') ||
      (a.verificationStrategy || '').toLowerCase().includes('discord')
    );

    if (isDisc) {
      // Prioritize authentic Discord avatar, never Google image or Google Clerk proxy
      const candidates = [
        (discordExt as any)?.avatarUrl,
        (discordExt as any)?.avatar_url,
        discordExt?.imageUrl,
        acc?.avatarUrl,
        acc?.imageUrl,
        ...(isCurrentActive && typeof window !== 'undefined' ? [localStorage.getItem('mc_discord_avatar')] : []),
      ];

      for (const cand of candidates) {
        if (cand && isDiscordAvatarUrl(cand)) {
          if (isCurrentActive && typeof window !== 'undefined') {
            try { localStorage.setItem('mc_discord_avatar', cand); } catch (_) {}
          }
          return cand;
        }
      }

      // Purge invalid/leaked mc_discord_avatar if present
      if (isCurrentActive && typeof window !== 'undefined') {
        const stored = localStorage.getItem('mc_discord_avatar');
        if (stored && !isDiscordAvatarUrl(stored)) {
          try { localStorage.removeItem('mc_discord_avatar'); } catch (_) {}
        }
      }
      return '';
    } else {
      // For Google: prioritize Google avatar, never Discord
      const candidates = [
        googleExt?.imageUrl,
        googleExt?.image_url,
        (googleExt as any)?.avatarUrl,
        acc?.imageUrl,
        ...(isCurrentActive ? [
          effectiveUser?.imageUrl,
          cachedUser?.imageUrl,
          typeof window !== 'undefined' ? localStorage.getItem('mc_google_avatar') : null,
        ] : []),
      ];

      for (const cand of candidates) {
        if (cand && isGoogleAvatarUrl(cand)) {
          if (isCurrentActive && typeof window !== 'undefined') {
            try { localStorage.setItem('mc_google_avatar', cand); } catch (_) {}
          }
          return cand;
        }
      }
      return '';
    }
  }, [effectiveUser, user, cachedUser, allExtAccounts]);

  // Retrieve signed-in sessions from Clerk client
  const sessions = clerk.client?.signedInSessions || [];
  const currentSessionId = clerk.session?.id;
  const otherSessions = sessions.filter((s) => s.id !== currentSessionId);

  // Extract active provider for display
  const rawStoredProvider =
    typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function'
      ? window.localStorage.getItem('mission_control_active_provider')
      : null;
  const normalizedActiveProvider = (() => {
    if (rawStoredProvider) return rawStoredProvider.replace('oauth_', '');
    if (cachedUser?.provider) return cachedUser.provider.replace('oauth_', '');
    if (effectiveUser?.provider) return effectiveUser.provider.replace('oauth_', '');
    return 'google';
  })();

  const activeExternalAccount = React.useMemo(() => {
    return (
      allExtAccounts.find(
        (a: any) =>
          (a.provider || '').toLowerCase().replace('oauth_', '').includes(normalizedActiveProvider) ||
          (a.verification?.strategy || '').toLowerCase().includes(normalizedActiveProvider) ||
          (a.verificationStrategy || '').toLowerCase().includes(normalizedActiveProvider)
      ) ||
      effectiveUser?.externalAccounts?.find(
        (a: any) => (a.provider || '').toLowerCase().replace('oauth_', '').includes(normalizedActiveProvider)
      ) ||
      effectiveUser?.externalAccounts?.[0]
    );
  }, [allExtAccounts, normalizedActiveProvider, effectiveUser?.externalAccounts]);

  // Robust email resolution for active Discord identity
  const activeDiscordEmail = React.useMemo(() => {
    const extEmail =
      activeExternalAccount?.emailAddress ||
      (activeExternalAccount as any)?.email_address ||
      (activeExternalAccount as any)?.email;
    if (extEmail) return extEmail;

    if (cachedUser?.email) return cachedUser.email;

    const savedDiscord = savedAccounts.find((a: any) =>
      (a.provider || '').toLowerCase().includes('discord')
    );
    if (savedDiscord?.email) return savedDiscord.email;

    if (effectiveUser?.primaryEmailAddress?.emailAddress) return effectiveUser.primaryEmailAddress.emailAddress;
    if (effectiveUser?.email) return effectiveUser.email;
    if (user?.primaryEmailAddress?.emailAddress) return user.primaryEmailAddress.emailAddress;

    const handle =
      activeExternalAccount?.username ||
      (activeExternalAccount as any)?.label ||
      cachedUser?.username ||
      savedDiscord?.username;
    if (handle) return `@${handle}`;
    return 'Discord Linked';
  }, [activeExternalAccount, cachedUser, savedAccounts, effectiveUser, user]);

  // Robust email resolution for active Google identity
  const activeGoogleEmail = React.useMemo(() => {
    const extEmail =
      activeExternalAccount?.emailAddress ||
      (activeExternalAccount as any)?.email_address ||
      (activeExternalAccount as any)?.email;
    if (extEmail) return extEmail;
    if (effectiveUser?.primaryEmailAddress?.emailAddress) return effectiveUser.primaryEmailAddress.emailAddress;
    if (effectiveUser?.email) return effectiveUser.email;
    if (cachedUser?.email) return cachedUser.email;
    const savedGoogle = savedAccounts.find((a: any) =>
      (a.provider || '').toLowerCase().includes('google')
    );
    if (savedGoogle?.email) return savedGoogle.email;
    return 'Google Account';
  }, [activeExternalAccount, effectiveUser, cachedUser, savedAccounts]);

  // Unified available accounts combining Clerk multi-sessions and saved accounts in localStorage
  const availableAccounts = React.useMemo(() => {
    const list: any[] = [];
    const seen = new Set<string>();

    const activeProvider = normalizedActiveProvider;
    const resolvedActiveEmail =
      (normalizedActiveProvider === 'discord' ? activeDiscordEmail : activeGoogleEmail) ||
      effectiveUser?.primaryEmailAddress?.emailAddress ||
      effectiveUser?.email ||
      cachedUser?.email ||
      '';
    const activeEmail = (resolvedActiveEmail.includes('@') ? resolvedActiveEmail : '').toLowerCase();
    const activeId = cachedUser?.id || effectiveUser?.id;

    // Mark current active identity as seen so it's not duplicated in "Available Accounts"
    if (effectiveIsSignedIn) {
      if (activeEmail) seen.add(`${activeProvider}:${activeEmail}`);
      if (activeId) seen.add(`${activeProvider}:${activeId}`);
    }

    // 1. Clerk multi-sessions (strictly belonging to the same authenticated user)
    for (const s of otherSessions) {
      const u = s.user;
      if (!u) continue;
      if (activeId && u.id && u.id !== activeId) continue;
      const uProvider = u.externalAccounts?.some((a: any) => (a.provider || '').includes('discord'))
        ? 'discord'
        : 'google';
      const uemail = u.primaryEmailAddress?.emailAddress?.toLowerCase() || '';
      const uid = u.id || s.id;
      const key = `${uProvider}:${uemail || uid}`;
      if (seen.has(key)) continue;
      seen.add(key);

      list.push({
        id: uid,
        ownerUserId: u.id || uid,
        sessionId: s.id,
        email: u.primaryEmailAddress?.emailAddress || '',
        username: u.username || u.firstName || 'Guest',
        fullName: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username || 'Guest',
        imageUrl: getCleanAvatarUrl(u, uProvider, false),
        provider: uProvider === 'discord' ? 'oauth_discord' : 'oauth_google',
        externalAccounts: u.externalAccounts || [],
        isClerkSession: true,
      });
    }

    // 2. Authorized linked identities from localStorage (strictly same ownerUserId)
    for (const acc of savedAccounts) {
      if (!acc) continue;
      const accOwner = acc.ownerUserId || acc.id || '';
      if (activeId && accOwner && accOwner !== activeId) continue;
      const accProvider = (acc.provider || '').toLowerCase().includes('discord') ? 'discord' : 'google';
      const uemail = acc.email ? acc.email.toLowerCase() : '';
      const uid = acc.id || '';
      const key = `${accProvider}:${uemail || uid}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const cleanImage = getCleanAvatarUrl(acc, accProvider, false);
      list.push({
        ...acc,
        provider: accProvider === 'discord' ? 'oauth_discord' : 'oauth_google',
        imageUrl: cleanImage,
        isClerkSession: Boolean(acc.sessionId && clerk.client?.signedInSessions?.some((s) => s.id === acc.sessionId)),
      });
    }

    return list;
  }, [otherSessions, savedAccounts, effectiveUser, effectiveIsSignedIn, normalizedActiveProvider, clerk.client?.signedInSessions, getCleanAvatarUrl]);

  // 1-Click Switch to an explicitly authorized linked identity (with rollback on failure)
  const handleSwitchAccount = async (target: any) => {
    const targetSessionId = target.sessionId || target.id;
    const activeId = cachedUser?.id || user?.id || '';
    const targetOwner = target.ownerUserId || target.id || '';
    if (activeId && targetOwner && targetOwner !== activeId) {
      setActionError('Forbidden: cannot switch into another user account.');
      return;
    }
    if (switchingSessionId) return;
    setSwitchingSessionId(targetSessionId);
    setActionError(null);

    const prevCachedUser = cachedUser;
    const prevProvider = localStorage.getItem('mission_control_active_provider');
    try {
      // If target has a matching Clerk session belonging to the same user, set it as active
      const matchingSession = clerk.client?.signedInSessions?.find(
        (s: any) =>
          (s.user?.id === activeId || !activeId) &&
          (s.id === target.sessionId || s.user?.primaryEmailAddress?.emailAddress === target.email)
      );
      if (matchingSession && clerk.setActive) {
        await clerk.setActive({ session: matchingSession.id });
      }

      localStorage.setItem('mc_authenticated_user', JSON.stringify(target));
      if (target.provider) {
        localStorage.setItem('mission_control_active_provider', target.provider);
      }
      setCachedUser(target);
      window.dispatchEvent(new Event('mc-auth-state-changed'));

      if (sendCommand && target.id) {
        sendCommand('switch_user_identity', { userId: activeId || target.id, target });
        sendCommand('get_cached_games', { userId: activeId || target.id });
      }
      onClose();
    } catch (err: any) {
      console.error('[AccountSwitcher] Failed to switch linked identity');
      // Rollback to previous valid session state
      if (prevCachedUser) {
        localStorage.setItem('mc_authenticated_user', JSON.stringify(prevCachedUser));
        setCachedUser(prevCachedUser);
      }
      if (prevProvider) {
        localStorage.setItem('mission_control_active_provider', prevProvider);
      }
      window.dispatchEvent(new Event('mc-auth-state-changed'));
      setActionError('Failed to switch to selected linked identity. Previous session preserved.');
    } finally {
      setSwitchingSessionId(null);
    }
  };

  const handleRemoveSavedAccount = (targetId: string, targetEmail: string, targetProvider?: string) => {
    try {
      const targetProv = (targetProvider || '').toLowerCase().includes('discord') ? 'discord' : 'google';
      const targetKey = `${targetProv}:${(targetEmail || targetId).toLowerCase()}`;
      const updated = savedAccounts.filter((a) => {
        const aProv = (a.provider || (a.email?.includes('@gmail.') ? 'google' : 'discord')).toLowerCase().includes('discord') ? 'discord' : 'google';
        const aKey = `${aProv}:${(a.email || a.id).toLowerCase()}`;
        return aKey !== targetKey;
      });
      localStorage.setItem('mc_saved_accounts', JSON.stringify(updated));
      setSavedAccounts(updated);
      if (sendCommand) {
        sendCommand('remove_user_account', { key: targetKey, userId: targetId, email: targetEmail });
      }
    } catch (_) {}
  };

  // Sign in with OAuth (Google or Discord) to add / switch account using system browser
  const handleOAuthSwitch = async (strategy: 'oauth_google' | 'oauth_discord') => {
    setLoadingStrategy(strategy);
    setActionError(null);
    try {
      try {
        if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
          window.localStorage.setItem('mission_control_active_provider', strategy);
        }
      } catch (_) {}

      // Always launch system browser directly as requested
      if (window.electronAPI?.openBrowserAuth) {
        const res = await window.electronAPI.openBrowserAuth({
          strategy,
          mode: 'switch',
          reason: `account_switcher_${strategy}`,
        });
        setLoadingStrategy(null);
        if (!res?.success && res?.error) {
          setActionError(res.error);
        }
        return;
      }

      // Web browser fallback
      if (clerk.client?.signIn) {
        const origin = window.location.origin;
        const options: any = {
          strategy,
          redirectUrl: `${origin}/sso-callback`,
          redirectUrlComplete: `${origin}/?browser_auth=1&auth_completed=1`,
        };
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('mc_restore_page', 'settings');
        }
        await clerk.client.signIn.authenticateWithRedirect(options);
      }
    } catch (err: any) {
      console.error('[AccountSwitcher] OAuth switch failed:', err);
      setActionError(err.errors?.[0]?.longMessage || 'OAuth authentication failed.');
      setLoadingStrategy(null);
    }
  };

  // Traditional Email/Password Sign-In to add / switch account
  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignInLoaded || !signIn || isSubmittingEmail) return;
    setIsSubmittingEmail(true);
    setActionError(null);

    try {
      const result = await signIn.create({
        identifier: emailIdentifier,
        password: emailPassword
      });

      if (result.status === 'complete') {
        if (user?.id && sendCommand) {
          sendCommand('logout_user', { userId: user.id });
        }
        await clerk.setActive({ session: result.createdSessionId });
        setEmailIdentifier('');
        setEmailPassword('');
        setIsAddingEmailAccount(false);
        onClose();
      } else {
        setActionError('Additional verification required for this account.');
      }
    } catch (err: any) {
      console.error('[AccountSwitcher] Email login failed:', err);
      setActionError(err.errors?.[0]?.longMessage || 'Invalid credentials.');
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  // Clean, non-destructive Sign-Out
  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setActionError(null);
    try {
      if ((effectiveUser?.id || user?.id) && sendCommand) {
        sendCommand('logout_user', { userId: effectiveUser?.id || user?.id });
      }
      setCachedUser(null);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem('mission_control_active_provider');
          window.localStorage.removeItem('mc_authenticated_user');
          document.cookie = '__session=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
          document.cookie = '__client_uat=0; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
          window.dispatchEvent(new Event('mc-auth-state-changed'));
        }
      } catch (_) {}
      if ((window as any).electronAPI?.clearAuth) {
        try {
          await (window as any).electronAPI.clearAuth();
        } catch (_) {}
      }
      try {
        await clerk.signOut();
      } catch (_) {}
      onClose();
    } catch (err: any) {
      console.error('[AccountSwitcher] Sign-out failed:', err);
      setActionError('Sign out failed. Please try again.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const modalContent = (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="w-full max-w-lg bg-[#0b0d13] border border-white/10 rounded-3xl p-6 shadow-2xl relative overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Ambient Background Glow */}
            <div className="absolute top-0 right-1/4 w-48 h-48 bg-neon-green/5 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute bottom-0 left-1/4 w-48 h-48 bg-neon-yellow/5 rounded-full blur-3xl pointer-events-none" />

            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-white/5 relative z-10">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-neon-green/10 border border-neon-green/20 flex items-center justify-center text-neon-green">
                  <ArrowLeftRight className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
                    Account Gateway
                    <span className="text-[9px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-zinc-400 font-normal">
                      Identity Selector
                    </span>
                  </h2>
                  <p className="text-[10px] text-zinc-400 font-medium mt-0.5">
                    Switch between profiles, link a new gateway, or manage sessions.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 text-zinc-400 hover:text-white transition-all cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 relative z-10 custom-scrollbar pr-1">
              {/* Action Error Banner */}
              {actionError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center justify-between gap-2">
                  <span>{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="text-red-400/80 hover:text-red-400 text-xs font-bold"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* SECTION 1: Active Identity */}
              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-2 block">
                  Active Identity
                </span>
                {effectiveIsSignedIn && effectiveUser ? (
                  <div className="p-4 rounded-2xl bg-black/40 border border-neon-green/30 shadow-[0_0_20px_rgba(118,185,0,0.06)] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {(() => {
                        const activeCleanAvatar = getCleanAvatarUrl(
                          { ...effectiveUser, externalAccounts: effectiveUser.externalAccounts || (activeExternalAccount ? [activeExternalAccount] : []) },
                          normalizedActiveProvider,
                          true
                        );
                        if (activeCleanAvatar) {
                          return (
                            <img
                              src={activeCleanAvatar}
                              alt="Active Avatar"
                              className="w-10 h-10 rounded-xl border border-neon-green/40 object-cover shrink-0"
                            />
                          );
                        }
                        if (normalizedActiveProvider === 'discord') {
                          return (
                            <div className="w-10 h-10 rounded-xl bg-[#5865F2]/20 border border-[#5865F2]/40 flex items-center justify-center text-[#5865F2] shrink-0">
                              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                              </svg>
                            </div>
                          );
                        }
                        return (
                          <div className="w-10 h-10 rounded-xl bg-neon-green/20 border border-neon-green/40 flex items-center justify-center font-black text-neon-green text-sm shrink-0">
                            {normalizedActiveProvider === 'discord' ? (
                              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                              </svg>
                            ) : (
                              (effectiveUser.firstName?.[0] || effectiveUser.username?.[0] || 'U').toUpperCase()
                            )}
                          </div>
                        );
                      })()}
                      <div className="min-w-0 flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-white truncate">
                            {normalizedActiveProvider === 'discord'
                              ? (activeExternalAccount?.username || (activeExternalAccount as any)?.label || cachedUser?.username || savedAccounts.find((a: any) => (a.provider || '').toLowerCase().includes('discord'))?.username || 'Discord User')
                              : (effectiveUser.fullName || (effectiveUser.firstName ? `${effectiveUser.firstName} ${effectiveUser.lastName || ''}`.trim() : 'Google User'))}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neon-green/15 border border-neon-green/30 text-[8px] font-black uppercase text-neon-green tracking-widest shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
                            Active
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-400 truncate mt-0.5">
                          {normalizedActiveProvider === 'discord' ? activeDiscordEmail : activeGoogleEmail}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className={`inline-flex items-center gap-1.5 text-[8.5px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border ${
                        normalizedActiveProvider === 'discord'
                          ? 'bg-[#5865F2]/15 border-[#5865F2]/30 text-[#5865F2]'
                          : 'bg-white/5 border-white/10 text-zinc-200'
                      }`}>
                        {renderProviderIcon(normalizedActiveProvider === 'discord', 'w-3 h-3')}
                        {normalizedActiveProvider.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-black/40 border border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400">
                        <User className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-white block">Guest Mode</span>
                        <span className="text-[10px] text-zinc-500">
                          Browsing anonymously. Sign in to link telemetry.
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: Other Signed-in Profiles & Saved Accounts (Multi-Account) */}
              {availableAccounts.length > 0 && (
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-2 block">
                    Available Accounts ({availableAccounts.length})
                  </span>
                  <div className="space-y-2">
                    {availableAccounts.map((acc) => {
                      const isSwitching = switchingSessionId === (acc.sessionId || acc.id);
                      const isDiscord = (acc.provider || '').toLowerCase().includes('discord');
                      const providerLabel = isDiscord ? 'DISCORD' : 'GOOGLE';
                      const accAvatarUrl = getCleanAvatarUrl(acc, acc.provider || (isDiscord ? 'discord' : 'google'), false);

                      const discExtAcc = isDiscord
                        ? (acc.externalAccounts || []).find((a: any) => (a.provider || '').toLowerCase().includes('discord'))
                        : null;

                      const discUsername =
                        discExtAcc?.username ||
                        (discExtAcc as any)?.label ||
                        (acc.username && acc.username !== acc.email?.split('@')[0] ? acc.username : null) ||
                        savedAccounts.find((a: any) => (a.provider || '').toLowerCase().includes('discord') && a.username && a.username !== a.email?.split('@')[0] && (a.email === acc.email || a.id === acc.id))?.username ||
                        (acc.email ? acc.email.split('@')[0] : 'Discord User');

                      // Match name across saved profiles ONLY for this specific Google account
                      const matchedName = !isDiscord ? (savedAccounts.find(
                        (s) => (s.fullName && s.fullName !== 'Guest' && !s.fullName.toLowerCase().includes('discord')) && ((s.email && acc.email && s.email.toLowerCase() === acc.email.toLowerCase()) || (s.id && acc.id && s.id === acc.id))
                      )?.fullName || null) : null;

                      const displayName = isDiscord
                        ? discUsername
                        : ((acc.fullName && acc.fullName !== 'Guest' && !acc.fullName.toLowerCase().includes('discord'))
                            ? acc.fullName
                            : (acc.firstName && acc.firstName !== 'Guest'
                                ? `${acc.firstName} ${acc.lastName || ''}`.trim()
                                : (matchedName || acc.username || (acc.email ? acc.email.split('@')[0] : 'Google User'))));

                      const displaySub = isDiscord
                        ? `@${discUsername} · ${acc.email || 'Discord Linked'}`
                        : (acc.email || 'Google Account');

                      return (
                        <div
                          key={`${acc.provider || 'acc'}:${acc.id || acc.sessionId || acc.email}`}
                          className="p-3.5 rounded-2xl bg-black/30 border border-white/5 hover:border-white/15 transition-all flex items-center justify-between gap-3 group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {accAvatarUrl ? (
                              <img
                                src={accAvatarUrl}
                                alt="Account Avatar"
                                className="w-8 h-8 rounded-lg border border-white/10 object-cover shrink-0"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                                  if (fallback) fallback.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div
                              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                                isDiscord
                                  ? 'bg-[#5865F2]/20 border-[#5865F2]/40 text-[#5865F2]'
                                  : 'bg-white/5 border-white/10 text-zinc-400 font-bold text-xs'
                              }`}
                              style={{ display: accAvatarUrl ? 'none' : 'flex' }}
                            >
                              {isDiscord ? (
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                                </svg>
                              ) : (
                                acc.firstName?.[0] || acc.username?.[0] || 'U'
                              )}
                            </div>
                            <div className="min-w-0 flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-black text-white truncate">
                                  {displayName}
                                </span>
                                <span className={`inline-flex items-center gap-1 text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                  isDiscord ? 'bg-[#5865F2]/15 border-[#5865F2]/30 text-[#5865F2]' : 'bg-white/5 border-white/10 text-zinc-300'
                                }`}>
                                  {renderProviderIcon(isDiscord, 'w-2.5 h-2.5')}
                                  {providerLabel}
                                </span>
                              </div>
                              <span className="text-[9px] text-zinc-500 truncate">
                                {displaySub}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isSwitching}
                              onClick={() => handleSwitchAccount(acc)}
                              className="px-3 py-1.5 rounded-xl bg-neon-green/10 hover:bg-neon-green/20 border border-neon-green/30 text-neon-green font-black text-[9px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isSwitching ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>Switching...</span>
                                </>
                              ) : (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Switch</span>
                                </>
                              )}
                            </button>

                            {!acc.isClerkSession && (() => {
                              const accKey = `${acc.provider || 'acc'}:${acc.id || acc.sessionId || acc.email}`;
                              if (confirmRemoveKey === accKey) {
                                return (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleRemoveSavedAccount(acc.id, acc.email, acc.provider);
                                        setConfirmRemoveKey(null);
                                      }}
                                      className="px-2 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-400 text-[8.5px] font-black uppercase cursor-pointer transition-all"
                                    >
                                      Remove
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveKey(null)}
                                      className="px-1.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white text-[8.5px] font-bold uppercase cursor-pointer transition-all"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  title="Remove saved account"
                                  onClick={() => setConfirmRemoveKey(accKey)}
                                  className="p-1.5 rounded-lg opacity-45 hover:opacity-100 hover:bg-red-500/20 text-zinc-400 hover:text-red-400 transition-all cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SECTION 3: Connect Unlinked Provider / Email */}
              {(() => {
                const hasGoogleAccount =
                  (effectiveIsSignedIn && normalizedActiveProvider === 'google') ||
                  availableAccounts.some((a) => !(a.provider || '').toLowerCase().includes('discord'));
                const hasDiscordAccount =
                  (effectiveIsSignedIn && normalizedActiveProvider === 'discord') ||
                  availableAccounts.some((a) => (a.provider || '').toLowerCase().includes('discord'));
                const showGoogle = !hasGoogleAccount;
                const showDiscord = !hasDiscordAccount;
                const showProviderGrid = showGoogle || showDiscord;

                return (
              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-2 block">
                  {showProviderGrid ? (isSignedIn ? 'Link Another Provider' : 'Sign In with Provider') : 'Add Another Account'}
                </span>

                {showProviderGrid && (
                <div className={`grid gap-2.5 ${showGoogle && showDiscord ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {/* Google OAuth */}
                  {showGoogle && (
                  <button
                    type="button"
                    disabled={loadingStrategy !== null}
                    onClick={() => handleOAuthSwitch('oauth_google')}
                    className="p-3 rounded-2xl bg-black/40 hover:bg-white/5 border border-white/10 hover:border-white/20 transition-all flex items-center justify-center gap-2.5 text-white font-black text-[10px] uppercase tracking-wider cursor-pointer group disabled:opacity-50"
                  >
                    {loadingStrategy === 'oauth_google' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-neon-green" />
                    ) : (
                      renderProviderIcon(false, 'w-4 h-4')
                    )}
                    <span>Google</span>
                  </button>
                  )}

                  {/* Discord OAuth */}
                  {showDiscord && (
                  <button
                    type="button"
                    disabled={loadingStrategy !== null}
                    onClick={() => handleOAuthSwitch('oauth_discord')}
                    className="p-3 rounded-2xl bg-black/40 hover:bg-white/5 border border-white/10 hover:border-white/20 transition-all flex items-center justify-center gap-2.5 text-white font-black text-[10px] uppercase tracking-wider cursor-pointer group disabled:opacity-50"
                  >
                    {loadingStrategy === 'oauth_discord' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#5865F2]" />
                    ) : (
                      renderProviderIcon(true, 'w-4 h-4')
                    )}
                    <span>Discord</span>
                  </button>
                  )}
                </div>
                )}

                {/* Inline Email credentials toggle */}
                <div className="mt-2.5">
                  {!isAddingEmailAccount ? (
                    <button
                      type="button"
                      onClick={() => setIsAddingEmailAccount(true)}
                      className="w-full py-2.5 px-3 rounded-2xl bg-black/20 hover:bg-black/40 border border-white/5 hover:border-white/10 text-zinc-400 hover:text-white font-medium text-[10px] uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Use Email & Password</span>
                    </button>
                  ) : (
                    <form
                      onSubmit={handleEmailSignIn}
                      className="p-3.5 rounded-2xl bg-black/40 border border-white/10 space-y-2.5 animate-fadeIn"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-neon-green flex items-center gap-1.5">
                          <Mail className="w-3 h-3" />
                          Email Sign In
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsAddingEmailAccount(false)}
                          className="text-zinc-500 hover:text-zinc-300 text-[9px] font-bold uppercase"
                        >
                          Cancel
                        </button>
                      </div>

                      <div className="relative">
                        <Mail className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-500" />
                        <input
                          type="email"
                          required
                          value={emailIdentifier}
                          onChange={(e) => setEmailIdentifier(e.target.value)}
                          placeholder="gamer@domain.com"
                          className="w-full bg-black/60 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-neon-green/50 font-mono"
                        />
                      </div>

                      <div className="relative">
                        <Lock className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-500" />
                        <input
                          type="password"
                          required
                          value={emailPassword}
                          onChange={(e) => setEmailPassword(e.target.value)}
                          placeholder="Password"
                          className="w-full bg-black/60 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-neon-green/50 font-mono"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmittingEmail}
                        className="w-full py-2 rounded-xl bg-neon-green/20 hover:bg-neon-green/30 border border-neon-green/40 text-neon-green font-black text-[9px] uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isSubmittingEmail ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Authenticating...</span>
                          </>
                        ) : (
                          <>
                            <LogIn className="w-3 h-3" />
                            <span>Sign In & Switch</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}
                </div>
              </div>
                );
              })()}
            </div>

            {/* Footer / Clean Sign Out Option */}
            {effectiveIsSignedIn && (
              <div className="pt-3 mt-2 border-t border-white/5 flex items-center justify-between gap-3 relative z-10">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate?.('settings', { category: 'account' });
                  }}
                  className="text-[10px] font-medium text-zinc-500 hover:text-zinc-300 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Manage Gateways</span>
                </button>

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={handleSignOut}
                  className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 hover:border-red-500/30 text-red-400 font-black text-[9px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSigningOut ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <LogOut className="w-3 h-3" />
                  )}
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
