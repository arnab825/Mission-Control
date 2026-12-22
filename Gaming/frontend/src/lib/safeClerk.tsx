import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  ClerkProvider,
  useAuth as useClerkAuth,
  useUser as useClerkUser,
  useClerk as useClerkInstance,
  useSignIn as useClerkSignIn,
  useSignUp as useClerkSignUp,
  useReverification as useClerkReverification,
} from '@clerk/clerk-react';

const OfflineModeContext = createContext<boolean>(false);

interface ClerkErrorBoundaryProps {
  onError: () => void;
  children: React.ReactNode;
}

class ClerkErrorBoundary extends React.Component<
  ClerkErrorBoundaryProps,
  { hasError: boolean }
> {
  constructor(props: ClerkErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('[OfflineAuth] Clerk failed to initialize, falling back to offline mode:', error);
    this.props.onError();
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

interface SafeClerkProviderProps {
  publishableKey: string;
  appearance?: Record<string, unknown>;
  signInUrl?: string;
  signUpUrl?: string;
  signInFallbackRedirectUrl?: string;
  signUpFallbackRedirectUrl?: string;
  children: React.ReactNode;
}

export const SafeClerkProvider: React.FC<SafeClerkProviderProps> = ({
  children,
  ...clerkProps
}) => {
  const [isOfflineFallback, setIsOfflineFallback] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOfflineFallback(false);
    };
    const handleOffline = () => {
      // Only switch to offline fallback if Clerk has not loaded yet
      if (!(window as any).Clerk?.loaded) {
        setIsOfflineFallback(true);
      }
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      const msg = String(event.reason?.message || event.reason || '');
      if (
        msg.includes('Clerk') ||
        msg.includes('clerk.browser.js') ||
        msg.includes('Failed to load script')
      ) {
        event.preventDefault();
        setIsOfflineFallback(true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);

  if (isOfflineFallback) {
    return (
      <OfflineModeContext.Provider key="offline" value={true}>
        {children}
      </OfflineModeContext.Provider>
    );
  }

  return (
    <OfflineModeContext.Provider key="online" value={false}>
      <ClerkErrorBoundary onError={() => setIsOfflineFallback(true)}>
        <ClerkProvider {...(clerkProps as any)}>{children}</ClerkProvider>
      </ClerkErrorBoundary>
    </OfflineModeContext.Provider>
  );
};

export function useAuth() {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return {
      isLoaded: true,
      isSignedIn: false as const,
      userId: null,
      sessionId: null,
      sessionClaims: null,
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      has: () => false,
      signOut: async () => {},
      getToken: async () => null,
    };
  }
  return useClerkAuth();
}

export function useUser() {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return {
      isLoaded: true,
      isSignedIn: false as const,
      user: null,
    };
  }
  return useClerkUser();
}

export function useClerk(): ReturnType<typeof useClerkInstance> {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return {
      loaded: true,
      user: null,
      session: null,
      client: null,
      signOut: async () => {},
      openSignIn: () => {},
      openSignUp: () => {},
      openUserProfile: () => {},
      setActive: async () => {},
    } as unknown as ReturnType<typeof useClerkInstance>;
  }
  return useClerkInstance();
}

export function useSignIn(): ReturnType<typeof useClerkSignIn> {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return {
      isLoaded: true,
      signIn: undefined,
      setActive: async () => {},
    } as unknown as ReturnType<typeof useClerkSignIn>;
  }
  return useClerkSignIn();
}

export function useSignUp(): ReturnType<typeof useClerkSignUp> {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return {
      isLoaded: true,
      signUp: undefined,
      setActive: async () => {},
    } as unknown as ReturnType<typeof useClerkSignUp>;
  }
  return useClerkSignUp();
}

export function useReverification(
  ...args: Parameters<typeof useClerkReverification>
): ReturnType<typeof useClerkReverification> {
  const isOffline = useContext(OfflineModeContext);
  if (isOffline) {
    return ((fn: unknown) => fn) as unknown as ReturnType<typeof useClerkReverification>;
  }
  return useClerkReverification(...args);
}
