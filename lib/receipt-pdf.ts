import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { BRAND_COLORS, PRODUCT_NAME } from "@/lib/brand";

export type FolioReceiptItem = {
  id: string;
  description: string;
  type?: string;
  createdAt?: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

export type FolioReceiptPayment = {
  id: string;
  amount: number;
  status?: string;
  reversalOfId?: string | null;
  reversalReason?: string | null;
  method: string;
  reference: string | null;
  createdAt: string;
};

export type FolioStatementPdfInput = {
  hotelName?: string;
  folioId: string;
  guestName: string;
  isClosed: boolean;
  reservationCode?: string | null;
  roomNumbers?: string | null;
  items: FolioReceiptItem[];
  payments: FolioReceiptPayment[];
  required: number;
  paid: number;
  balance: number;
  generatedAt?: string;
};

export type PosReceiptLineItem = {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

export type PosReceiptPdfInput = {
  hotelName?: string;
  receiptRef: string;
  mode: "PAY_NOW" | "CHARGE_TO_ROOM";
  guestName: string;
  roomNumber?: string | null;
  tableNumber?: string | null;
  method?: string | null;
  reference?: string | null;
  currencyLabel?: string | null;
  items: PosReceiptLineItem[];
  total: number;
  createdAt: string;
  isHistoricalActivity?: boolean;
};

function safePdfText(value: string): string {
  return value
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("·", "|")
    .replaceAll("’", "'")
    .replaceAll("‘", "'")
    .replaceAll("“", '"')
    .replaceAll("”", '"')
    .replace(/[^\x20-\x7E]/g, "?");
}

function formatAmount(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safePdfText(value);
  return safePdfText(
    parsed.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  );
}

function hexToRgb(hex: string) {
  const clean = hex.replace(/^#/, "");
  return rgb(
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  );
}

function truncateToWidth(
  text: string,
  maxWidth: number,
  font: PDFFont,
  size: number
): string {
  const clean = safePdfText(text);
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let result = clean;
  while (result.length > 3 && font.widthOfTextAtSize(`${result}...`, size) > maxWidth) {
    result = result.slice(0, -1);
  }
  return result.length > 3 ? `${result}...` : result;
}

function slugifyPart(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return cleaned || "guest";
}

function downloadPdfBytes(bytes: Uint8Array, filename: string) {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export async function buildFolioStatementPdf(
  input: FolioStatementPdfInput
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = hexToRgb(BRAND_COLORS.navy);
  const accent = hexToRgb(BRAND_COLORS.accent);
  const teal = hexToRgb(BRAND_COLORS.primary);
  const textDark = rgb(0.1, 0.11, 0.1);
  const textMuted = rgb(0.42, 0.44, 0.41);
  const surfaceLight = rgb(0.96, 0.96, 0.94);
  const borderGray = rgb(0.88, 0.87, 0.84);
  const successGreen = rgb(0.08, 0.5, 0.24);
  const dangerRed = rgb(0.72, 0.11, 0.11);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;

  const hotelLabel = safePdfText((input.hotelName || PRODUCT_NAME).trim() || PRODUCT_NAME);
  const generatedLabel = formatDateTime(input.generatedAt || new Date().toISOString());

  let page: PDFPage = doc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight;

  const drawContinuationBanner = (target: PDFPage) => {
    target.drawRectangle({
      x: 0,
      y: pageHeight - 44,
      width: pageWidth,
      height: 44,
      color: navy,
    });
    target.drawText(`${hotelLabel.toUpperCase()} - GUEST FOLIO STATEMENT (CONT.)`, {
      x: margin,
      y: pageHeight - 27,
      size: 10,
      font: bold,
      color: rgb(1, 1, 1),
    });
    target.drawText(`Folio Ref: ${safePdfText(input.folioId)}`, {
      x: pageWidth - margin - regular.widthOfTextAtSize(`Folio Ref: ${safePdfText(input.folioId)}`, 8.5),
      y: pageHeight - 27,
      size: 8.5,
      font: regular,
      color: accent,
    });
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < 56) {
      page = doc.addPage([pageWidth, pageHeight]);
      drawContinuationBanner(page);
      cursorY = pageHeight - 82;
    }
  };

  // Masthead
  page.drawRectangle({
    x: 0,
    y: pageHeight - 88,
    width: pageWidth,
    height: 88,
    color: navy,
  });
  page.drawRectangle({
    x: 0,
    y: pageHeight - 92,
    width: pageWidth,
    height: 4,
    color: accent,
  });
  page.drawText(hotelLabel.toUpperCase(), {
    x: margin,
    y: pageHeight - 38,
    size: 16,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("GUEST FOLIO STATEMENT", {
    x: margin,
    y: pageHeight - 58,
    size: 10,
    font: bold,
    color: accent,
  });
  const statusText = input.isClosed ? "CLOSED FOLIO" : "OPEN FOLIO";
  const statusWidth = bold.widthOfTextAtSize(statusText, 9);
  page.drawText(statusText, {
    x: pageWidth - margin - statusWidth,
    y: pageHeight - 40,
    size: 9,
    font: bold,
    color: rgb(1, 1, 1),
  });
  const genText = `Generated: ${generatedLabel}`;
  page.drawText(genText, {
    x: pageWidth - margin - regular.widthOfTextAtSize(genText, 8),
    y: pageHeight - 58,
    size: 8,
    font: regular,
    color: rgb(0.84, 0.85, 0.9),
  });

  cursorY = pageHeight - 114;

  // Guest & Stay Metadata Box
  page.drawRectangle({
    x: margin,
    y: cursorY - 64,
    width: contentWidth,
    height: 64,
    color: surfaceLight,
    borderColor: borderGray,
    borderWidth: 0.75,
  });
  page.drawText("GUEST", { x: margin + 12, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(truncateToWidth(input.guestName, 250, bold, 12), {
    x: margin + 12,
    y: cursorY - 34,
    size: 12,
    font: bold,
    color: navy,
  });
  page.drawText(`Folio Ref: ${safePdfText(input.folioId)}`, {
    x: margin + 12,
    y: cursorY - 50,
    size: 8.5,
    font: regular,
    color: textMuted,
  });

  const rightColX = margin + 300;
  page.drawText("STAY DETAILS", { x: rightColX, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(
    truncateToWidth(
      input.reservationCode ? `Reservation: ${input.reservationCode}` : "Direct / Linked Folio",
      200,
      bold,
      9.5
    ),
    { x: rightColX, y: cursorY - 34, size: 9.5, font: bold, color: textDark }
  );
  page.drawText(
    truncateToWidth(
      input.roomNumbers ? `Room(s): ${input.roomNumbers}` : "Room assignment on stay record",
      200,
      regular,
      8.5
    ),
    { x: rightColX, y: cursorY - 50, size: 8.5, font: regular, color: textMuted }
  );

  cursorY -= 80;

  page.drawText(
    "Historical folio and payment currency is not reliably recorded; amounts may combine currencies. No conversion is performed.",
    { x: margin, y: cursorY, size: 7.5, font: regular, color: textMuted }
  );
  cursorY -= 16;

  // 3-card Financial Summary
  const cardGap = 10;
  const cardWidth = (contentWidth - cardGap * 2) / 3;
  const cardHeight = 46;
  const summaryCards = [
    { label: "TOTAL CHARGES", value: formatAmount(input.required), color: navy },
    { label: "TOTAL PAID", value: formatAmount(input.paid), color: successGreen },
    {
      label: input.balance < 0 ? "GUEST CREDIT" : "BALANCE DUE",
      value: formatAmount(Math.abs(input.balance)),
      color: input.balance > 0 ? dangerRed : successGreen,
    },
  ];

  summaryCards.forEach((card, index) => {
    const x = margin + index * (cardWidth + cardGap);
    page.drawRectangle({
      x,
      y: cursorY - cardHeight,
      width: cardWidth,
      height: cardHeight,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.75,
    });
    page.drawText(card.label, {
      x: x + 10,
      y: cursorY - 15,
      size: 7.5,
      font: bold,
      color: textMuted,
    });
    page.drawText(card.value, {
      x: x + 10,
      y: cursorY - 34,
      size: 13,
      font: bold,
      color: card.color,
    });
  });

  cursorY -= cardHeight + 22;

  // Charges Table
  ensureSpace(60);
  page.drawText("ITEMIZED CHARGES", { x: margin, y: cursorY, size: 10, font: bold, color: navy });
  cursorY -= 14;

  const drawChargesHeader = () => {
    page.drawRectangle({ x: margin, y: cursorY - 18, width: contentWidth, height: 18, color: teal });
    page.drawText("DESCRIPTION", { x: margin + 8, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText("TYPE", { x: margin + 270, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText("QTY", { x: margin + 370, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    const amtHeader = "AMOUNT";
    page.drawText(amtHeader, {
      x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amtHeader, 7.5),
      y: cursorY - 12,
      size: 7.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    cursorY -= 20;
  };

  drawChargesHeader();

  if (input.items.length === 0) {
    page.drawText("No charges recorded on this folio.", {
      x: margin + 8,
      y: cursorY - 12,
      size: 8.5,
      font: regular,
      color: textMuted,
    });
    cursorY -= 24;
  } else {
    input.items.forEach((item, index) => {
      ensureSpace(24);
      if (cursorY === pageHeight - 82) {
        drawChargesHeader();
      }
      if (index % 2 === 1) {
        page.drawRectangle({ x: margin, y: cursorY - 16, width: contentWidth, height: 18, color: surfaceLight });
      }
      page.drawText(truncateToWidth(item.description, 250, regular, 8.5), {
        x: margin + 8,
        y: cursorY - 11,
        size: 8.5,
        font: regular,
        color: textDark,
      });
      page.drawText(truncateToWidth(item.type ?? "CHARGE", 85, regular, 8), {
        x: margin + 270,
        y: cursorY - 11,
        size: 8,
        font: regular,
        color: textMuted,
      });
      page.drawText(String(item.quantity), {
        x: margin + 374,
        y: cursorY - 11,
        size: 8.5,
        font: regular,
        color: textDark,
      });
      const amountStr = formatAmount(item.total);
      page.drawText(amountStr, {
        x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amountStr, 8.5),
        y: cursorY - 11,
        size: 8.5,
        font: bold,
        color: navy,
      });
      cursorY -= 19;
    });
  }

  cursorY -= 14;

  // Payments & Adjustments Table
  ensureSpace(60);
  page.drawText("PAYMENTS & ADJUSTMENTS", { x: margin, y: cursorY, size: 10, font: bold, color: navy });
  cursorY -= 14;

  const drawPaymentsHeader = () => {
    page.drawRectangle({ x: margin, y: cursorY - 18, width: contentWidth, height: 18, color: navy });
    page.drawText("DATE", { x: margin + 8, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText("METHOD & REFERENCE", { x: margin + 130, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText("STATUS", { x: margin + 350, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    const amtHeader = "AMOUNT";
    page.drawText(amtHeader, {
      x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amtHeader, 7.5),
      y: cursorY - 12,
      size: 7.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    cursorY -= 20;
  };

  drawPaymentsHeader();

  if (input.payments.length === 0) {
    page.drawText("No payments recorded on this folio.", {
      x: margin + 8,
      y: cursorY - 12,
      size: 8.5,
      font: regular,
      color: textMuted,
    });
    cursorY -= 24;
  } else {
    input.payments.forEach((payment, index) => {
      ensureSpace(26);
      if (cursorY === pageHeight - 82) {
        drawPaymentsHeader();
      }
      if (index % 2 === 1) {
        page.drawRectangle({ x: margin, y: cursorY - 16, width: contentWidth, height: 18, color: surfaceLight });
      }
      const methodLine = [payment.method, payment.reference ? `Ref: ${payment.reference}` : null]
        .filter(Boolean)
        .join(" | ");
      const statusLabel =
        payment.reversalOfId != null
          ? "REVERSAL"
          : payment.status && payment.status !== "COMPLETED"
            ? payment.status
            : "COMPLETED";
      const amountStr = formatAmount(payment.amount);

      page.drawText(truncateToWidth(formatDateTime(payment.createdAt), 115, regular, 8), {
        x: margin + 8,
        y: cursorY - 11,
        size: 8,
        font: regular,
        color: textMuted,
      });
      page.drawText(truncateToWidth(methodLine, 210, regular, 8.5), {
        x: margin + 130,
        y: cursorY - 11,
        size: 8.5,
        font: regular,
        color: textDark,
      });
      page.drawText(truncateToWidth(statusLabel, 80, bold, 7.5), {
        x: margin + 350,
        y: cursorY - 11,
        size: 7.5,
        font: bold,
        color: payment.amount < 0 || payment.reversalOfId ? dangerRed : successGreen,
      });
      page.drawText(amountStr, {
        x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amountStr, 8.5),
        y: cursorY - 11,
        size: 8.5,
        font: bold,
        color: payment.amount < 0 ? dangerRed : successGreen,
      });
      cursorY -= 19;
    });
  }

  // Footer
  ensureSpace(36);
  page.drawLine({
    start: { x: margin, y: 42 },
    end: { x: pageWidth - margin, y: 42 },
    thickness: 0.5,
    color: borderGray,
  });
  page.drawText(`Issued by ${hotelLabel} via ${PRODUCT_NAME}`, {
    x: margin,
    y: 26,
    size: 8,
    font: regular,
    color: textMuted,
  });

  doc.setTitle(`${hotelLabel} Guest Folio Statement`);
  doc.setAuthor(hotelLabel);
  doc.setSubject(`Folio ${input.folioId}`);

  return doc.save();
}

export async function downloadFolioStatementPdf(input: FolioStatementPdfInput) {
  const bytes = await buildFolioStatementPdf(input);
  const shortId = slugifyPart(input.folioId).slice(0, 12);
  const guestPart = slugifyPart(input.guestName);
  downloadPdfBytes(bytes, `folio-statement-${guestPart}-${shortId}.pdf`);
}

export async function buildPosReceiptPdf(input: PosReceiptPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = hexToRgb(BRAND_COLORS.navy);
  const accent = hexToRgb(BRAND_COLORS.accent);
  const textDark = rgb(0.1, 0.11, 0.1);
  const textMuted = rgb(0.42, 0.44, 0.41);
  const surfaceLight = rgb(0.96, 0.96, 0.94);
  const borderGray = rgb(0.88, 0.87, 0.84);
  const successGreen = rgb(0.08, 0.5, 0.24);

  const pageWidth = 420;
  const pageHeight = Math.max(460, 290 + input.items.length * 22);
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;
  const page = doc.addPage([pageWidth, pageHeight]);

  const hotelLabel = safePdfText((input.hotelName || PRODUCT_NAME).trim() || PRODUCT_NAME);
  const formatReceiptAmount = (val: number) =>
    input.currencyLabel && !input.isHistoricalActivity
      ? `${safePdfText(input.currencyLabel)} ${formatAmount(val)}`
      : formatAmount(val);

  // Header
  page.drawRectangle({ x: 0, y: pageHeight - 54, width: pageWidth, height: 54, color: navy });
  page.drawRectangle({ x: 0, y: pageHeight - 57, width: pageWidth, height: 3, color: accent });
  page.drawText(hotelLabel.toUpperCase(), {
    x: margin,
    y: pageHeight - 26,
    size: 13,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("RESTAURANT RECEIPT", {
    x: margin,
    y: pageHeight - 42,
    size: 8.5,
    font: bold,
    color: accent,
  });
  const statusTag = input.mode === "CHARGE_TO_ROOM" ? "CHARGED TO ROOM" : "PAID";
  const statusW = bold.widthOfTextAtSize(statusTag, 8.5);
  page.drawText(statusTag, {
    x: pageWidth - margin - statusW,
    y: pageHeight - 34,
    size: 8.5,
    font: bold,
    color: rgb(1, 1, 1),
  });

  let y = pageHeight - 78;

  // Meta rows
  const metaRows: Array<[string, string]> = [
    ["Receipt Ref", safePdfText(input.receiptRef.slice(0, 18))],
    ["Date", formatDateTime(input.createdAt)],
    ["Guest / Customer", safePdfText(input.guestName)],
    ...(input.roomNumber ? [["Room", safePdfText(input.roomNumber)] as [string, string]] : []),
    ...(input.tableNumber ? [["Table / Note", safePdfText(input.tableNumber)] as [string, string]] : []),
    ...(input.method ? [["Payment Method", safePdfText(input.method)] as [string, string]] : []),
    ...(input.reference ? [["Payment Ref", safePdfText(input.reference)] as [string, string]] : []),
  ];

  metaRows.forEach(([label, val]) => {
    page.drawText(label, { x: margin, y, size: 8.5, font: regular, color: textMuted });
    const textVal = truncateToWidth(val, 220, bold, 8.5);
    page.drawText(textVal, {
      x: pageWidth - margin - bold.widthOfTextAtSize(textVal, 8.5),
      y,
      size: 8.5,
      font: bold,
      color: textDark,
    });
    y -= 15;
  });

  y -= 6;
  page.drawRectangle({ x: margin, y: y - 16, width: contentWidth, height: 18, color: surfaceLight });
  page.drawText("ITEM", { x: margin + 6, y: y - 11, size: 7.5, font: bold, color: textMuted });
  page.drawText("QTY", { x: margin + 225, y: y - 11, size: 7.5, font: bold, color: textMuted });
  const totalCol = "TOTAL";
  page.drawText(totalCol, {
    x: pageWidth - margin - 6 - bold.widthOfTextAtSize(totalCol, 7.5),
    y: y - 11,
    size: 7.5,
    font: bold,
    color: textMuted,
  });

  y -= 24;
  input.items.forEach((line) => {
    page.drawText(truncateToWidth(line.name, 210, regular, 9), {
      x: margin + 6,
      y,
      size: 9,
      font: regular,
      color: textDark,
    });
    page.drawText(String(line.quantity), {
      x: margin + 228,
      y,
      size: 9,
      font: regular,
      color: textDark,
    });
    const amt = formatReceiptAmount(line.total);
    page.drawText(amt, {
      x: pageWidth - margin - 6 - bold.widthOfTextAtSize(amt, 9),
      y,
      size: 9,
      font: bold,
      color: navy,
    });
    y -= 19;
  });

  y -= 6;
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 0.8,
    color: borderGray,
  });
  y -= 18;

  page.drawText("TOTAL", { x: margin, y, size: 11, font: bold, color: navy });
  const grandTotal = formatReceiptAmount(input.total);
  page.drawText(grandTotal, {
    x: pageWidth - margin - bold.widthOfTextAtSize(grandTotal, 12),
    y,
    size: 12,
    font: bold,
    color: input.mode === "PAY_NOW" ? successGreen : navy,
  });

  y -= 22;
  if (input.isHistoricalActivity) {
    page.drawText(
      "Recorded in hotel POS. Historical sales may reflect currency in effect at time of order.",
      { x: margin, y, size: 7, font: regular, color: textMuted }
    );
    y -= 12;
  }
  page.drawText(`Thank you for dining with ${hotelLabel}.`, {
    x: margin,
    y,
    size: 8,
    font: regular,
    color: textMuted,
  });

  doc.setTitle(`${hotelLabel} Restaurant Receipt`);
  doc.setAuthor(hotelLabel);

  return doc.save();
}

export async function downloadPosReceiptPdf(input: PosReceiptPdfInput) {
  const bytes = await buildPosReceiptPdf(input);
  const shortRef = slugifyPart(input.receiptRef).slice(0, 12);
  downloadPdfBytes(bytes, `restaurant-receipt-${shortRef}.pdf`);
}

export type BookingConfirmationPricingLine = {
  label: string;
  amount: number;
};

export type BookingConfirmationPdfInput = {
  hotelName?: string;
  reservationCode: string;
  guestName: string;
  guestPhone?: string | null;
  guestEmail?: string | null;
  status?: string | null;
  checkInDate: string;
  checkOutDate: string;
  roomNumbers?: string | null;
  adults?: number | null;
  children?: number | null;
  currency?: string | null;
  pricingLines?: BookingConfirmationPricingLine[];
  requiredAmount?: number | null;
  paidAmount?: number | null;
  balance?: number | null;
  notes?: string | null;
  generatedAt?: string;
};

export type RegistrationCardPdfInput = {
  hotelName?: string;
  reservationCode: string;
  guestName: string;
  guestPhone?: string | null;
  guestEmail?: string | null;
  idNumber?: string | null;
  nationality?: string | null;
  vehicleRegistration?: string | null;
  checkInDate: string;
  checkOutDate: string;
  roomNumbers?: string | null;
  adults?: number | null;
  children?: number | null;
  currency?: string | null;
  requiredAmount?: number | null;
  paidAmount?: number | null;
  balance?: number | null;
  notes?: string | null;
  generatedAt?: string;
};

function formatStayDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safePdfText(value);
  return safePdfText(
    parsed.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    })
  );
}

function computeNightsCount(checkInDate: string, checkOutDate: string): number {
  const start = new Date(checkInDate);
  const end = new Date(checkOutDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const startDay = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  return Math.max(1, Math.round((endDay - startDay) / 86_400_000));
}

function formatMoneyWithCurrency(value: number, currency?: string | null): string {
  const prefix = currency && currency.trim() ? `${safePdfText(currency.trim())} ` : "";
  return `${prefix}${formatAmount(value)}`;
}

function wrapTextToLines(
  text: string,
  maxWidth: number,
  font: PDFFont,
  size: number,
  maxLines = 8
): string[] {
  const clean = safePdfText(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) break;
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
      } else {
        current = truncateToWidth(word, maxWidth, font, size);
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export async function buildBookingConfirmationPdf(
  input: BookingConfirmationPdfInput
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = hexToRgb(BRAND_COLORS.navy);
  const accent = hexToRgb(BRAND_COLORS.accent);
  const teal = hexToRgb(BRAND_COLORS.primary);
  const textDark = rgb(0.1, 0.11, 0.1);
  const textMuted = rgb(0.42, 0.44, 0.41);
  const surfaceLight = rgb(0.96, 0.96, 0.94);
  const borderGray = rgb(0.88, 0.87, 0.84);
  const successGreen = rgb(0.08, 0.5, 0.24);
  const dangerRed = rgb(0.72, 0.11, 0.11);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const hotelLabel = safePdfText(input.hotelName?.trim() || PRODUCT_NAME);
  const generatedLabel = formatDateTime(input.generatedAt ?? new Date().toISOString());
  const codeLabel = safePdfText(input.reservationCode || "RESERVATION");
  const nights = computeNightsCount(input.checkInDate, input.checkOutDate);

  let page = doc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 40;

  const drawContinuationBanner = (targetPage: PDFPage) => {
    targetPage.drawRectangle({
      x: 0,
      y: pageHeight - 48,
      width: pageWidth,
      height: 48,
      color: navy,
    });
    targetPage.drawText(truncateToWidth(hotelLabel.toUpperCase(), 260, bold, 12), {
      x: margin,
      y: pageHeight - 28,
      size: 12,
      font: bold,
      color: rgb(1, 1, 1),
    });
    const contText = `Booking Ref: ${codeLabel} (Continued)`;
    targetPage.drawText(truncateToWidth(contText, 240, regular, 8.5), {
      x: pageWidth - margin - regular.widthOfTextAtSize(truncateToWidth(contText, 240, regular, 8.5), 8.5),
      y: pageHeight - 27,
      size: 8.5,
      font: regular,
      color: accent,
    });
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < 60) {
      page = doc.addPage([pageWidth, pageHeight]);
      drawContinuationBanner(page);
      cursorY = pageHeight - 78;
    }
  };

  // Masthead
  page.drawRectangle({
    x: 0,
    y: pageHeight - 88,
    width: pageWidth,
    height: 88,
    color: navy,
  });
  page.drawRectangle({
    x: 0,
    y: pageHeight - 92,
    width: pageWidth,
    height: 4,
    color: accent,
  });
  page.drawText(truncateToWidth(hotelLabel.toUpperCase(), 310, bold, 16), {
    x: margin,
    y: pageHeight - 38,
    size: 16,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("BOOKING CONFIRMATION", {
    x: margin,
    y: pageHeight - 58,
    size: 10,
    font: bold,
    color: accent,
  });

  const statusText = safePdfText((input.status || "CONFIRMED").replaceAll("_", " ")).toUpperCase();
  const statusWidth = bold.widthOfTextAtSize(statusText, 9);
  page.drawText(statusText, {
    x: pageWidth - margin - statusWidth,
    y: pageHeight - 40,
    size: 9,
    font: bold,
    color: rgb(1, 1, 1),
  });
  const genText = `Issued: ${generatedLabel}`;
  const genWidth = regular.widthOfTextAtSize(genText, 8);
  page.drawText(genText, {
    x: pageWidth - margin - genWidth,
    y: pageHeight - 58,
    size: 8,
    font: regular,
    color: rgb(0.84, 0.85, 0.9),
  });

  cursorY = pageHeight - 114;

  // Guest & Stay Overview Card
  const overviewHeight = 96;
  page.drawRectangle({
    x: margin,
    y: cursorY - overviewHeight,
    width: contentWidth,
    height: overviewHeight,
    color: surfaceLight,
    borderColor: borderGray,
    borderWidth: 0.75,
  });

  page.drawText("GUEST DETAILS", { x: margin + 12, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(truncateToWidth(input.guestName, 240, bold, 12), {
    x: margin + 12,
    y: cursorY - 35,
    size: 12,
    font: bold,
    color: navy,
  });
  page.drawText(
    truncateToWidth(`Phone: ${input.guestPhone?.trim() || "Not provided"}`, 240, regular, 8.5),
    { x: margin + 12, y: cursorY - 53, size: 8.5, font: regular, color: textDark }
  );
  page.drawText(
    truncateToWidth(`Email: ${input.guestEmail?.trim() || "Not provided"}`, 240, regular, 8.5),
    { x: margin + 12, y: cursorY - 68, size: 8.5, font: regular, color: textMuted }
  );
  const partyParts = [
    typeof input.adults === "number" ? `${input.adults} Adult(s)` : null,
    typeof input.children === "number" && input.children > 0 ? `${input.children} Child(ren)` : null,
  ].filter(Boolean);
  page.drawText(
    truncateToWidth(partyParts.length > 0 ? `Party: ${partyParts.join(", ")}` : `Ref: ${codeLabel}`, 240, regular, 8.5),
    { x: margin + 12, y: cursorY - 83, size: 8.5, font: regular, color: textMuted }
  );

  const rightColX = margin + 278;
  page.drawText("STAY SUMMARY", { x: rightColX, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(truncateToWidth(`Booking Ref: ${codeLabel}`, 225, bold, 10), {
    x: rightColX,
    y: cursorY - 35,
    size: 10,
    font: bold,
    color: textDark,
  });
  page.drawText(
    truncateToWidth(
      `Check-In: ${formatStayDate(input.checkInDate)} (from 14:00)`,
      225,
      regular,
      8.5
    ),
    { x: rightColX, y: cursorY - 53, size: 8.5, font: regular, color: textDark }
  );
  page.drawText(
    truncateToWidth(
      `Check-Out: ${formatStayDate(input.checkOutDate)} (by 10:00 AM)`,
      225,
      regular,
      8.5
    ),
    { x: rightColX, y: cursorY - 68, size: 8.5, font: regular, color: textDark }
  );
  page.drawText(
    truncateToWidth(
      `Room(s): ${input.roomNumbers?.trim() || "To be assigned"} | ${nights} Night${nights === 1 ? "" : "s"}`,
      225,
      bold,
      8.5
    ),
    { x: rightColX, y: cursorY - 83, size: 8.5, font: bold, color: navy }
  );

  cursorY -= overviewHeight + 18;

  const hasFinancialSummary =
    typeof input.requiredAmount === "number" && Number.isFinite(input.requiredAmount);

  if (hasFinancialSummary) {
    const required = input.requiredAmount ?? 0;
    const paid = typeof input.paidAmount === "number" && Number.isFinite(input.paidAmount) ? input.paidAmount : 0;
    const balance =
      typeof input.balance === "number" && Number.isFinite(input.balance)
        ? input.balance
        : required - paid;

    const cardGap = 10;
    const cardWidth = (contentWidth - cardGap * 2) / 3;
    const cardHeight = 46;
    const summaryCards = [
      { label: "ESTIMATED CHARGES", value: formatMoneyWithCurrency(required, input.currency), color: navy },
      { label: "PAID / DEPOSIT", value: formatMoneyWithCurrency(paid, input.currency), color: successGreen },
      {
        label: balance < 0 ? "GUEST CREDIT" : "BALANCE DUE",
        value: formatMoneyWithCurrency(Math.abs(balance), input.currency),
        color: balance > 0 ? dangerRed : successGreen,
      },
    ];

    summaryCards.forEach((card, index) => {
      const x = margin + index * (cardWidth + cardGap);
      page.drawRectangle({
        x,
        y: cursorY - cardHeight,
        width: cardWidth,
        height: cardHeight,
        color: rgb(1, 1, 1),
        borderColor: borderGray,
        borderWidth: 0.75,
      });
      page.drawText(card.label, {
        x: x + 10,
        y: cursorY - 15,
        size: 7.5,
        font: bold,
        color: textMuted,
      });
      page.drawText(truncateToWidth(card.value, cardWidth - 18, bold, 12), {
        x: x + 10,
        y: cursorY - 34,
        size: 12,
        font: bold,
        color: card.color,
      });
    });

    cursorY -= cardHeight + 20;
  }

  // Itemized Rate / Stay Breakdown
  const lines = input.pricingLines ?? [];
  if (lines.length > 0) {
    ensureSpace(56);
    page.drawText("STAY RATE & CHARGE SUMMARY", { x: margin, y: cursorY, size: 10, font: bold, color: navy });
    cursorY -= 14;

    const drawBreakdownHeader = () => {
      page.drawRectangle({ x: margin, y: cursorY - 18, width: contentWidth, height: 18, color: teal });
      page.drawText("DESCRIPTION", { x: margin + 8, y: cursorY - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
      const amtHeader = "AMOUNT";
      page.drawText(amtHeader, {
        x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amtHeader, 7.5),
        y: cursorY - 12,
        size: 7.5,
        font: bold,
        color: rgb(1, 1, 1),
      });
      cursorY -= 20;
    };

    drawBreakdownHeader();

    lines.forEach((line, index) => {
      ensureSpace(24);
      if (cursorY === pageHeight - 78) {
        drawBreakdownHeader();
      }
      if (index % 2 === 1) {
        page.drawRectangle({ x: margin, y: cursorY - 16, width: contentWidth, height: 18, color: surfaceLight });
      }
      page.drawText(truncateToWidth(line.label, contentWidth - 130, regular, 8.5), {
        x: margin + 8,
        y: cursorY - 11,
        size: 8.5,
        font: regular,
        color: textDark,
      });
      const amountStr = formatMoneyWithCurrency(line.amount, input.currency);
      page.drawText(amountStr, {
        x: margin + contentWidth - 8 - bold.widthOfTextAtSize(amountStr, 8.5),
        y: cursorY - 11,
        size: 8.5,
        font: bold,
        color: navy,
      });
      cursorY -= 19;
    });

    cursorY -= 12;
  }

  // Special notes if present
  if (input.notes && input.notes.trim()) {
    const noteLines = wrapTextToLines(input.notes, contentWidth - 20, regular, 8.5, 5);
    if (noteLines.length > 0) {
      const noteBoxHeight = 28 + noteLines.length * 13;
      ensureSpace(noteBoxHeight + 16);
      page.drawRectangle({
        x: margin,
        y: cursorY - noteBoxHeight,
        width: contentWidth,
        height: noteBoxHeight,
        color: surfaceLight,
        borderColor: borderGray,
        borderWidth: 0.75,
      });
      page.drawText("SPECIAL REQUESTS & NOTES", {
        x: margin + 10,
        y: cursorY - 15,
        size: 7.5,
        font: bold,
        color: textMuted,
      });
      noteLines.forEach((line, idx) => {
        page.drawText(line, {
          x: margin + 10,
          y: cursorY - 30 - idx * 13,
          size: 8.5,
          font: regular,
          color: textDark,
        });
      });
      cursorY -= noteBoxHeight + 16;
    }
  }

  // Arrival Policies Notice
  const policyLines = [
    "Check-in opens at 14:00 (2:00 PM) and standard check-out is by 10:00 AM.",
    "Please present a valid government-issued photo ID or passport upon arrival at Reception.",
    "Rates and balances shown reflect the current property stay record and remain subject to final folio settlement.",
  ];
  ensureSpace(policyLines.length * 14 + 54);
  page.drawText("ARRIVAL & PROPERTY INFORMATION", {
    x: margin,
    y: cursorY,
    size: 9.5,
    font: bold,
    color: navy,
  });
  cursorY -= 15;
  policyLines.forEach((line) => {
    page.drawText(`- ${line}`, {
      x: margin + 4,
      y: cursorY,
      size: 8.5,
      font: regular,
      color: textMuted,
    });
    cursorY -= 14;
  });

  // Footer
  page.drawLine({
    start: { x: margin, y: 42 },
    end: { x: pageWidth - margin, y: 42 },
    thickness: 0.5,
    color: borderGray,
  });
  page.drawText(`Confirmed by ${hotelLabel} via ${PRODUCT_NAME}`, {
    x: margin,
    y: 26,
    size: 8,
    font: regular,
    color: textMuted,
  });

  doc.setTitle(`${hotelLabel} Booking Confirmation ${codeLabel}`);
  doc.setAuthor(hotelLabel);
  doc.setSubject(`Reservation ${codeLabel}`);

  return doc.save();
}

export async function downloadBookingConfirmationPdf(input: BookingConfirmationPdfInput) {
  const bytes = await buildBookingConfirmationPdf(input);
  const codePart = slugifyPart(input.reservationCode || "booking");
  const guestPart = slugifyPart(input.guestName);
  downloadPdfBytes(bytes, `booking-confirmation-${guestPart}-${codePart}.pdf`);
}

export async function buildRegistrationCardPdf(
  input: RegistrationCardPdfInput
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = hexToRgb(BRAND_COLORS.navy);
  const accent = hexToRgb(BRAND_COLORS.accent);
  const textDark = rgb(0.1, 0.11, 0.1);
  const textMuted = rgb(0.42, 0.44, 0.41);
  const surfaceLight = rgb(0.96, 0.96, 0.94);
  const borderGray = rgb(0.84, 0.83, 0.8);
  const successGreen = rgb(0.08, 0.5, 0.24);
  const dangerRed = rgb(0.72, 0.11, 0.11);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const hotelLabel = safePdfText(input.hotelName?.trim() || PRODUCT_NAME);
  const codeLabel = safePdfText(input.reservationCode || "WALK-IN");
  const generatedLabel = formatDateTime(input.generatedAt ?? new Date().toISOString());
  const nights = computeNightsCount(input.checkInDate, input.checkOutDate);

  const page = doc.addPage([pageWidth, pageHeight]);

  // Masthead
  page.drawRectangle({
    x: 0,
    y: pageHeight - 84,
    width: pageWidth,
    height: 84,
    color: navy,
  });
  page.drawRectangle({
    x: 0,
    y: pageHeight - 88,
    width: pageWidth,
    height: 4,
    color: accent,
  });
  page.drawText(truncateToWidth(hotelLabel.toUpperCase(), 320, bold, 16), {
    x: margin,
    y: pageHeight - 36,
    size: 16,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("GUEST REGISTRATION CARD", {
    x: margin,
    y: pageHeight - 56,
    size: 10,
    font: bold,
    color: accent,
  });
  const refBadge = `REF: ${codeLabel}`;
  page.drawText(refBadge, {
    x: pageWidth - margin - bold.widthOfTextAtSize(refBadge, 9.5),
    y: pageHeight - 38,
    size: 9.5,
    font: bold,
    color: rgb(1, 1, 1),
  });
  const genText = `Printed: ${generatedLabel}`;
  page.drawText(genText, {
    x: pageWidth - margin - regular.widthOfTextAtSize(genText, 8),
    y: pageHeight - 56,
    size: 8,
    font: regular,
    color: rgb(0.84, 0.85, 0.9),
  });

  let cursorY = pageHeight - 108;

  // Stay & Financial Header Strip
  const stripHeight = 68;
  page.drawRectangle({
    x: margin,
    y: cursorY - stripHeight,
    width: contentWidth,
    height: stripHeight,
    color: surfaceLight,
    borderColor: borderGray,
    borderWidth: 0.75,
  });
  page.drawText("ROOM(S)", { x: margin + 12, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(truncateToWidth(input.roomNumbers?.trim() || "Assigned at Check-In", 130, bold, 11), {
    x: margin + 12,
    y: cursorY - 35,
    size: 11,
    font: bold,
    color: navy,
  });
  page.drawText(`${nights} Night${nights === 1 ? "" : "s"}`, {
    x: margin + 12,
    y: cursorY - 52,
    size: 8.5,
    font: regular,
    color: textMuted,
  });

  const midColX = margin + 165;
  page.drawText("STAY DATES", { x: midColX, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  page.drawText(`Check-In: ${formatStayDate(input.checkInDate)}`, {
    x: midColX,
    y: cursorY - 35,
    size: 9,
    font: bold,
    color: textDark,
  });
  page.drawText(`Check-Out: ${formatStayDate(input.checkOutDate)}`, {
    x: midColX,
    y: cursorY - 52,
    size: 9,
    font: regular,
    color: textDark,
  });

  const finColX = margin + 355;
  page.drawText("FOLIO BALANCE SUMMARY", { x: finColX, y: cursorY - 18, size: 7.5, font: bold, color: textMuted });
  const required = typeof input.requiredAmount === "number" && Number.isFinite(input.requiredAmount) ? input.requiredAmount : 0;
  const paid = typeof input.paidAmount === "number" && Number.isFinite(input.paidAmount) ? input.paidAmount : 0;
  const balance =
    typeof input.balance === "number" && Number.isFinite(input.balance)
      ? input.balance
      : required - paid;
  page.drawText(
    truncateToWidth(`Total: ${formatMoneyWithCurrency(required, input.currency)}`, 150, regular, 8.5),
    { x: finColX, y: cursorY - 35, size: 8.5, font: regular, color: textDark }
  );
  page.drawText(
    truncateToWidth(
      `${balance < 0 ? "Credit" : "Balance"}: ${formatMoneyWithCurrency(Math.abs(balance), input.currency)}`,
      150,
      bold,
      9
    ),
    { x: finColX, y: cursorY - 52, size: 9, font: bold, color: balance > 0 ? dangerRed : successGreen }
  );

  cursorY -= stripHeight + 22;

  // Guest Registration Form Grid (2 columns per row)
  page.drawText("GUEST REGISTRATION DETAILS (PLEASE COMPLETE MISSING FIELDS)", {
    x: margin,
    y: cursorY,
    size: 9.5,
    font: bold,
    color: navy,
  });
  cursorY -= 12;

  const colGap = 12;
  const halfWidth = (contentWidth - colGap) / 2;
  const fieldHeight = 42;

  const drawFormBox = (
    x: number,
    y: number,
    width: number,
    label: string,
    value?: string | null
  ) => {
    page.drawRectangle({
      x,
      y: y - fieldHeight,
      width,
      height: fieldHeight,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.75,
    });
    page.drawText(label.toUpperCase(), {
      x: x + 10,
      y: y - 14,
      size: 7.5,
      font: bold,
      color: textMuted,
    });
    if (value && value.trim()) {
      page.drawText(truncateToWidth(value.trim(), width - 20, bold, 10), {
        x: x + 10,
        y: y - 31,
        size: 10,
        font: bold,
        color: textDark,
      });
    } else {
      page.drawLine({
        start: { x: x + 10, y: y - 33 },
        end: { x: x + width - 10, y: y - 33 },
        thickness: 0.5,
        color: borderGray,
      });
    }
  };

  drawFormBox(margin, cursorY, contentWidth, "Guest Full Name", input.guestName);
  cursorY -= fieldHeight + 10;

  drawFormBox(margin, cursorY, halfWidth, "Phone Number", input.guestPhone);
  drawFormBox(margin + halfWidth + colGap, cursorY, halfWidth, "Email Address", input.guestEmail);
  cursorY -= fieldHeight + 10;

  drawFormBox(margin, cursorY, halfWidth, "National ID / Passport No.", input.idNumber);
  drawFormBox(margin + halfWidth + colGap, cursorY, halfWidth, "Nationality / Country", input.nationality);
  cursorY -= fieldHeight + 10;

  const partySummary =
    typeof input.adults === "number" || typeof input.children === "number"
      ? `${input.adults ?? 1} Adult(s), ${input.children ?? 0} Child(ren)`
      : null;
  drawFormBox(margin, cursorY, halfWidth, "Vehicle Registration", input.vehicleRegistration);
  drawFormBox(margin + halfWidth + colGap, cursorY, halfWidth, "Party Size (Adults / Children)", partySummary);
  cursorY -= fieldHeight + 10;

  drawFormBox(margin, cursorY, contentWidth, "Residential Address / Company", null);
  cursorY -= fieldHeight + 10;

  // Notes Box
  const notesHeight = 64;
  page.drawRectangle({
    x: margin,
    y: cursorY - notesHeight,
    width: contentWidth,
    height: notesHeight,
    color: rgb(1, 1, 1),
    borderColor: borderGray,
    borderWidth: 0.75,
  });
  page.drawText("SPECIAL REQUESTS / ARRIVAL REMARKS", {
    x: margin + 10,
    y: cursorY - 14,
    size: 7.5,
    font: bold,
    color: textMuted,
  });
  const noteLines = input.notes ? wrapTextToLines(input.notes, contentWidth - 20, regular, 9, 3) : [];
  noteLines.forEach((line, idx) => {
    page.drawText(line, {
      x: margin + 10,
      y: cursorY - 30 - idx * 13,
      size: 9,
      font: regular,
      color: textDark,
    });
  });

  cursorY -= notesHeight + 18;

  // Agreement & Declaration
  page.drawRectangle({
    x: margin,
    y: cursorY - 62,
    width: contentWidth,
    height: 62,
    color: surfaceLight,
    borderColor: borderGray,
    borderWidth: 0.75,
  });
  page.drawText("GUEST ACKNOWLEDGEMENT & PROPERTY TERMS", {
    x: margin + 10,
    y: cursorY - 15,
    size: 7.5,
    font: bold,
    color: navy,
  });
  const agreementText =
    "I confirm that the personal details, stay dates, and room rate summary above are correct. " +
    "I agree to abide by the property's house policies and 10:00 AM check-out schedule, and I accept responsibility for room charges and incidentals.";
  const agreementLines = wrapTextToLines(agreementText, contentWidth - 20, regular, 8.5, 3);
  agreementLines.forEach((line, idx) => {
    page.drawText(line, {
      x: margin + 10,
      y: cursorY - 30 - idx * 12,
      size: 8.5,
      font: regular,
      color: textDark,
    });
  });

  cursorY -= 86;

  // Dual Signature Block
  page.drawLine({
    start: { x: margin, y: cursorY },
    end: { x: margin + 225, y: cursorY },
    thickness: 0.85,
    color: textDark,
  });
  page.drawText("Guest Signature", {
    x: margin,
    y: cursorY - 13,
    size: 8.5,
    font: bold,
    color: textMuted,
  });

  page.drawLine({
    start: { x: margin + 275, y: cursorY },
    end: { x: pageWidth - margin, y: cursorY },
    thickness: 0.85,
    color: textDark,
  });
  page.drawText("Reception / Duty Clerk Signature & Check-In Time", {
    x: margin + 275,
    y: cursorY - 13,
    size: 8.5,
    font: bold,
    color: textMuted,
  });

  cursorY -= 38;
  page.drawLine({
    start: { x: margin, y: cursorY },
    end: { x: margin + 140, y: cursorY },
    thickness: 0.75,
    color: borderGray,
  });
  page.drawText("Date", {
    x: margin,
    y: cursorY - 12,
    size: 8,
    font: regular,
    color: textMuted,
  });

  page.drawLine({
    start: { x: margin + 275, y: cursorY },
    end: { x: margin + 415, y: cursorY },
    thickness: 0.75,
    color: borderGray,
  });
  page.drawText("Room Key(s) Issued", {
    x: margin + 275,
    y: cursorY - 12,
    size: 8,
    font: regular,
    color: textMuted,
  });

  // Footer
  page.drawLine({
    start: { x: margin, y: 42 },
    end: { x: pageWidth - margin, y: 42 },
    thickness: 0.5,
    color: borderGray,
  });
  page.drawText(`Issued by ${hotelLabel} via ${PRODUCT_NAME}`, {
    x: margin,
    y: 26,
    size: 8,
    font: regular,
    color: textMuted,
  });

  doc.setTitle(`${hotelLabel} Guest Registration Card ${codeLabel}`);
  doc.setAuthor(hotelLabel);
  doc.setSubject(`Registration ${codeLabel}`);

  return doc.save();
}

export async function downloadRegistrationCardPdf(input: RegistrationCardPdfInput) {
  const bytes = await buildRegistrationCardPdf(input);
  const codePart = slugifyPart(input.reservationCode || "registration");
  const guestPart = slugifyPart(input.guestName);
  downloadPdfBytes(bytes, `registration-card-${guestPart}-${codePart}.pdf`);
}
