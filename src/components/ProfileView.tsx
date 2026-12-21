import { useState, type FormEvent } from 'react';
import { LogOut } from 'lucide-react';
import type { UserProfile } from '../shared/types.ts';
import { AvatarCircle } from './ui/AvatarCircle.tsx';

interface ProfileViewProps {
  profile: UserProfile;
  onSave: (payload: {
    displayName: string;
    bankName: string | null;
    accountNumber: string | null;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ProfileView({ profile, onSave, onSignOut }: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bankName, setBankName] = useState(profile.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(profile.accountNumber ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!displayName.trim()) {
      setMessage({ type: 'err', text: 'Nama tampilan wajib diisi.' });
      return;
    }
    setSaving(true);
    try {
      await onSave({
        displayName: displayName.trim(),
        bankName: bankName.trim() || null,
        accountNumber: accountNumber.trim() || null,
      });
      setMessage({ type: 'ok', text: 'Profil berhasil diperbarui.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan profil.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto pt-6 pb-24 lg:pb-12 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Profil &amp; Rekening</h1>
        <p className="mt-1 text-sm text-slate-500">
          Info rekening Anda akan tampil otomatis di instruksi transfer agar teman lebih mudah
          melunasi.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
        <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
          <AvatarCircle name={profile.displayName} size="lg" />
          <div className="min-w-0">
            <p className="text-base font-bold text-slate-900 truncate">{profile.displayName}</p>
            <p className="text-sm text-slate-500 truncate">{profile.email}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="prof-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Nama tampilan
            </label>
            <input
              id="prof-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-bank" className="block text-sm font-medium text-slate-700 mb-1.5">
                Bank / E-Wallet
              </label>
              <input
                id="prof-bank"
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="BCA, Mandiri, GoPay, OVO"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
            <div>
              <label htmlFor="prof-acc" className="block text-sm font-medium text-slate-700 mb-1.5">
                Nomor rekening / HP
              </label>
              <input
                id="prof-acc"
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Contoh: 8420193847"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          {message && (
            <p
              className={`text-sm rounded-xl px-3.5 py-2.5 border ${
                message.type === 'ok'
                  ? 'text-teal-800 bg-teal-50 border-teal-200'
                  : 'text-rose-700 bg-rose-50 border-rose-200'
              }`}
              role="status"
            >
              {message.text}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Profil'}
          </button>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">Keluar dari akun</p>
          <p className="text-xs text-slate-500 mt-0.5">
            Anda tetap dapat melihat grup yang dibagikan lewat link undangan.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-semibold text-rose-700 hover:bg-rose-50 transition-colors flex items-center gap-2 shrink-0 whitespace-nowrap"
        >
          <LogOut className="w-4 h-4" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
}
