"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import type { User } from "@supabase/supabase-js";
import {
  SiteHeader,
  type SiteHeaderAccount,
  type SiteHeaderSearch,
  type SiteHeaderSection,
} from "@/app/components/site-header";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import styles from "../home-redesign.module.css";

const AccountModal = dynamic(() => import("@/app/components/account-modal"), {
  ssr: false,
});

interface PageHeaderRegistration {
  section: SiteHeaderSection;
  search?: SiteHeaderSearch;
  account?: SiteHeaderAccount;
}

interface SiteHeaderContextValue {
  inPersistentShell: boolean;
  register: (ownerId: string, reg: PageHeaderRegistration) => void;
  unregister: (ownerId: string) => void;
}

const defaultContext: SiteHeaderContextValue = {
  inPersistentShell: false,
  register: () => {},
  unregister: () => {},
};

const SiteHeaderContext = createContext<SiteHeaderContextValue>(defaultContext);

export function useSiteHeaderContext() {
  return useContext(SiteHeaderContext);
}

export function resolveHeaderSection(pathname: string | null): SiteHeaderSection | null {
  if (!pathname) return null;
  const clean = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  if (clean === "/") return "home";
  if (clean === "/san-deal") return "deals";
  if (clean === "/ma-giam-gia") return "vouchers";
  if (clean === "/tro-ly-ai") return "assistant";
  return null;
}

/**
 * Connects a page's search state and wallet/auth actions to the persistent root SiteHeader.
 * Uses refs for callbacks so inline handlers never trigger re-render loops.
 */
export function useSiteHeaderBridge(
  config: PageHeaderRegistration & { enabled?: boolean }
) {
  const { inPersistentShell, register, unregister } = useSiteHeaderContext();
  const ownerId = useId();
  const enabled = config.enabled ?? true;
  const active = inPersistentShell && enabled;

  const searchHandlersRef = useRef<{
    onChange?: (value: string) => void;
    onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  }>({});
  const accountHandlersRef = useRef<{
    signInWithGoogle?: () => void;
    openAccountDialog?: () => void;
    fetchUserBalance?: () => void;
  }>({});

  useEffect(() => {
    searchHandlersRef.current = {
      onChange: config.search?.onChange,
      onSubmit: config.search?.onSubmit,
    };
    accountHandlersRef.current = {
      signInWithGoogle: config.account?.signInWithGoogle,
      openAccountDialog: config.account?.openAccountDialog,
      fetchUserBalance: config.account?.fetchUserBalance,
    };
  });

  const stableOnChange = useCallback((value: string) => {
    searchHandlersRef.current.onChange?.(value);
  }, []);
  const stableOnSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    searchHandlersRef.current.onSubmit?.(event);
  }, []);
  const stableSignIn = useCallback(() => {
    accountHandlersRef.current.signInWithGoogle?.();
  }, []);
  const stableOpenAccount = useCallback(() => {
    accountHandlersRef.current.openAccountDialog?.();
  }, []);
  const stableFetchBalance = useCallback(() => {
    accountHandlersRef.current.fetchUserBalance?.();
  }, []);

  const searchValue = config.search?.value;
  const hasSearch = Boolean(config.search);
  const hasAccount = Boolean(config.account);
  const accountUser = config.account?.user ?? null;
  const accountIsAdmin = config.account?.isUserAdmin ?? false;
  const accountIsReferred = config.account?.isReferredUser ?? null;
  const accountBalance = config.account?.userBalance ?? null;
  const accountAuthPending = config.account?.authPending ?? false;

  useEffect(() => {
    if (!active) {
      unregister(ownerId);
      return;
    }

    register(ownerId, {
      section: config.section,
      search: hasSearch
        ? {
            value: searchValue ?? "",
            onChange: stableOnChange,
            onSubmit: stableOnSubmit,
          }
        : undefined,
      account: hasAccount
        ? {
            user: accountUser,
            isUserAdmin: accountIsAdmin,
            isReferredUser: accountIsReferred,
            userBalance: accountBalance,
            authPending: accountAuthPending,
            signInWithGoogle: stableSignIn,
            openAccountDialog: stableOpenAccount,
            fetchUserBalance: stableFetchBalance,
          }
        : undefined,
    });
  }, [
    active,
    ownerId,
    register,
    unregister,
    config.section,
    hasSearch,
    searchValue,
    hasAccount,
    accountUser,
    accountIsAdmin,
    accountIsReferred,
    accountBalance,
    accountAuthPending,
    stableOnChange,
    stableOnSubmit,
    stableSignIn,
    stableOpenAccount,
    stableFetchBalance,
  ]);

  useEffect(() => {
    return () => {
      unregister(ownerId);
    };
  }, [ownerId, unregister]);
}

