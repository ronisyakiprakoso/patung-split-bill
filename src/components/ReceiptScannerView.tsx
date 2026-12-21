import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  ImagePlus,
  Loader2,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ReceiptItem, ScannedReceipt } from '../shared/types.ts';
import { buildWhatsAppUrl, formatRupiah } from '../shared/debtSimplifier.ts';

function formatExactId(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.round(rounded)) >= 0.01;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(rounded);
}

function formatRatePct(rate: number): string {
  const pct = rate * 100;
  if (Math.abs(pct - Math.round(pct)) < 0.08) {
    return `${Math.round(pct)}%`;
  }
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

function parseIdCurrency(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '');
  if (!cleaned) return NaN;
  // Jika ada koma dan titik, titik dianggap pemisah ribuan dan koma desimal (format ID)
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number(cleaned.replace(/\./g, '').replace(',', '.'));
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.'));
  }
  // Jika hanya ada titik dan tepat 1-2 digit setelah titik terakhir, anggap desimal
  const dotParts = cleaned.split('.');
  if (dotParts.length === 2 && dotParts[1].length <= 2) {
    return Number(cleaned);
  }
  return Number(cleaned.replace(/\./g, ''));
}

function buildSampleReceipt(): ScannedReceipt {
  return {
    merchantName: 'Klappertaart Huize & Resto',
    receiptDate: '2019-06-25',
    imagePreviewUrl: '/assets/aistudio/image_f2f314e3.png',
    items: [
      { id: 's1', name: 'Klappertaart Cheese Large', quantity: 1, unitPrice: 21363.64, lineTotal: 21363.64 },
      { id: 's2', name: 'Choco Lollypop', quantity: 1, unitPrice: 9090.91, lineTotal: 9090.91 },
      { id: 's3', name: 'Klappertaart Ice Cream', quantity: 1, unitPrice: 49090.91, lineTotal: 49090.91 },
      { id: 's4', name: 'Bogor Fresh Drink', quantity: 1, unitPrice: 20000, lineTotal: 20000 },
      { id: 's5', name: 'Cookies & Cream Shake', quantity: 1, unitPrice: 27727.27, lineTotal: 27727.27 },
      { id: 's6', name: 'Milk Shake Vanila', quantity: 1, unitPrice: 26818.18, lineTotal: 26818.18 },
      { id: 's7', name: 'Milk Shake Strawberry', quantity: 1, unitPrice: 26818.18, lineTotal: 26818.18 },
    ],
    subtotal: 180909.09,
    tax: 18090.91,
    serviceCharge: 0,
    discount: 0,
    total: 199000,
  };
}

async function compressImageToJpeg(file: File): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1024;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Gagal memproses gambar di browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        const base64 = dataUrl.split(',')[1] ?? '';
        resolve({ dataUrl, base64, mimeType: 'image/jpeg' });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Foto tidak dapat dibaca. Coba pilih file JPG atau PNG.'));
    };
    img.src = objectUrl;
  });
}

interface ReceiptScannerViewProps {
  onOpenGroups: () => void;
}

