import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { GroupCategory } from '../shared/types.ts';

const CATEGORIES: Array<{ value: GroupCategory; label: string }> = [
  { value: 'makan', label: 'Makan Bareng' },
  { value: 'kos', label: 'Kos & Kontrakan' },
  { value: 'iuran', label: 'Iuran Kelompok' },
  { value: 'liburan', label: 'Liburan' },
  { value: 'lainnya', label: 'Lainnya' },
];

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserName: string;
  onCreate: (payload: {
    name: string;
    description: string;
    category: GroupCategory;
    memberNames: string[];
  }) => Promise<void>;
}

export function CreateGroupModal({
  isOpen,
  onClose,
  currentUserName,
  onCreate,
}: CreateGroupModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GroupCategory>('makan');
  const [memberInput, setMemberInput] = useState('');
  const [memberNames, setMemberNames] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  function addMember() {
    const trimmed = memberInput.trim();
    if (!trimmed) return;
    if (
      trimmed.toLowerCase() === currentUserName.toLowerCase() ||
      memberNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())
    ) {
      setMemberInput('');
      return;
    }
    setMemberNames((prev) => [...prev, trimmed]);
    setMemberInput('');
  }

  function removeMember(index: number) {
    setMemberNames((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Nama grup minimal 2 karakter.');
      return;
    }

    const pending = memberInput.trim();
    const allMembers =
      pending && !memberNames.some((n) => n.toLowerCase() === pending.toLowerCase())
        ? [...memberNames, pending]
        : memberNames;

    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        category,
        memberNames: allMembers,
      });
      setName('');
      setDescription('');
      setCategory('makan');
      setMemberInput('');
      setMemberNames([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat grup.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="sm:hidden pt-3">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto" />
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 id="create-group-title" className="text-lg font-bold text-slate-900">
            Buat Grup Patungan Baru
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-5">
          <div>
            <label htmlFor="group-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Nama grup
            </label>
            <input
              id="group-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kos Melati, Bukber Divisi, Liburan Bali"
              required
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 mb-2">Kategori</span>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => setCategory(cat.value)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap border ${
                    category === cat.value
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="group-desc" className="block text-sm font-medium text-slate-700 mb-1.5">
              Catatan singkat (opsional)
            </label>
            <textarea
              id="group-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Misalnya: Pembagian tagihan bulanan lantai 2"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600 resize-none"
            />
          </div>

          <div>
            <label htmlFor="member-input" className="block text-sm font-medium text-slate-700 mb-1.5">
              Tambahkan teman (bisa ditambah lagi nanti)
            </label>
            <div className="flex gap-2">
              <input
                id="member-input"
                type="text"
                value={memberInput}
                onChange={(e) => setMemberInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addMember();
                  }
                }}
                placeholder="Nama teman, tekan Tambah"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
              <button
                type="button"
                onClick={addMember}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-800 text-sm font-medium hover:bg-slate-200 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            </div>

            <ul className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              <li className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 text-sm">
                <span className="font-medium text-slate-900">{currentUserName}</span>
                <span className="text-xs text-slate-500">Anda · Pembuat grup</span>
              </li>
              {memberNames.map((memberName, idx) => (
                <li
                  key={`${memberName}-${idx}`}
                  className="flex items-center justify-between px-3.5 py-2 bg-white text-sm"
                >
                  <span className="text-slate-800">{memberName}</span>
                  <button
                    type="button"
                    onClick={() => removeMember(idx)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    aria-label={`Hapus ${memberName}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : 'Buat Grup'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
