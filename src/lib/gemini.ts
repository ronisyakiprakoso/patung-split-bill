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

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (cachedClient && cachedClient.apiKey === apiKey) {
    return cachedClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  cachedClient = { apiKey, client };
  return client;
}

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    merchantName: { type: 'string' },
    receiptDate: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          quantity: { type: 'number' },
          lineTotal: { type: 'number' },
        },
        required: ['name', 'quantity', 'lineTotal'],
      },
    },
    subtotal: { type: 'number' },
    tax: { type: 'number' },
    serviceCharge: { type: 'number' },
    discount: { type: 'number' },
    total: { type: 'number' },
  },
  required: ['merchantName', 'items', 'subtotal', 'tax', 'serviceCharge', 'discount', 'total'],
};

interface RawReceiptResponse {
  merchantName?: string;
  receiptDate?: string;
  items?: Array<{ name?: string; quantity?: number; lineTotal?: number }>;
  subtotal?: number;
  tax?: number;
  serviceCharge?: number;
  discount?: number;
  total?: number;
}

export async function scanReceiptImage(
  base64Data: string,
  mimeType: string,
): Promise<ParsedReceiptResult> {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum tersedia di environment server.');
  }

  const ai = getGeminiClient(apiKey);

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    store: false,
    system_instruction:
      'OCR struk Indonesia. Format angka ID: titik=ribuan, koma=desimal (21.363,64 -> 21363.64). Abaikan baris pembayaran (Debit/Tunai/QRIS/Kembali). Baca quantity tiap baris dengan akurat (mis. "4 Es Teh", "3x", "4 PCS" -> 4) dan lineTotal=total harga baris. Isi 0 jika pajak/layanan/diskon tidak ada. receiptDate YYYY-MM-DD atau "".',
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: base64Data,
      },
      {
        type: 'text',
        text: 'Ekstrak item (name, quantity, lineTotal), subtotal, tax, serviceCharge, discount, total.',
      },
    ],
    generation_config: {
      thinking_level: 'minimal',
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

  const parsed = JSON.parse(rawText) as RawReceiptResponse;
  const safeItems: ParsedReceiptItem[] = Array.isArray(parsed.items)
    ? parsed.items
        .map((item) => {
          const qty = Math.max(0.01, Number(item?.quantity) || 1);
          const lineTotal = Math.max(0, Number(item?.lineTotal) || 0);
          return {
            name: String(item?.name ?? '').trim() || 'Item',
            quantity: qty,
            unitPrice: lineTotal / qty,
            lineTotal,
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
