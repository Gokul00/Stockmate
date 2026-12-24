import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  ShoppingCart,
  Snowflake,
  Truck,
  ReceiptText,
  Wallet,
  BarChart3,
  Users,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, setActiveStoreId } from './lib/firebase.ts';
import type {
  NavTab,
  OverviewStats,
  ProductRecord,
  StoreMembership,
  StoreProfile,
  StoreRole,
} from './types.ts';
import { LoginView } from './components/LoginView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PosView } from './components/PosView.tsx';
import { StockView } from './components/StockView.tsx';
import { PurchasesView } from './components/PurchasesView.tsx';
import { SalesHistoryView } from './components/SalesHistoryView.tsx';
import { CashRegisterView } from './components/CashRegisterView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { TeamView } from './components/TeamView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';

const ALL_NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
  roles: StoreRole[];
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, roles: ['OWNER', 'MANAGER', 'CASHIER', 'STOREKEEPER'] },
  { id: 'pos', label: 'Point of Sale', icon: ShoppingCart, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { id: 'stock', label: 'Stock & Freezers', icon: Snowflake, roles: ['OWNER', 'MANAGER', 'STOREKEEPER'] },
  { id: 'purchases', label: 'Purchases & POs', icon: Truck, roles: ['OWNER', 'MANAGER', 'STOREKEEPER'] },
  { id: 'sales', label: 'Sales & Returns', icon: ReceiptText, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { id: 'cash', label: 'Cash Register', icon: Wallet, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { id: 'reports', label: 'Reports', icon: BarChart3, roles: ['OWNER', 'MANAGER', 'STOREKEEPER'] },
  { id: 'team', label: 'Team & Store', icon: Users, roles: ['OWNER', 'MANAGER'] },
];

export default function App() {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [role, setRole] = useState<StoreRole>('OWNER');
  const [memberships, setMemberships] = useState<StoreMembership[]>([]);
  const [accessError, setAccessError] = useState('');
  const [store, setStore] = useState<StoreProfile>({
    id: 0,
    name: 'Stockmate Ice Cream',
    gstin: '',
    address: '',
    phone: '',
    currency: 'INR',
  });
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [poPreselect, setPoPreselect] = useState<number[]>([]);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const visibleNav = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => item.roles.includes(role)),
    [role]
  );

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3800);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      setAccessError('');
      const bRes = await authFetch('/api/bootstrap');
      const bData = await bRes.json();
      if (!bRes.ok) {
        if (bRes.status === 403) {
          setAccessError(bData.error || 'Access disabled by store owner.');
        } else {
          showToast(bData.error || 'Could not sync store data.', 'error');
        }
        return;
      }
      setStore(bData.store);
      setOverview(bData.overview);
      setRole((bData.role as StoreRole) || 'CASHIER');
      setMemberships(bData.memberships ?? []);
      setActiveStoreId(bData.store.id);

      const pRes = await authFetch('/api/products');
      const pData = await pRes.json();
      if (pRes.ok) {
        setProducts(pData.products ?? []);
      }
    } catch (err) {
      console.error('Refresh error:', err);
      showToast('Could not sync store data. Please retry.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (!user) {
        setActiveStoreId(null);
        setAccessError('');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (fbUser) {
      refreshWorkspace();
    }
  }, [fbUser, refreshWorkspace]);

  // Keep active tab within user's allowed role tabs
  useEffect(() => {
    if (!visibleNav.some((n) => n.id === activeTab) && visibleNav[0]) {
      setActiveTab(visibleNav[0].id);
    }
  }, [visibleNav, activeTab]);

  const handleSwitchStore = async (nextStoreId: number) => {
    setActiveStoreId(nextStoreId);
    await refreshWorkspace();
    showToast('Switched shop workspace.');
  };

  const handleQuickCreatePo = (ids?: number[]) => {
    if (role === 'CASHIER') {
      showToast('Only Owner, Manager, or Storekeeper can create POs.', 'error');
      return;
    }
    if (ids && ids.length) setPoPreselect(ids);
    setActiveTab('purchases');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F8FA] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Snowflake className="w-4 h-4 text-[#0E7490] animate-spin" />
          Loading Stockmate...
        </div>
      </div>
    );
  }

  if (!fbUser) {
    return (
      <>
        <LoginView onSignedIn={() => refreshWorkspace()} />
        <OfflineIndicator />
      </>
    );
  }

  if (accessError) {
    return (
      <div className="min-h-screen bg-[#F6F8FA] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md w-full space-y-4 text-center">
          <h1 className="font-display text-lg font-semibold text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">{accessError}</p>
          <button
            onClick={() => logOut()}
            className="px-4 py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const activeLabel = visibleNav.find((n) => n.id === activeTab)?.label ?? 'Overview';
  const canOpenPos = role === 'OWNER' || role === 'MANAGER' || role === 'CASHIER';

  return (
    <div className="min-h-screen bg-[#F6F8FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 sticky top-0 h-screen no-print">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-7 h-7 rounded-md bg-[#0E7490] text-white flex items-center justify-center shrink-0">
            <Snowflake className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
            Stockmate
          </span>
        </div>

        {memberships.length > 1 && (
          <div className="px-3 pt-3">
            <select
              value={store.id}
              onChange={(e) => handleSwitchStore(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md text-xs text-slate-800 bg-slate-50"
            >
              {memberships.map((m) => (
                <option key={m.storeId} value={m.storeId}>
                  {m.storeName} ({m.role})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-cyan-50 text-[#0E7490]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <div className="px-2">
            <p className="text-xs font-medium text-slate-900 truncate">{fbUser.displayName || store.name}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {role} · {fbUser.email}
            </p>
          </div>
          <button
            onClick={() => logOut()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-64 bg-white h-full flex flex-col shadow-xl">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-md bg-[#0E7490] text-white flex items-center justify-center">
                  <Snowflake className="w-4 h-4" />
                </div>
                <span className="font-display font-bold text-slate-900">Stockmate</span>
              </div>
              <button onClick={() => setMobileNavOpen(false)} className="text-slate-500 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {visibleNav.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => {
                    setActiveTab(id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    activeTab === id ? 'bg-cyan-50 text-[#0E7490]' : 'text-slate-600'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </nav>
            <div className="p-3 border-t border-slate-200 space-y-2">
              <p className="px-2 text-[11px] text-slate-500 truncate">{role} · {fbUser.email}</p>
              <button onClick={() => logOut()} className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-600">
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline truncate">{store.name}</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            {canOpenPos && activeTab !== 'pos' && (
              <button
                onClick={() => setActiveTab('pos')}
                className="px-3.5 py-1.5 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] transition-colors cursor-pointer whitespace-nowrap"
              >
                Open POS
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              stats={overview}
              storeName={store.name}
              onNavigate={setActiveTab}
              onRefresh={refreshWorkspace}
              onQuickCreatePo={handleQuickCreatePo}
              onToast={showToast}
            />
          )}
          {activeTab === 'pos' && (
            <PosView
              products={products}
              store={store}
              isOwner={role === 'OWNER'}
              onSaleComplete={refreshWorkspace}
              onToast={showToast}
            />
          )}
          {activeTab === 'stock' && (
            <StockView
              products={products}
              onRefresh={refreshWorkspace}
              onToast={showToast}
            />
          )}
          {activeTab === 'purchases' && (
            <PurchasesView
              products={products}
              preselectedProductIds={poPreselect}
              onClearPreselect={() => setPoPreselect([])}
              onRefresh={refreshWorkspace}
              onToast={showToast}
            />
          )}
          {activeTab === 'sales' && (
            <SalesHistoryView
              onRefresh={refreshWorkspace}
              onToast={showToast}
            />
          )}
          {activeTab === 'cash' && (
            <CashRegisterView
              onRefresh={refreshWorkspace}
              onToast={showToast}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsView
              products={products}
              role={role}
              onQuickCreatePo={handleQuickCreatePo}
              onToast={showToast}
            />
          )}
          {activeTab === 'team' && (
            <TeamView
              store={store}
              currentRole={role}
              onRefresh={refreshWorkspace}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Offline & Toast Feedback */}
      <OfflineIndicator />
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-sm shadow-sm no-print ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-slate-900 border-slate-800 text-white'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
