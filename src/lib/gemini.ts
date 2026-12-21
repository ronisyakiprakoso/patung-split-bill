import { GoogleGenAI } from '@google/genai';

export interface ParsedReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ParsedReceiptResult {
  merchantName: string;
  receiptDate: string | null;
  items: ParsedReceiptItem[];
  subtotal: number;
  tax: number;
  serviceCharge: number;
  discount: number;
  total: number;
}

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    merchantName: {
      type: 'string',
      description: 'Nama restoran, kafe, atau toko pada struk.',
    },
    receiptDate: {
      type: 'string',
      description: 'Tanggal transaksi dalam format YYYY-MM-DD jika terbaca, atau string kosong.',
    },
    items: {
      type: 'array',
      description: 'Daftar semua barang/pesanan yang dibeli pada struk.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nama menu atau barang.' },
          quantity: { type: 'number', description: 'Jumlah qty (minimal 1).' },
          unitPrice: {
            type: 'number',
            description: 'Harga satuan dalam Rupiah (gunakan titik untuk desimal, mis. 21363.64).',
          },
          lineTotal: {
            type: 'number',
            description: 'Total harga baris tersebut dalam Rupiah (quantity * unitPrice).',
          },
        },
        required: ['name', 'quantity', 'unitPrice', 'lineTotal'],
      },
    },
    subtotal: {
      type: 'number',
      description: 'Subtotal sebelum pajak/servis/diskon dalam Rupiah.',
    },
    tax: {
      type: 'number',
      description: 'Nilai pajak (PB1/PPN/Tax) dalam Rupiah. 0 jika tidak ada.',
    },
    serviceCharge: {
      type: 'number',
      description: 'Biaya layanan (Service Charge) dalam Rupiah. 0 jika tidak ada.',
    },
    discount: {
      type: 'number',
      description: 'Total diskon/potongan dalam Rupiah (angka positif). 0 jika tidak ada.',
    },
    total: {
      type: 'number',
      description: 'Total akhir yang harus dibayar pada struk dalam Rupiah.',
    },
  },
  required: ['merchantName', 'items', 'subtotal', 'tax', 'serviceCharge', 'discount', 'total'],
};

export async function scanReceiptImage(
  base64Data: string,
  mimeType: string,
): Promise<ParsedReceiptResult> {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum tersedia di environment server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'Anda adalah asisten OCR struk belanja & restoran Indonesia yang sangat teliti. Format angka pada struk Indonesia memakai titik (.) sebagai pemisah ribuan dan koma (,) sebagai pemisah desimal (contoh: 21.363,64 berarti 21363.64; 199.000,00 berarti 199000). Abaikan baris metode pembayaran (Kartu Debit, Tunai, QRIS, Kembali). Baca jumlah qty setiap baris dengan akurat (mis. "4 Es Teh", "3x", "4 PCS" -> quantity = 4, dan lineTotal = total harga baris tersebut). Pastikan semua item menu, qty, harga satuan, total baris, subtotal, pajak (PB1/PPN/Pajak), biaya layanan, diskon, dan total akhir terekstrak akurat.',
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: base64Data,
      },
      {
        type: 'text',
        text: 'Ekstrak seluruh pesanan, harga, pajak, biaya layanan, diskon, dan total akhir dari foto struk ini sesuai skema JSON.',
      },
    ],
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: RECEIPT_SCHEMA,
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Model tidak mengembalikan hasil pembacaan struk.');
  }

  const parsed = JSON.parse(rawText) as Partial<ParsedReceiptResult>;
  const safeItems: ParsedReceiptItem[] = Array.isArray(parsed.items)
    ? parsed.items
        .map((item) => {
          const qty = Math.max(0.01, Number(item?.quantity) || 1);
          const lineTotal = Math.max(0, Number(item?.lineTotal) || 0);
          const unitPrice = Math.max(0, Number(item?.unitPrice) || lineTotal / qty);
          return {
            name: String(item?.name ?? '').trim() || 'Item',
            quantity: qty,
            unitPrice,
            lineTotal: lineTotal > 0 ? lineTotal : unitPrice * qty,
          };
        })
        .filter((i) => i.lineTotal > 0)
    : [];

  const computedSubtotal = safeItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const subtotal = Number(parsed.subtotal) > 0 ? Number(parsed.subtotal) : computedSubtotal;
  const tax = Math.max(0, Number(parsed.tax) || 0);
  const serviceCharge = Math.max(0, Number(parsed.serviceCharge) || 0);
  const discount = Math.max(0, Number(parsed.discount) || 0);
  const computedTotal = Math.max(0, subtotal + tax + serviceCharge - discount);
  const total = Number(parsed.total) > 0 ? Number(parsed.total) : computedTotal;

  const dateVal =
    typeof parsed.receiptDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.receiptDate.trim())
      ? parsed.receiptDate.trim()
      : null;

  return {
    merchantName: String(parsed.merchantName ?? '').trim() || 'Struk Belanja',
    receiptDate: dateVal,
    items: safeItems,
    subtotal,
    tax,
    serviceCharge,
    discount,
    total,
  };
}
