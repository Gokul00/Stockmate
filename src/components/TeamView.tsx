import { useEffect, useState } from 'react';
import { UserPlus, Trash2, ShieldCheck, Store } from 'lucide-react';
import type { StaffMember, StoreProfile, StoreRole } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';

interface TeamViewProps {
  store: StoreProfile;
  currentRole: StoreRole;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const ROLE_DESCRIPTIONS: { role: StoreRole; label: string; access: string }[] = [
  {
    role: 'OWNER',
    label: 'Owner',
    access: 'Full shop control: manage staff logins, store GST profile, expired-batch override, all 8 reports & payments.',
  },
  {
    role: 'MANAGER',
    label: 'Manager',
    access: 'Daily operations: POS billing, stock & freezers, PO/GRN, supplier payments, shifts & all 8 reports.',
  },
  {
    role: 'CASHIER',
    label: 'Cashier',
    access: 'Counter staff: POS billing, thermal receipts, invoice returns, and cash drawer shift closing only.',
  },
  {
    role: 'STOREKEEPER',
    label: 'Storekeeper',
    access: 'Freezer & receiving staff: batches, damage/meltage, freezer audits, PO/GRN receiving & expiry/reorder reports.',
  },
];

export function TeamView({ store, currentRole, onRefresh, onToast }: TeamViewProps) {
  const isOwner = currentRole === 'OWNER';
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);

  const [storeForm, setStoreForm] = useState({
    name: store.name,
    gstin: store.gstin ?? '',
    phone: store.phone ?? '',
    address: store.address ?? '',
  });
  const [savingStore, setSavingStore] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'MANAGER' | 'CASHIER' | 'STOREKEEPER'>('CASHIER');
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    setStoreForm({
      name: store.name,
      gstin: store.gstin ?? '',
      phone: store.phone ?? '',
      address: store.address ?? '',
    });
  }, [store]);

  const loadStaff = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/staff');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load staff');
      setStaff(data.staff ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load staff', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, [store.id]);

  const saveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingStore(true);
    try {
      const res = await authFetch('/api/store', {
        method: 'PUT',
        body: JSON.stringify(storeForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save store profile');
      onToast('Shop profile updated.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save store profile', 'error');
    } finally {
      setSavingStore(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setInviting(true);
    try {
      const res = await authFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail,
          displayName: inviteName,
          role: inviteRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add staff member');
      setInviteEmail('');
      setInviteName('');
      onToast(`${data.member.email} can now sign in with Google as ${inviteRole}.`);
      loadStaff();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invite failed', 'error');
    } finally {
      setInviting(false);
    }
  };

  const updateMember = async (id: number, patch: { role?: StoreRole; active?: boolean }) => {
    try {
      const res = await authFetch(`/api/staff/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      onToast('Staff access updated.');
      loadStaff();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const removeMember = async (id: number, email: string) => {
    try {
      const res = await authFetch(`/api/staff/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Remove failed');
      onToast(`Removed ${email} from store.`);
      loadStaff();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Remove failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Team & Store Settings</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage your shop receipt details and staff logins synced across Android & desktop devices
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Shop Profile */}
        <form onSubmit={saveStore} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Store className="w-4 h-4 text-[#0E7490]" />
            <h2 className="font-display text-base font-semibold text-slate-900">Shop Profile & Receipt Header</h2>
          </div>
          <label className="block text-xs text-slate-600">
            Shop Name
            <input
              required
              disabled={!isOwner}
              value={storeForm.name}
              onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md text-sm disabled:bg-slate-50"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-slate-600">
              GSTIN
              <input
                disabled={!isOwner}
                value={storeForm.gstin}
                onChange={(e) => setStoreForm({ ...storeForm, gstin: e.target.value })}
                placeholder="29ABCDE1234F1Z5"
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md font-mono text-xs disabled:bg-slate-50"
              />
            </label>
            <label className="block text-xs text-slate-600">
              Phone
              <input
                disabled={!isOwner}
                value={storeForm.phone}
                onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md font-mono text-xs disabled:bg-slate-50"
              />
            </label>
          </div>
          <label className="block text-xs text-slate-600">
            Address
            <textarea
              rows={2}
              disabled={!isOwner}
              value={storeForm.address}
              onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md text-xs disabled:bg-slate-50"
            />
          </label>
          {isOwner && (
            <button
              type="submit"
              disabled={savingStore}
              className="px-4 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer disabled:opacity-60"
            >
              {savingStore ? 'Saving...' : 'Save Shop Profile'}
            </button>
          )}
        </form>

        {/* Invite Staff Login */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <UserPlus className="w-4 h-4 text-[#0E7490]" />
            <h2 className="font-display text-base font-semibold text-slate-900">Staff Logins</h2>
          </div>

          {isOwner ? (
            <form onSubmit={handleInvite} className="grid sm:grid-cols-12 gap-2 text-xs">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Staff Google email"
                className="sm:col-span-5 px-3 py-2 border border-slate-200 rounded-md"
              />
              <input
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Name (optional)"
                className="sm:col-span-3 px-3 py-2 border border-slate-200 rounded-md"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'MANAGER' | 'CASHIER' | 'STOREKEEPER')}
                className="sm:col-span-2 px-2 py-2 border border-slate-200 rounded-md"
              >
                <option value="CASHIER">Cashier</option>
                <option value="STOREKEEPER">Storekeeper</option>
                <option value="MANAGER">Manager</option>
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="sm:col-span-2 px-3 py-2 rounded-md bg-[#0E7490] text-white font-medium hover:bg-[#0B5E75] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {inviting ? 'Adding...' : 'Add Staff'}
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-500">
              Only the shop owner can invite, edit, or deactivate staff accounts.
            </p>
          )}

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Staff Member</th>
                  <th className="text-left font-medium px-3 py-2">Role</th>
                  <th className="text-left font-medium px-3 py-2">Status</th>
                  {isOwner && <th className="text-right font-medium px-3 py-2">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-slate-500">Loading staff...</td>
                  </tr>
                ) : (
                  staff.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">{m.displayName || m.email}</p>
                        <p className="text-[11px] text-slate-500 font-mono">{m.email}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        {isOwner && m.role !== 'OWNER' ? (
                          <select
                            value={m.role}
                            onChange={(e) => updateMember(m.id, { role: e.target.value as StoreRole })}
                            className="px-2 py-1 border border-slate-200 rounded text-xs"
                          >
                            <option value="MANAGER">Manager</option>
                            <option value="CASHIER">Cashier</option>
                            <option value="STOREKEEPER">Storekeeper</option>
                          </select>
                        ) : (
                          <span className="font-medium text-slate-800">{m.role}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={!m.active ? 'text-red-700' : m.userId ? 'text-emerald-700' : 'text-amber-700'}>
                          {!m.active ? 'Disabled' : m.userId ? 'Active' : 'Invited'}
                        </span>
                      </td>
                      {isOwner && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {m.role !== 'OWNER' && (
                            <div className="inline-flex items-center gap-3">
                              <button
                                onClick={() => updateMember(m.id, { active: !m.active })}
                                className="text-[#0E7490] hover:underline font-medium cursor-pointer"
                              >
                                {m.active ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                onClick={() => removeMember(m.id, m.email)}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                                aria-label="Remove staff"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Role Permissions Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0E7490]" />
          <h2 className="font-display text-base font-semibold text-slate-900">Role Permissions</h2>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ROLE_DESCRIPTIONS.map((rd) => (
            <div key={rd.role} className="border border-slate-200 rounded-md p-3.5">
              <p className="text-sm font-semibold text-slate-900">{rd.label}</p>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{rd.access}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