export function SiteChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const section = resolveHeaderSection(pathname);

  // Persistent auth & wallet state across client-side navigations so the header never flashes back to "Đăng nhập".
  const [user, setUser] = useState<User | null>(null);
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [isUserAdmin, setIsUserAdmin] = useState(false);
  const [isReferredUser, setIsReferredUser] = useState<boolean | null>(null);
  const [authPending, setAuthPending] = useState(false);
  const [fallbackAccountOpen, setFallbackAccountOpen] = useState(false);

  const [fallbackSearch, setFallbackSearch] = useState<{
    section: SiteHeaderSection | null;
    value: string;
  }>({ section, value: "" });

  const [pageSearch, setPageSearch] = useState<{
    ownerId: string;
    section: SiteHeaderSection;
    search: SiteHeaderSearch;
  } | null>(null);

  const pageAccountActionsRef = useRef<{
    ownerId: string;
    signInWithGoogle?: () => void;
    openAccountDialog?: () => void;
    fetchUserBalance?: () => void;
  } | null>(null);
  const pendingOpenAccountRef = useRef(false);

  const hydrateAccountForUser = useCallback(async (uid: string, force = false) => {
    const cached = getCachedAccount(uid);
    if (cached) {
      setUserBalance(cached.wallet.balance);
      setIsUserAdmin(cached.isAdmin);
      setIsReferredUser(cached.isReferredUser);
    }
    const snap = await fetchUserAccount(uid, force ? { force: true } : undefined);
    if (snap) {
      setUserBalance(snap.wallet.balance);
      setIsUserAdmin(snap.isAdmin);
      setIsReferredUser(snap.isReferredUser);
    }
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const nextUser = data.session?.user ?? null;
      if (nextUser) {
        setUser(nextUser);
        void hydrateAccountForUser(nextUser.id);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const nextUser = session?.user ?? null;
      if (nextUser) {
        setUser(nextUser);
        void hydrateAccountForUser(nextUser.id);
      } else if (event === "SIGNED_OUT") {
        clearAccountCache();
        setUser(null);
        setUserBalance(null);
        setIsUserAdmin(false);
        setIsReferredUser(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [hydrateAccountForUser]);

  const register = useCallback((ownerId: string, reg: PageHeaderRegistration) => {
    if (reg.search) {
      const nextSearch = reg.search;
      setPageSearch({ ownerId, section: reg.section, search: nextSearch });
    }

    if (reg.account) {
      pageAccountActionsRef.current = {
        ownerId,
        signInWithGoogle: reg.account.signInWithGoogle,
        openAccountDialog: reg.account.openAccountDialog,
        fetchUserBalance: reg.account.fetchUserBalance,
      };
      setAuthPending(reg.account.authPending);
      if (reg.account.user) {
        setUser(reg.account.user);
        if (reg.account.userBalance !== null) {
          setUserBalance(reg.account.userBalance);
        }
        setIsUserAdmin(reg.account.isUserAdmin);
        if (reg.account.isReferredUser !== null) {
          setIsReferredUser(reg.account.isReferredUser);
        }
      }
      if (pendingOpenAccountRef.current && reg.account.openAccountDialog) {
        pendingOpenAccountRef.current = false;
        reg.account.openAccountDialog();
      }
    }
  }, []);

  const unregister = useCallback((ownerId: string) => {
    setPageSearch((prev) => (prev?.ownerId === ownerId ? null : prev));
    if (pageAccountActionsRef.current?.ownerId === ownerId) {
      pageAccountActionsRef.current = null;
    }
  }, []);

  const fallbackSignIn = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setAuthPending(true);
    try {
      const nextPath = pathname && pathname.startsWith("/") ? pathname : "/";
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
    } finally {
      setAuthPending(false);
    }
  }, [pathname]);

  const signInWithGoogle = useCallback(() => {
    if (pageAccountActionsRef.current?.signInWithGoogle) {
      pageAccountActionsRef.current.signInWithGoogle();
      return;
    }
    void fallbackSignIn();
  }, [fallbackSignIn]);

  const openAccountDialog = useCallback(() => {
    if (pageAccountActionsRef.current?.openAccountDialog) {
      pageAccountActionsRef.current.openAccountDialog();
      return;
    }
    if (section === "assistant") {
      setFallbackAccountOpen(true);
      return;
    }
    pendingOpenAccountRef.current = true;
  }, [section]);

  const handleFallbackSignOut = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    setFallbackAccountOpen(false);
    clearAccountCache();
    setUser(null);
    setUserBalance(null);
    setIsUserAdmin(false);
    setIsReferredUser(null);
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  }, []);

  const fetchUserBalance = useCallback(() => {
    if (pageAccountActionsRef.current?.fetchUserBalance) {
      pageAccountActionsRef.current.fetchUserBalance();
      return;
    }
    if (user?.id) {
      void hydrateAccountForUser(user.id);
    }
  }, [hydrateAccountForUser, user]);

  const activeFallbackValue = fallbackSearch.section === section ? fallbackSearch.value : "";

  const handleFallbackChange = useCallback(
    (value: string) => {
      setFallbackSearch({ section, value });
    },
    [section]
  );

  const handleFallbackSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const kw = activeFallbackValue.trim();
      const target = section === "vouchers" ? "/ma-giam-gia" : "/san-deal";
      router.push(kw ? `${target}?q=${encodeURIComponent(kw)}` : target);
    },
    [activeFallbackValue, router, section]
  );

  const effectiveSearch: SiteHeaderSearch = useMemo(() => {
    if (pageSearch && pageSearch.section === section) {
      return pageSearch.search;
    }
    return {
      value: activeFallbackValue,
      onChange: handleFallbackChange,
      onSubmit: handleFallbackSubmit,
    };
  }, [pageSearch, section, activeFallbackValue, handleFallbackChange, handleFallbackSubmit]);

  const effectiveAccount: SiteHeaderAccount = useMemo(
    () => ({
      user,
      isUserAdmin,
      isReferredUser,
      userBalance,
      authPending,
      signInWithGoogle,
      openAccountDialog,
      fetchUserBalance,
    }),
    [
      user,
      isUserAdmin,
      isReferredUser,
      userBalance,
      authPending,
      signInWithGoogle,
      openAccountDialog,
      fetchUserBalance,
    ]
  );

  const ctxValue = useMemo<SiteHeaderContextValue>(
    () => ({
      inPersistentShell: Boolean(section),
      register,
      unregister,
    }),
    [section, register, unregister]
  );

  if (!section) {
    return (
      <SiteHeaderContext.Provider value={ctxValue}>
        {children}
      </SiteHeaderContext.Provider>
    );
  }

  return (
    <SiteHeaderContext.Provider value={ctxValue}>
      <div className={`${styles.page} ${styles.chromeRoot}`}>
        <SiteHeader
          section={section}
          search={effectiveSearch}
          account={effectiveAccount}
        />
        {children}
        {fallbackAccountOpen && user && (
          <AccountModal
            user={user}
            initialBalance={userBalance ?? undefined}
            isReferredUser={isReferredUser}
            onClose={() => {
              setFallbackAccountOpen(false);
              fetchUserBalance();
            }}
            onSignOut={() => {
              void handleFallbackSignOut();
            }}
            onNotify={() => {}}
          />
        )}
      </div>
    </SiteHeaderContext.Provider>
  );
}