export function ReceiptScannerView({ onOpenGroups }: ReceiptScannerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const processFileRef = useRef<(file: File) => void>(() => {});
  const scanningRef = useRef(false);

  const [receipt, setReceipt] = useState<ScannedReceipt | null>(null);
  const [isSample, setIsSample] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(true);

  const [mode, setMode] = useState<'checklist' | 'people'>('checklist');
  const [payerName, setPayerName] = useState('Pembayar Utama');
  const [payerAccount, setPayerAccount] = useState('');

  // Mode 1: Klik pesanan per qty (maksimal sesuai qty item)
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});

  // Mode 2: Bagi per orang
  const [people, setPeople] = useState<string[]>(['Saya', 'Teman 1', 'Teman 2']);
  const [newPersonName, setNewPersonName] = useState('');
  const [assignments, setAssignments] = useState<Record<string, string[]>>({});

  // Edit item state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editQty, setEditQty] = useState('1');
  const [editPrice, setEditPrice] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [showAddItem, setShowAddItem] = useState(false);

  const [copied, setCopied] = useState(false);

  function applyLoadedReceipt(data: ScannedReceipt, sampleFlag: boolean) {
    setReceipt(data);
    setIsSample(sampleFlag);
    setSelectedQty({});
    setAssignments({});
    setEditingItemId(null);
    setShowAddItem(false);
    setError(null);
  }

  async function processFile(file: File) {
    setError(null);
    setScanning(true);
    try {
      const compressed = await compressImageToJpeg(file);
      const res = await fetch('/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? 'Gagal membaca foto struk.');
      }
      const parsed = json.receipt as Omit<ScannedReceipt, 'imagePreviewUrl' | 'items'> & {
        items: Array<{ name: string; quantity: number; unitPrice: number; lineTotal: number }>;
      };
      const itemsWithIds: ReceiptItem[] = parsed.items.map((item, idx) => ({
        id: `item-${Date.now()}-${idx}`,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      }));
      applyLoadedReceipt(
        {
          merchantName: parsed.merchantName,
          receiptDate: parsed.receiptDate,
          items: itemsWithIds,
          subtotal: parsed.subtotal,
          tax: parsed.tax,
          serviceCharge: parsed.serviceCharge,
          discount: parsed.discount,
          total: parsed.total,
          imagePreviewUrl: compressed.dataUrl,
        },
        false,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca foto struk.');
    } finally {
      setScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  }

  processFileRef.current = processFile;
  scanningRef.current = scanning;

  useEffect(() => {
    const hasFilePayload = (e: globalThis.DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'));

    const onDragEnter = (e: globalThis.DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragCounterRef.current += 1;
      setIsDragging(true);
    };

    const onDragOver = (e: globalThis.DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const onDragLeave = (e: globalThis.DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    };

    const onDrop = (e: globalThis.DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);
      if (scanningRef.current) return;

      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setError('File harus berupa gambar (JPG, PNG, atau WebP).');
        return;
      }
      processFileRef.current(file);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const allItemsSubtotal = useMemo(() => {
    if (!receipt) return 0;
    return receipt.items.reduce((sum, i) => sum + i.lineTotal, 0);
  }, [receipt]);

  // Rate display helpers (Indonesian restaurant PB1 is often calculated on subtotal + serviceCharge)
  const chargeLabels = useMemo(() => {
    if (!receipt || allItemsSubtotal <= 0) {
      return { servicePct: '', taxPct: '', taxOnService: false };
    }
    const servicePct =
      receipt.serviceCharge > 0 ? formatRatePct(receipt.serviceCharge / allItemsSubtotal) : '';
    let taxPct = '';
    let taxOnService = false;
    if (receipt.tax > 0) {
      const rateOnSub = receipt.tax / allItemsSubtotal;
      const rateOnSubPlusSrv =
        receipt.serviceCharge > 0 ? receipt.tax / (allItemsSubtotal + receipt.serviceCharge) : rateOnSub;
      const distSub = Math.abs(rateOnSub * 100 - Math.round(rateOnSub * 100));
      const distSubPlusSrv = Math.abs(rateOnSubPlusSrv * 100 - Math.round(rateOnSubPlusSrv * 100));
      if (receipt.serviceCharge > 0 && distSubPlusSrv + 0.05 < distSub) {
        taxPct = formatRatePct(rateOnSubPlusSrv);
        taxOnService = true;
      } else {
        taxPct = formatRatePct(rateOnSub);
      }
    }
    return { servicePct, taxPct, taxOnService };
  }, [receipt, allItemsSubtotal]);

  // Calculation for Mode 1: Klik pesanan per qty
  const checklistCalc = useMemo(() => {
    if (!receipt) {
      return {
        subtotal: 0,
        taxShare: 0,
        serviceShare: 0,
        discountShare: 0,
        finalTotal: 0,
        pickedQtyTotal: 0,
        availableQtyTotal: 0,
      };
    }
    let pickedQtyTotal = 0;
    let availableQtyTotal = 0;
    const subtotal = receipt.items.reduce((sum, item) => {
      const maxQty = Math.max(1, Math.round(item.quantity));
      const picked = Math.min(maxQty, Math.max(0, selectedQty[item.id] ?? 0));
      availableQtyTotal += maxQty;
      pickedQtyTotal += picked;
      return sum + (item.lineTotal / maxQty) * picked;
    }, 0);

    const ratio = allItemsSubtotal > 0 ? subtotal / allItemsSubtotal : 0;
    const taxShare = receipt.tax * ratio;
    const serviceShare = receipt.serviceCharge * ratio;
    const discountShare = receipt.discount * ratio;
    const finalTotal = Math.max(0, subtotal + taxShare + serviceShare - discountShare);
    return {
      subtotal,
      taxShare,
      serviceShare,
      discountShare,
      finalTotal,
      pickedQtyTotal,
      availableQtyTotal,
    };
  }, [receipt, selectedQty, allItemsSubtotal]);

  // Calculation for Mode 2: Bagi per Orang
  const peopleBreakdown = useMemo(() => {
    if (!receipt) return [];
    const perPersonSub = new Map<string, number>();
    const perPersonItems = new Map<string, Array<{ name: string; share: number }>>();
    for (const p of people) {
      perPersonSub.set(p, 0);
      perPersonItems.set(p, []);
    }

    let unassignedTotal = 0;
    for (const item of receipt.items) {
      const assigned = (assignments[item.id] ?? []).filter((p) => people.includes(p));
      if (assigned.length === 0) {
        unassignedTotal += item.lineTotal;
        continue;
      }
      const share = item.lineTotal / assigned.length;
      for (const p of assigned) {
        perPersonSub.set(p, (perPersonSub.get(p) ?? 0) + share);
        perPersonItems.get(p)?.push({
          name: assigned.length > 1 ? `${item.name} (÷${assigned.length})` : item.name,
          share,
        });
      }
    }

    const rows = people.map((p) => {
      const sub = perPersonSub.get(p) ?? 0;
      const ratio = allItemsSubtotal > 0 ? sub / allItemsSubtotal : 0;
      const taxShare = receipt.tax * ratio;
      const serviceShare = receipt.serviceCharge * ratio;
      const discountShare = receipt.discount * ratio;
      const total = Math.max(0, sub + taxShare + serviceShare - discountShare);
      return {
        name: p,
        items: perPersonItems.get(p) ?? [],
        subtotal: sub,
        taxShare,
        serviceShare,
        discountShare,
        total,
      };
    });

    return { rows, unassignedTotal };
  }, [receipt, people, assignments, allItemsSubtotal]);

  function pickOneItem(item: ReceiptItem) {
    const maxQty = Math.max(1, Math.round(item.quantity));
    setSelectedQty((prev) => {
      const current = prev[item.id] ?? 0;
      if (current >= maxQty) return prev;
      return { ...prev, [item.id]: current + 1 };
    });
  }

  function unpickOneItem(itemId: string) {
    setSelectedQty((prev) => {
      const current = prev[itemId] ?? 0;
      if (current <= 0) return prev;
      const next = { ...prev };
      if (current <= 1) {
        delete next[itemId];
      } else {
        next[itemId] = current - 1;
      }
      return next;
    });
  }

  function togglePersonForItem(itemId: string, person: string) {
    setAssignments((prev) => {
      const current = prev[itemId] ?? [];
      const next = current.includes(person)
        ? current.filter((p) => p !== person)
        : [...current, person];
      return { ...prev, [itemId]: next };
    });
  }

  function addPerson() {
    const trimmed = newPersonName.trim();
    if (!trimmed) return;
    if (people.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      setNewPersonName('');
      return;
    }
    setPeople((prev) => [...prev, trimmed]);
    setNewPersonName('');
  }

  function removePerson(person: string) {
    setPeople((prev) => prev.filter((p) => p !== person));
    setAssignments((prev) => {
      const next: Record<string, string[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        next[k] = list.filter((p) => p !== person);
      }
      return next;
    });
  }

  function saveEditItem(itemId: string) {
    if (!receipt) return;
    const cleanedPrice = parseIdCurrency(editPrice);
    const cleanedQty = Math.max(1, Math.round(Number(editQty.replace(/[^\d]/g, '')) || 1));
    if (!editName.trim() || Number.isNaN(cleanedPrice) || cleanedPrice <= 0) return;
    setReceipt({
      ...receipt,
      items: receipt.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              name: editName.trim(),
              quantity: cleanedQty,
              unitPrice: cleanedPrice / cleanedQty,
              lineTotal: cleanedPrice,
            }
          : item,
      ),
    });
    setSelectedQty((prev) => {
      const cur = prev[itemId] ?? 0;
      if (cur <= cleanedQty) return prev;
      return { ...prev, [itemId]: cleanedQty };
    });
    setEditingItemId(null);
  }

  function deleteItem(itemId: string) {
    if (!receipt) return;
    setReceipt({
      ...receipt,
      items: receipt.items.filter((i) => i.id !== itemId),
    });
    setSelectedQty((prev) => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }

  function addManualItem() {
    if (!receipt) return;
    const cleanedPrice = parseIdCurrency(newItemPrice);
    const cleanedQty = Math.max(1, Math.round(Number(newItemQty.replace(/[^\d]/g, '')) || 1));
    if (!newItemName.trim() || Number.isNaN(cleanedPrice) || cleanedPrice <= 0) return;
    const newId = `manual-${Date.now()}`;
    setReceipt({
      ...receipt,
      items: [
        ...receipt.items,
        {
          id: newId,
          name: newItemName.trim(),
          quantity: cleanedQty,
          unitPrice: cleanedPrice / cleanedQty,
          lineTotal: cleanedPrice,
        },
      ],
    });
    setNewItemName('');
    setNewItemQty('1');
    setNewItemPrice('');
    setShowAddItem(false);
  }

  function updateExtra(field: 'tax' | 'serviceCharge' | 'discount', raw: string) {
    if (!receipt) return;
    const val = Number(raw.replace(/[^\d]/g, '')) || 0;
    setReceipt({ ...receipt, [field]: val });
  }

  function buildShareText(): string {
    if (!receipt) return '';
    const payerLabel = payerName.trim() || 'Pembayar Utama';
    const accLine = payerAccount.trim() ? ` (${payerAccount.trim()})` : '';
    const lines: string[] = [];
    lines.push(`*Bagi Tagihan: ${receipt.merchantName}*`);
    if (receipt.receiptDate) lines.push(`Tanggal: ${receipt.receiptDate}`);
    lines.push(`Total struk: ${formatRupiah(Math.round(allItemsSubtotal + receipt.tax + receipt.serviceCharge - receipt.discount))}`);
    lines.push('');

    if (mode === 'checklist') {
      const selected = receipt.items.filter((i) => (selectedQty[i.id] ?? 0) > 0);
      lines.push('*Pesanan yang dipilih:*');
      for (const item of selected) {
        const maxQty = Math.max(1, Math.round(item.quantity));
        const picked = Math.min(maxQty, selectedQty[item.id] ?? 0);
        const label = maxQty > 1 ? `${picked}× ${item.name}` : item.name;
        lines.push(`• ${label}: ${formatRupiah(Math.round((item.lineTotal / maxQty) * picked))}`);
      }
      if (checklistCalc.serviceShare > 0) {
        lines.push(
          `• Biaya layanan${chargeLabels.servicePct ? ` (${chargeLabels.servicePct})` : ''}: ${formatRupiah(Math.round(checklistCalc.serviceShare))}`,
        );
      }
      if (checklistCalc.taxShare > 0) {
        lines.push(
          `• Pajak${chargeLabels.taxPct ? ` (${chargeLabels.taxPct})` : ''}: ${formatRupiah(Math.round(checklistCalc.taxShare))}`,
        );
      }
      if (checklistCalc.discountShare > 0) {
        lines.push(`• Diskon: -${formatRupiah(Math.round(checklistCalc.discountShare))}`);
      }
      lines.push('');
      lines.push(`*Transfer ke ${payerLabel}${accLine}: ${formatRupiah(Math.round(checklistCalc.finalTotal))}*`);
    } else if (!Array.isArray(peopleBreakdown)) {
      lines.push(`*Transfer ke ${payerLabel}${accLine}:*`);
      for (const row of peopleBreakdown.rows) {
        if (row.total <= 0) continue;
        lines.push(`• ${row.name}: *${formatRupiah(Math.round(row.total))}*`);
      }
    }

    return lines.join('\n');
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(buildShareText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Gagal menyalin rincian.');
    }
  }

  const grandBillTotal = receipt
    ? allItemsSubtotal + receipt.tax + receipt.serviceCharge - receipt.discount
    : 0;

  return (
    <div className="relative pt-6 lg:pt-10 pb-28 lg:pb-16 space-y-8">
      {/* Full-area Drag & Drop Overlay */}
      {isDragging && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none"
          aria-live="polite"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-teal-400 bg-white px-8 py-12 text-center shadow-xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center mb-4">
              <Upload className="w-7 h-7" />
            </div>
            <p className="text-lg font-bold text-slate-900">Lepaskan foto struk di sini</p>
            <p className="mt-1 text-sm text-slate-500">
              Mendukung gambar JPG, PNG, atau WebP
            </p>
          </div>
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {!receipt ? (
        <div className="space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.12] [text-wrap:balance]">
                Foto struk, ceklis pesananmu, selesai.
              </h1>
              <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Tidak perlu hitung manual atau bagi rata kalau pesanan teman berbeda-beda. Cukup
                foto nota makan — sistem langsung membaca semua menu, harga, dan pajak lalu
                menghitung total yang harus dibayar ke pembayar utama.
              </p>

              <div className="mt-7 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[50px] px-6 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  {scanning ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Membaca struk...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-4 h-4" />
                      <span>Foto Struk</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[50px] px-5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  <span>Unggah dari Galeri</span>
                </button>

                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => applyLoadedReceipt(buildSampleReceipt(), true)}
                  className="min-h-[50px] px-5 rounded-xl bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Coba Contoh Struk</span>
                </button>
              </div>

              <button
                type="button"
                disabled={scanning}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 w-full max-w-xl min-h-[76px] px-4 py-3.5 rounded-2xl border-2 border-dashed border-slate-300 bg-white/70 hover:border-teal-500 hover:bg-teal-50/40 transition-colors flex items-center justify-center gap-3 text-left disabled:opacity-60"
              >
                <Upload className="w-5 h-5 text-teal-600 shrink-0" />
                <span className="text-sm text-slate-600">
                  <span className="font-semibold text-slate-800">Seret &amp; lepas foto struk</span>{' '}
                  ke area ini, atau klik untuk memilih file (JPG, PNG, WebP).
                </span>
              </button>

              {error && (
                <p className="mt-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3" role="alert">
                  {error}
                </p>
              )}
            </div>

            <div className="lg:col-span-5">
              <button
                type="button"
                onClick={() => applyLoadedReceipt(buildSampleReceipt(), true)}
                className="w-full h-full min-h-[280px] group relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 text-left"
              >
                <img
                  src="/assets/aistudio/image_f2f314e3.png"
                  alt="Contoh foto struk Klappertaart Huize & Resto"
                  fetchPriority="high"
                  className="w-full h-full max-h-[380px] object-cover opacity-90 group-hover:scale-[1.02] transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/30 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 text-white">
                  <p className="text-xs text-slate-300">Klik untuk langsung mencoba</p>
                  <p className="text-base font-bold mt-0.5">Struk Klappertaart Huize &amp; Resto</p>
                  <p className="text-xs font-mono tabular-nums text-teal-300 mt-1">
                    7 pesanan · Pajak 10% · Total Rp 199.000
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* 3 langkah singkat + penjelasan kapan pakai Grup */}
          <div className="pt-8 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <p className="text-xs font-mono font-semibold text-teal-700">01</p>
              <h2 className="mt-1 text-base font-bold text-slate-900">Foto atau unggah struk</h2>
              <p className="mt-1 text-sm text-slate-600">
                Sistem langsung membaca setiap nama menu, harga, pajak (PB1/PPN), dan total akhir
                secara otomatis.
              </p>
            </div>
            <div>
              <p className="text-xs font-mono font-semibold text-teal-700">02</p>
              <h2 className="mt-1 text-base font-bold text-slate-900">Klik pesanan yang dipilih</h2>
              <p className="mt-1 text-sm text-slate-600">
                Tinggal klik menu sesuai pesanan — batas klik otomatis mengikuti qty pada struk
                (1 qty = 1× klik, 4 qty = 4× klik, dst.) lalu pajak dan layanan ikut terhitung.
              </p>
            </div>
            <div>
              <p className="text-xs font-mono font-semibold text-teal-700">03</p>
              <h2 className="mt-1 text-base font-bold text-slate-900">Kirim nominal ke WhatsApp</h2>
              <p className="mt-1 text-sm text-slate-600">
                Total yang harus dibayar ke pembayar utama langsung muncul dan siap disalin atau
                dikirim ke grup WhatsApp.
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Punya banyak tagihan (kos, liburan, atau iuran)?
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Kalau cuma 1 struk dibagi rata memang cukup dibagi 3. Mode <strong>Grup Patungan</strong>{' '}
                berguna saat ada banyak pembayaran dari orang berbeda — sehingga utang berantai
                (A → B → C → A) disederhanakan menjadi transfer paling sedikit.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenGroups}
              className="min-h-[44px] px-5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Buka Grup Patungan
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Header hasil scan */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">
                {isSample ? 'Contoh struk interaktif' : 'Hasil pindaian foto struk'} ·{' '}
                {receipt.items.length} item
                {receipt.receiptDate ? ` · ${receipt.receiptDate}` : ''}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 truncate mt-0.5">
                {receipt.merchantName}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-2"
              >
                {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                <span>Ganti Foto</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  setError(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 hover:bg-slate-200 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Ulangi</span>
              </button>
            </div>
          </div>

          {error && (
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3" role="alert">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Kolom kiri: daftar pesanan + ceklis */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setMode('checklist')}
                  className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    mode === 'checklist'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ceklis Pesanan
                </button>
                <button
                  type="button"
                  onClick={() => setMode('people')}
                  className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    mode === 'people'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bagi per Orang
                </button>
              </div>

              {mode === 'people' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-medium text-slate-600">
                    Tambahkan nama teman, lalu pilih siapa memesan tiap menu di bawah:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {people.map((person) => (
                      <span
                        key={person}
                        className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-800"
                      >
                        <span>{person}</span>
                        {people.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removePerson(person)}
                            className="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-600"
                            aria-label={`Hapus ${person}`}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newPersonName}
                      onChange={(e) => setNewPersonName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addPerson();
                        }
                      }}
                      placeholder="Tambah nama teman..."
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={addPerson}
                      className="min-h-[40px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap"
                    >
                      Tambah
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">
                    Daftar Pesanan ({receipt.items.length})
                  </h2>
                  {mode === 'checklist' && (
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, number> = {};
                          for (const item of receipt.items) {
                            all[item.id] = Math.max(1, Math.round(item.quantity));
                          }
                          setSelectedQty(all);
                        }}
                        className="text-teal-700 hover:underline"
                      >
                        Pilih semua
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedQty({})}
                        className="text-slate-500 hover:underline"
                      >
                        Kosongkan
                      </button>
                    </div>
                  )}
                </div>

                <ul className="divide-y divide-slate-100">
                  {receipt.items.map((item) => {
                    const isEditing = editingItemId === item.id;
                    const maxQty = Math.max(1, Math.round(item.quantity));
                    const picked = Math.min(maxQty, Math.max(0, selectedQty[item.id] ?? 0));
                    const isExhausted = picked >= maxQty;
                    const unitPrice = item.lineTotal / maxQty;
                    const pickedAmount = unitPrice * picked;
                    const assignedList = assignments[item.id] ?? [];

                    return (
                      <li key={item.id} className="px-4 sm:px-5 py-3.5">
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                placeholder="Nama menu"
                                className="sm:col-span-6 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                              />
                              <input
                                type="text"
                                inputMode="numeric"
                                value={editQty}
                                onChange={(e) => setEditQty(e.target.value)}
                                placeholder="Qty"
                                className="sm:col-span-2 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                              />
                              <input
                                type="text"
                                value={editPrice}
                                onChange={(e) => setEditPrice(e.target.value)}
                                placeholder="Total (Rp)"
                                className="sm:col-span-4 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                              />
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => saveEditItem(item.id)}
                                className="min-h-[36px] px-3.5 rounded-lg bg-teal-600 text-white text-xs font-semibold"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                className="min-h-[36px] px-3.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-3">
                              {mode === 'checklist' ? (
                                <button
                                  type="button"
                                  disabled={isExhausted}
                                  onClick={() => pickOneItem(item)}
                                  className={`flex-1 flex items-start gap-3 text-left min-w-0 min-h-[44px] rounded-xl transition-opacity ${
                                    isExhausted
                                      ? 'cursor-not-allowed opacity-65'
                                      : 'hover:opacity-90 active:scale-[0.995]'
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 min-w-[24px] h-6 px-1.5 rounded-md border flex items-center justify-center shrink-0 text-[11px] font-mono font-bold transition-colors ${
                                      isExhausted
                                        ? 'bg-slate-200 border-slate-300 text-slate-600'
                                        : picked > 0
                                          ? 'bg-teal-600 border-teal-600 text-white'
                                          : 'bg-white border-slate-300 text-slate-400'
                                    }`}
                                  >
                                    {isExhausted ? (
                                      <Check className="w-3.5 h-3.5" />
                                    ) : picked > 0 ? (
                                      picked
                                    ) : null}
                                  </span>
                                  <span className="min-w-0">
                                    <span
                                      className={`block text-sm font-semibold ${
                                        isExhausted
                                          ? 'text-slate-500 line-through'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {item.name}
                                    </span>
                                    <span className="block text-xs text-slate-500 mt-0.5">
                                      {maxQty > 1
                                        ? `Rp ${formatExactId(unitPrice)} / pcs · `
                                        : ''}
                                      Terpilih {picked}/{maxQty}
                                      {isExhausted
                                        ? ' · Habis'
                                        : picked > 0
                                          ? ' · Klik +1'
                                          : ' · Klik untuk pilih'}
                                    </span>
                                  </span>
                                </button>
                              ) : (
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                                  <p className="text-xs text-slate-500 mt-0.5">
                                    Qty {maxQty} · Rp {formatExactId(item.lineTotal)}
                                  </p>
                                </div>
                              )}

                              <div className="flex items-center gap-1 shrink-0">
                                <span
                                  className={`text-sm font-mono font-bold tabular-nums mr-1 ${
                                    mode === 'checklist' && picked === 0
                                      ? 'text-slate-400'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  Rp{' '}
                                  {formatExactId(
                                    mode === 'checklist' && picked > 0
                                      ? pickedAmount
                                      : item.lineTotal,
                                  )}
                                </span>
                                {mode === 'checklist' && picked > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => unpickOneItem(item.id)}
                                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    aria-label={`Kurangi 1 ${item.name}`}
                                    title="Kurangi 1"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingItemId(item.id);
                                    setEditName(item.name);
                                    setEditQty(String(maxQty));
                                    setEditPrice(formatExactId(item.lineTotal));
                                  }}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                                  aria-label={`Ubah ${item.name}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteItem(item.id)}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  aria-label={`Hapus ${item.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {mode === 'people' && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {people.map((person) => {
                                  const selected = assignedList.includes(person);
                                  return (
                                    <button
                                      key={person}
                                      type="button"
                                      onClick={() => togglePersonForItem(item.id, person)}
                                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors border ${
                                        selected
                                          ? 'bg-teal-600 text-white border-teal-600'
                                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                      }`}
                                    >
                                      {person}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
                  {showAddItem ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        placeholder="Nama menu"
                        className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(e.target.value)}
                        placeholder="Qty"
                        className="sm:w-16 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums"
                      />
                      <input
                        type="text"
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        placeholder="Total (Rp)"
                        className="sm:w-32 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={addManualItem}
                          className="min-h-[40px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold"
                        >
                          Tambah
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAddItem(false)}
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAddItem(true)}
                      className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah item yang belum terbaca</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Kolom kanan: ringkasan total + pajak + foto */}
            <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
              {/* Total Pembayaran */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="payer-name" className="block text-xs font-medium text-slate-600 mb-1">
                      Pembayar utama
                    </label>
                    <input
                      id="payer-name"
                      type="text"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Contoh: Budi"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="payer-acc" className="block text-xs font-medium text-slate-600 mb-1">
                      Rekening / E-Wallet
                    </label>
                    <input
                      id="payer-acc"
                      type="text"
                      value={payerAccount}
                      onChange={(e) => setPayerAccount(e.target.value)}
                      placeholder="Opsional, mis. BCA 123..."
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {mode === 'checklist' ? (
                  <div className="pt-3 border-t border-slate-100 space-y-2 text-sm">
                    <div className="flex justify-between gap-2 text-slate-600">
                      <span>
                        Subtotal dipilih ({checklistCalc.pickedQtyTotal} dari{' '}
                        {checklistCalc.availableQtyTotal} qty)
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        Rp {formatExactId(checklistCalc.subtotal)}
                      </span>
                    </div>
                    {receipt.serviceCharge > 0 && (
                      <div className="flex justify-between gap-2 text-slate-600">
                        <span>
                          Biaya layanan
                          {chargeLabels.servicePct ? ` (${chargeLabels.servicePct})` : ''}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          Rp {formatExactId(checklistCalc.serviceShare)}
                        </span>
                      </div>
                    )}
                    {receipt.tax > 0 && (
                      <div className="flex justify-between gap-2 text-slate-600">
                        <span>
                          Pajak
                          {chargeLabels.taxPct
                            ? ` (${chargeLabels.taxPct}${chargeLabels.taxOnService ? ' dr subtotal + layanan' : ''})`
                            : ''}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          Rp {formatExactId(checklistCalc.taxShare)}
                        </span>
                      </div>
                    )}
                    {receipt.discount > 0 && (
                      <div className="flex justify-between gap-2 text-teal-700">
                        <span>Diskon proporsional</span>
                        <span className="font-mono tabular-nums shrink-0">
                          -Rp {formatExactId(checklistCalc.discountShare)}
                        </span>
                      </div>
                    )}

                    <div className="pt-3 mt-2 border-t border-slate-200 flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        Harus dibayar ke {payerName.trim() || 'Pembayar'}
                      </span>
                      <span className="text-2xl font-extrabold font-mono tabular-nums text-teal-700 shrink-0">
                        {formatRupiah(Math.round(checklistCalc.finalTotal))}
                      </span>
                    </div>

                    <div className="pt-1 space-y-1 text-xs text-slate-500">
                      {grandBillTotal - checklistCalc.finalTotal >= 1 && (
                        <div className="flex justify-between gap-2">
                          <span>Sisa menu lain belum dipilih / bagian teman</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {formatRupiah(Math.round(grandBillTotal - checklistCalc.finalTotal))}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2">
                        <span>Total seluruh struk</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {formatRupiah(Math.round(grandBillTotal))}
                        </span>
                      </div>
                      {receipt.total > 0 && Math.abs(grandBillTotal - receipt.total) > 100 && (
                        <p className="mt-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                          Selisih terdeteksi dengan total tertulis di struk (
                          {formatRupiah(Math.round(receipt.total))}). Cek kembali item atau pajak di
                          sebelah kiri.
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    {!Array.isArray(peopleBreakdown) &&
                      peopleBreakdown.rows.map((row) => (
                        <div
                          key={row.name}
                          className="flex items-baseline justify-between gap-2 text-sm pb-2 border-b border-slate-100 last:border-b-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">{row.name}</p>
                            <p className="text-xs text-slate-500">
                              {row.items.length} pesanan · Pajak Rp {formatExactId(row.taxShare)}
                            </p>
                          </div>
                          <span className="font-mono font-bold tabular-nums text-teal-700 shrink-0">
                            {formatRupiah(Math.round(row.total))}
                          </span>
                        </div>
                      ))}
                    {!Array.isArray(peopleBreakdown) && peopleBreakdown.unassignedTotal > 0 && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        Masih ada menu senilai {formatRupiah(Math.round(peopleBreakdown.unassignedTotal))} yang belum dipilih pemesannya.
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center justify-center gap-2"
                  >
                    {copied ? <Check className="w-4 h-4 text-teal-600" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'Tersalin' : 'Salin'}</span>
                  </button>
                  <a
                    href={buildWhatsAppUrl(buildShareText())}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>

              {/* Pengaturan Pajak, Biaya Layanan, Diskon */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Pajak &amp; Penyesuaian Struk</h3>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="rcpt-tax" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Pajak (Rp)
                    </label>
                    <input
                      id="rcpt-tax"
                      type="text"
                      inputMode="numeric"
                      value={Math.round(receipt.tax)}
                      onChange={(e) => updateExtra('tax', e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="rcpt-srv" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Layanan (Rp)
                    </label>
                    <input
                      id="rcpt-srv"
                      type="text"
                      inputMode="numeric"
                      value={Math.round(receipt.serviceCharge)}
                      onChange={(e) => updateExtra('serviceCharge', e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="rcpt-disc" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Diskon (Rp)
                    </label>
                    <input
                      id="rcpt-disc"
                      type="text"
                      inputMode="numeric"
                      value={Math.round(receipt.discount)}
                      onChange={(e) => updateExtra('discount', e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Pratinjau Foto Struk */}
              {receipt.imagePreviewUrl && (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPhoto((prev) => !prev)}
                    className="w-full px-5 py-3.5 text-left text-xs font-semibold text-slate-700 flex items-center justify-between hover:bg-slate-50"
                  >
                    <span>Foto Struk Asli</span>
                    <span className="text-teal-700">{showPhoto ? 'Sembunyikan' : 'Tampilkan'}</span>
                  </button>
                  {showPhoto && (
                    <img
                      src={receipt.imagePreviewUrl}
                      alt="Foto struk yang dipindai"
                      className="w-full max-h-96 object-contain bg-slate-950"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
