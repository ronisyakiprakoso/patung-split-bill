import { useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { computeDebtSummary, formatRupiah } from '../shared/debtSimplifier.ts';

interface DemoCardInfo {
  inviteCode: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  expenseCount: number;
  totalExpense: number;
  rawTransferCount: number;
  simplifiedTransferCount: number;
  savedTransferCount: number;
}

const DEMO_IMAGES: Record<string, string> = {
  'demo-kos': '/src/assets/images/group_kos_living_1797834428804.jpg',
  'demo-makan': '/src/assets/images/hero_dinner_split_1797834426721.jpg',
  'demo-trip': '/src/assets/images/group_trip_coffee_1797834430222.jpg',
};

const CATEGORY_LABELS: Record<string, string> = {
  kos: 'Kos & Kontrakan',
  makan: 'Makan Bareng',
  liburan: 'Liburan',
  iuran: 'Iuran Kelompok',
  lainnya: 'Lainnya',
};

interface LandingViewProps {
  demos: DemoCardInfo[];
  onGetStarted: () => void;
  onOpenDemo: (inviteCode: string) => void;
}

export function LandingView({ demos, onGetStarted, onOpenDemo }: LandingViewProps) {
  // Simulator interaktif penyederhanaan siklus A -> B -> C -> A
  const [ab, setAb] = useState(100000);
  const [bc, setBc] = useState(100000);
  const [ca, setCa] = useState(60000);

  const simSummary = useMemo(() => {
    const members = [
      { id: 1, name: 'Ayu', paymentNote: null },
      { id: 2, name: 'Bima', paymentNote: null },
      { id: 3, name: 'Citra', paymentNote: null },
    ];
    const expenses = [
      {
        paidByMemberId: 2,
        amount: Math.max(0, ab),
        isSettlement: false,
        splits: [{ memberId: 1, shareAmount: Math.max(0, ab) }],
      },
      {
        paidByMemberId: 3,
        amount: Math.max(0, bc),
        isSettlement: false,
        splits: [{ memberId: 2, shareAmount: Math.max(0, bc) }],
      },
      {
        paidByMemberId: 1,
        amount: Math.max(0, ca),
        isSettlement: false,
        splits: [{ memberId: 3, shareAmount: Math.max(0, ca) }],
      },
    ];
    return computeDebtSummary(members, expenses);
  }, [ab, bc, ca]);

  return (
    <div className="space-y-16 lg:space-y-24 pb-16">
      {/* Hero Split */}
      <section className="pt-8 lg:pt-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.1] [text-wrap:balance]">
              Patungan rapi, jumlah transfer paling sedikit.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Catat siapa bayar apa untuk makan bareng, kos, atau liburan. Bagi rata, persentase,
              atau nominal per orang, lalu bagikan link grup ke teman tanpa harus mendaftar.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={onGetStarted}
                className="min-h-[48px] px-6 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 active:scale-[0.99] transition-all whitespace-nowrap flex items-center justify-center gap-2"
              >
                <span>Buat Grup Sekarang</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenDemo('demo-kos')}
                className="min-h-[48px] px-5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Lihat Contoh Grup
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-64 sm:h-80 lg:h-full lg:min-h-[380px] rounded-2xl overflow-hidden border border-slate-200 bg-gradient-to-br from-slate-200 to-teal-100">
              <img
                src="/src/assets/images/hero_dinner_split_1797834426721.jpg"
                alt="Teman-teman makan bareng sambil membagi tagihan di meja kafe"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-900/75 via-slate-900/20 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 text-white">
                <p className="text-sm font-semibold">Makan bareng · Bayar kos · Iuran tim</p>
                <p className="text-xs text-slate-200 mt-1">
                  Buka link grup langsung dari ponsel tanpa perlu registrasi akun.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4-column summary strip */}
        <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">3 Metode</p>
            <p className="mt-1 text-sm text-slate-500">Bagi rata, persentase, atau nominal</p>
          </div>
          <div>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">Minimum Flow</p>
            <p className="mt-1 text-sm text-slate-500">Sederhanakan utang berantai otomatis</p>
          </div>
          <div>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">Link Instan</p>
            <p className="mt-1 text-sm text-slate-500">Teman bisa cek rincian tanpa daftar</p>
          </div>
          <div>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">WhatsApp</p>
            <p className="mt-1 text-sm text-slate-500">Salin &amp; kirim ringkasan satu ketuk</p>
          </div>
        </div>
      </section>

      {/* Simulator Interaktif Algoritma */}
      <section id="cara-kerja" className="scroll-mt-20">
        <div className="max-w-2xl mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
            Coba sendiri cara utang disederhanakan
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600">
            Ubah nominal di bawah untuk melihat bagaimana siklus utang Ayu, Bima, dan Citra
            dipangkas menjadi transfer paling sedikit.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Utang Awal (3 transaksi)</h3>
              <button
                type="button"
                onClick={() => {
                  setAb(100000);
                  setBc(100000);
                  setCa(60000);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-slate-700 font-medium">Ayu berutang ke Bima</span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {formatRupiah(ab)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={300000}
                  step={10000}
                  value={ab}
                  onChange={(e) => setAb(Number(e.target.value))}
                  aria-label="Utang Ayu ke Bima"
                  className="w-full accent-teal-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-slate-700 font-medium">Bima berutang ke Citra</span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {formatRupiah(bc)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={300000}
                  step={10000}
                  value={bc}
                  onChange={(e) => setBc(Number(e.target.value))}
                  aria-label="Utang Bima ke Citra"
                  className="w-full accent-teal-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-slate-700 font-medium">Citra berutang ke Ayu</span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {formatRupiah(ca)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={300000}
                  step={10000}
                  value={ca}
                  onChange={(e) => setCa(Number(e.target.value))}
                  aria-label="Utang Citra ke Ayu"
                  className="w-full accent-teal-600 cursor-pointer"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 lg:border-l lg:border-slate-100 lg:pl-8 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900">Hasil Penyederhanaan</h3>
                <span className="text-xs font-mono tabular-nums font-semibold text-teal-700">
                  {simSummary.rawTransferCount} → {simSummary.simplifiedTransferCount} transfer
                </span>
              </div>

              {simSummary.isAllSettled ? (
                <div className="py-6 text-sm text-teal-800 bg-teal-50 rounded-xl px-4 text-center font-medium">
                  Semua utang saling meniadakan (0 transaksi transfer).
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {simSummary.simplifiedTransfers.map((tr, idx) => (
                    <li
                      key={`${tr.fromMemberId}-${tr.toMemberId}-${idx}`}
                      className="px-4 py-3.5 flex items-center justify-between text-sm"
                    >
                      <span className="font-semibold text-slate-900">
                        {tr.fromName} → {tr.toName}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-teal-700">
                        {formatRupiah(tr.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="text-xs text-slate-500">
              {simSummary.savedTransferCount > 0
                ? `Hemat ${simSummary.savedTransferCount} kali transfer karena saldo bersih setiap anggota dicocokkan langsung antara debitur dan kreditur.`
                : 'Setiap pasangan sudah berada pada jumlah transfer minimum.'}
            </div>
          </div>
        </div>
      </section>

      {/* Contoh Kasus Nyata (Bisa Dibuka Tanpa Login) */}
      <section id="demo" className="scroll-mt-20">
        <div className="max-w-2xl mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
            Jelajahi contoh grup tanpa daftar
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600">
            Pilih salah satu kasus di bawah untuk melihat rincian pengeluaran, saldo tiap anggota,
            dan hasil ringkasan WhatsApp.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {demos.map((demo) => (
            <button
              key={demo.inviteCode}
              type="button"
              onClick={() => onOpenDemo(demo.inviteCode)}
              className="group text-left bg-white border border-slate-200 rounded-2xl overflow-hidden hover:border-teal-400 transition-colors flex flex-col"
            >
              <div className="h-44 w-full bg-gradient-to-br from-slate-200 to-slate-100 overflow-hidden">
                <img
                  src={DEMO_IMAGES[demo.inviteCode] ?? '/src/assets/images/hero_dinner_split_1797834426721.jpg'}
                  alt={demo.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {CATEGORY_LABELS[demo.category] ?? demo.category} · {demo.memberCount} anggota ·{' '}
                    {demo.expenseCount} pengeluaran
                  </p>
                  <h3 className="mt-1.5 text-lg font-bold text-slate-900 group-hover:text-teal-700 transition-colors">
                    {demo.name}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 line-clamp-2">{demo.description}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-mono font-bold tabular-nums text-slate-900">
                    {formatRupiah(demo.totalExpense)}
                  </span>
                  <span className="text-xs text-teal-700 font-medium whitespace-nowrap">
                    {demo.rawTransferCount} → {demo.simplifiedTransferCount} transfer
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
