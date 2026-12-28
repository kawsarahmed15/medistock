import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { Bill } from "@/lib/storage";
import QRCode from "qrcode";
import { isTabOrCap, getPiecesPerStrip, formatStripPcDisplay } from "@/lib/pack-utils";

function numberToWords(num: number): string {
  const a = [
    "",
    "One ",
    "Two ",
    "Three ",
    "Four ",
    "Five ",
    "Six ",
    "Seven ",
    "Eight ",
    "Nine ",
    "Ten ",
    "Eleven ",
    "Twelve ",
    "Thirteen ",
    "Fourteen ",
    "Fifteen ",
    "Sixteen ",
    "Seventeen ",
    "Eighteen ",
    "Nineteen ",
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const val = Math.floor(Math.abs(num));
  if (val === 0) return "Zero Rupees Only";

  const isNegative = num < 0;
  const n = ("000000000" + val).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return "";

  let str = "";
  str +=
    n[1] != "00" ? (a[Number(n[1])] || b[n[1][0] as any] + " " + a[n[1][1] as any]) + "Crore " : "";
  str +=
    n[2] != "00" ? (a[Number(n[2])] || b[n[2][0] as any] + " " + a[n[2][1] as any]) + "Lakh " : "";
  str +=
    n[3] != "00"
      ? (a[Number(n[3])] || b[n[3][0] as any] + " " + a[n[3][1] as any]) + "Thousand "
      : "";
  str +=
    n[4] != "0"
      ? (a[Number(n[4])] || b[n[4][0] as any] + " " + a[n[4][1] as any]) + "Hundred "
      : "";
  str +=
    n[5] != "00"
      ? (str != "" ? "and " : "") +
        (a[Number(n[5])] || b[n[5][0] as any] + " " + a[n[5][1] as any]) +
        "Rupees "
      : "Rupees ";
  return (isNegative ? "Minus " : "") + str.trim() + " Only";
}

const RUPEE = "Rs.";

function clean(s: string | undefined | null): string {
  if (!s) return "";
  return s
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u20B9/g, RUPEE)
    .replace(/[^\x20-\x7E]/g, "");
}

export async function downloadBillPdf(
  bill: Bill,
  settings?: {
    pharmacyName?: string;
    pharmacyPhone?: string;
    pharmacyAddress?: string;
    gstNumber?: string;
    drugLicNo?: string;
    billColor?: string;
    signature?: string;
    print?: boolean;
  },
) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 20;
  const right = pageWidth - 20;
  const isReturn = bill.number.startsWith("SR-");

  const pharmacyName = settings?.pharmacyName || bill.pharmacyName || "MediStock Pharmacy";
  const pharmacyPhone = settings?.pharmacyPhone || bill.pharmacyPhone || "";
  const pharmacyAddress = settings?.pharmacyAddress || bill.pharmacyAddress || "";
  const gstNumber = settings?.gstNumber || bill.pharmacyGstNumber || "";
  const drugLicNo = settings?.drugLicNo || bill.pharmacyDrugLicNo || "";
  const billColor = settings?.billColor || "#1a9890";
  const signature = settings?.signature || "";

  const hexToRgb = (hex: string): [number, number, number] => {
    const cleanHex = hex.replace("#", "");
    const num = parseInt(cleanHex, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  };

  const primaryRgb = hexToRgb(billColor);
  const ITEMS_PER_PAGE = 15;

  // Draw the Pill logo as PNG via SVG once and reuse across all pages
  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>`;
  const pillBase64 = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = "data:image/svg+xml;base64," + btoa(svgStr);
  });

  // Pre-compute wrapped header & customer text once so the locked header has identical height on every page
  const headerTopY = 36;
  const iconSize = 46;
  const headerLeftX = left + iconSize + 12;
  const rightColX = pageWidth / 2 + 12;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const addrLines: string[] = pharmacyAddress ? doc.splitTextToSize(clean(pharmacyAddress), 220) : [];

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const pharmacyDlLines: string[] = drugLicNo
    ? doc.splitTextToSize(`D.L.No.: ${clean(drugLicNo.toUpperCase())}`, 250)
    : [];

  let headerLeftBottomY = headerTopY + 30 + addrLines.length * 12;
  if (pharmacyPhone) headerLeftBottomY += 12;
  if (gstNumber) headerLeftBottomY += 12;
  if (pharmacyDlLines.length > 0) headerLeftBottomY += pharmacyDlLines.length * 12;
  const headerRightBottomY = headerTopY + 30 + 24;
  const headerDividerY = Math.max(headerLeftBottomY - 12, headerRightBottomY) + 10;

  const custBoxTop = headerDividerY + 14;
  const cyInit = custBoxTop + 28;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  let custLeftEnd = cyInit + 12;
  if (bill.customerPhone) custLeftEnd += 12;
  const custDlLines: string[] = bill.customerDrugLicNo
    ? doc.splitTextToSize(clean(bill.customerDrugLicNo.toUpperCase()), pageWidth / 2 - 75)
    : [];
  if (custDlLines.length > 0) custLeftEnd += custDlLines.length * 12;
  if (bill.customerGstin) custLeftEnd += 12;
  const custAddrLines: string[] = bill.customerAddress
    ? doc.splitTextToSize(clean(bill.customerAddress).trim(), pageWidth / 2 - 75)
    : [];
  if (custAddrLines.length > 0) custLeftEnd += custAddrLines.length * 12;

  doc.setFontSize(9);
  let custRightEnd = cyInit + 12;
  if (!isReturn) custRightEnd += 14;
  const custNotesLines: string[] = bill.customerNotes
    ? doc.splitTextToSize(clean(bill.customerNotes), pageWidth / 2 - 40)
    : [];
  if (custNotesLines.length > 0) custRightEnd += custNotesLines.length * 12;

  const custBoxBottom = Math.max(custLeftEnd, custRightEnd) + 8;
  const lockedHeaderBottomY = custBoxBottom;

  // Reusable locked header drawn at the exact same position on EVERY page
  const drawLockedHeader = () => {
    doc.setFillColor(...primaryRgb);
    doc.roundedRect(left, headerTopY, iconSize, iconSize, 6, 6, "F");
    doc.addImage(pillBase64, "PNG", left + 8, headerTopY + 8, 30, 30);

    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text(clean(pharmacyName).toUpperCase(), headerLeftX, headerTopY + 16);

    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    if (addrLines.length > 0) {
      doc.text(addrLines, headerLeftX, headerTopY + 30);
    }

    let hbY = headerTopY + 30 + addrLines.length * 12;
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    if (pharmacyPhone) {
      doc.text(`Phone: ${clean(pharmacyPhone)}`, headerLeftX, hbY);
      hbY += 12;
    }
    if (gstNumber) {
      doc.text(`GSTIN: ${clean(gstNumber.toUpperCase())}`, headerLeftX, hbY);
      hbY += 12;
    }
    if (pharmacyDlLines.length > 0) {
      doc.text(pharmacyDlLines, headerLeftX, hbY);
    }

    // Right side invoice meta
    let rY = headerTopY;
    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text(
      isReturn ? "SALE RETURN" : bill.hasReturns ? "TAX INVOICE (RETURN MODIFIED)" : "TAX INVOICE",
      right,
      rY + 12,
      { align: "right" },
    );

    rY += 30;
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.text("Inv No:", right - 100, rY);
    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.text(clean(bill.number), right - 20, rY, { align: "right" });

    rY += 12;
    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.text("Date:", right - 100, rY);
    doc.setTextColor(35, 35, 35);
    doc.text(new Date(bill.createdAt).toLocaleDateString("en-IN"), right - 20, rY, {
      align: "right",
    });

    rY += 12;
    doc.setTextColor(110, 110, 110);
    doc.text("Time:", right - 100, rY);
    doc.setTextColor(35, 35, 35);
    doc.text(
      new Date(bill.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      right - 20,
      rY,
      { align: "right" },
    );

    // Horizontal accent divider
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(1.5);
    doc.line(left, headerDividerY, right, headerDividerY);

    // Locked Customer Details Box
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.5);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(left, custBoxTop, pageWidth - left * 2, custBoxBottom - custBoxTop, 6, 6, "FD");
    doc.line(pageWidth / 2, custBoxTop, pageWidth / 2, custBoxBottom);

    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text("CUSTOMER DETAILS", left + 12, custBoxTop + 14);
    doc.text(isReturn ? "DISPATCH" : "DISPATCH & PAYMENT", rightColX, custBoxTop + 14);

    doc.setTextColor(35, 35, 35);
    doc.setFontSize(11);
    doc.text((clean(bill.customerName) || "Walk-in customer").toUpperCase(), left + 12, cyInit);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.text("Transport: ", rightColX, cyInit);
    doc.setTextColor(35, 35, 35);
    doc.text("Direct / By Hand", rightColX + 45, cyInit);

    doc.setFontSize(8);
    let lY = cyInit + 12;
    if (bill.customerPhone) {
      doc.setTextColor(110, 110, 110);
      doc.text("PHONE: ", left + 12, lY);
      doc.setTextColor(35, 35, 35);
      doc.text(clean(bill.customerPhone), left + 60, lY);
      lY += 12;
    }
    if (custDlLines.length > 0) {
      doc.setTextColor(110, 110, 110);
      doc.text("D.L.NO.: ", left + 12, lY);
      doc.setTextColor(35, 35, 35);
      doc.text(custDlLines, left + 60, lY);
      lY += custDlLines.length * 12;
    }
    if (bill.customerGstin) {
      doc.setTextColor(110, 110, 110);
      doc.text("GSTIN: ", left + 12, lY);
      doc.setTextColor(35, 35, 35);
      doc.text(clean(bill.customerGstin.toUpperCase()), left + 60, lY);
      lY += 12;
    }
    if (custAddrLines.length > 0) {
      doc.setTextColor(110, 110, 110);
      doc.text("ADDRESS: ", left + 12, lY);
      doc.setTextColor(35, 35, 35);
      doc.text(custAddrLines, left + 60, lY);
    }

    doc.setFontSize(9);
    let crY = cyInit + 12;
    if (!isReturn) {
      doc.setTextColor(110, 110, 110);
      doc.text("Payment Mode: ", rightColX, crY);
      doc.setTextColor(...primaryRgb);
      doc.setFont("helvetica", "bold");
      doc.text(bill.paymentMethod.toUpperCase(), rightColX + 65, crY);
      doc.setFont("helvetica", "normal");
      crY += 14;
    }
    if (custNotesLines.length > 0) {
      doc.setFont("helvetica", "italic");
      doc.setTextColor(110, 110, 110);
      doc.text(custNotesLines, rightColX, crY);
      doc.setFont("helvetica", "normal");
    }
  };

  // Draw locked header on Page 1
  drawLockedHeader();

  // Split items strictly into chunks of 15 products per page
  const itemChunks: Array<{ items: typeof bill.items; startIndex: number }> = [];
  if (bill.items.length === 0) {
    itemChunks.push({ items: [], startIndex: 0 });
  } else {
    for (let i = 0; i < bill.items.length; i += ITEMS_PER_PAGE) {
      itemChunks.push({
        items: bill.items.slice(i, i + ITEMS_PER_PAGE),
        startIndex: i,
      });
    }
  }

  const isMultiPage = itemChunks.length > 1;
  const sigY = pageHeight - 65;
  const footerLineY = pageHeight - 40;
  // Safe vertical bottom boundary above signature area so table/summary never overlaps signatures or footer
  const maxBodyBottomBeforeSig = signature ? sigY - 58 : sigY - 26;

  // Pre-generate QR code once and reuse on every page that renders the info box
  let qrDataUrl: string | null = null;
  try {
    qrDataUrl = await QRCode.toDataURL(`https://medistock.teklin.in/bills/${bill.id}`, {
      margin: 1,
      width: 40,
    });
  } catch (e) {}

  // Reusable locked signature section drawn at the exact same bottom position
  const drawSignatureBlock = () => {
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.5);

    // Left: Customer Sig
    doc.line(left, sigY, left + 120, sigY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(140, 140, 140);
    doc.text("Customer Signature", left + 15, sigY + 12);

    // Right: Authorized Sig
    doc.line(right - 140, sigY, right, sigY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...primaryRgb);
    doc.text(`FOR ${clean(pharmacyName).toUpperCase()}`, right - 70, sigY - 10, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(140, 140, 140);
    doc.text("Authorized Signatory", right - 70, sigY + 12, { align: "center" });

    if (signature) {
      try {
        const imgProps = doc.getImageProperties(signature);
        const imgRatio = imgProps.width / imgProps.height;
        const maxWidth = 100;
        const maxHeight = 40;

        let finalWidth = maxWidth;
        let finalHeight = finalWidth / imgRatio;

        if (finalHeight > maxHeight) {
          finalHeight = maxHeight;
          finalWidth = finalHeight * imgRatio;
        }

        const sigImgX = right - 70 - finalWidth / 2;
        const sigImgY = sigY - 55 + (40 - finalHeight);

        doc.addImage(signature, "PNG", sigImgX, sigImgY, finalWidth, finalHeight);
      } catch (err) {}
    }
  };

  // Track Option A running total (exact sum of Amount column = it.price * it.qty)
  let broughtForwardAmount = 0;
  let lastPageAmount = 0;
  let lastTableEndY = lockedHeaderBottomY + 14;

  const drawCarryBar = (barY: number, leftLabel: string, rightLabel: string, amountText: string, tint: "bf" | "cf") => {
    const barHeight = 20;
    if (tint === "bf") {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
    } else {
      doc.setFillColor(254, 249, 195);
      doc.setDrawColor(234, 179, 8);
    }
    doc.setLineWidth(0.6);
    doc.roundedRect(left, barY, pageWidth - left * 2, barHeight, 3, 3, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(leftLabel, left + 8, barY + 13);

    doc.setFontSize(8.5);
    doc.setTextColor(tint === "cf" ? 133 : 51, tint === "cf" ? 77 : 65, tint === "cf" ? 14 : 85);
    if (rightLabel) {
      doc.setFont("helvetica", "normal");
      doc.text(rightLabel, right - 95, barY + 13, { align: "right" });
    }
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...primaryRgb);
    doc.text(amountText, right - 8, barY + 13, { align: "right" });
    return barY + barHeight;
  };

  const mapItemToRow = (it: (typeof bill.items)[number], globalIdx: number) => {
    const line = it.price * it.qty;
    const isItemReturn = it.qty < 0 || (it as any).isReturnItem;
    const returnBadge =
      isItemReturn && (it as any).returnBillNumber
        ? ` (Return: ${(it as any).returnBillNumber})`
        : isItemReturn && !isReturn
          ? " (Sale Return)"
          : "";
    const nameStr = clean(it.name) + returnBadge;
    const pps = getPiecesPerStrip(it.pack, undefined, it.conversionFactor);
    const isTabCap = pps > 1 || isTabOrCap(it.pack, undefined, it.name);
    const qtyStr = isItemReturn
      ? Number(it.qty).toFixed(2)
      : isTabCap
        ? formatStripPcDisplay(it.qty, pps, undefined, it.pack, it.name) +
          (it.freeQty ? ` + ${formatStripPcDisplay(it.freeQty, pps, undefined, it.pack, it.name)}` : "")
        : String(it.qty) + (it.freeQty ? `+${it.freeQty}` : "");

    return [
      String(globalIdx + 1),
      nameStr,
      clean(it.pack ? it.pack.replace(/[*x]/gi, "X") : "-"),
      clean(String(it.batch || "-").toUpperCase()),
      it.expiry
        ? (() => {
            const d = new Date(it.expiry);
            const m = String(d.getMonth() + 1).padStart(2, "0");
            const yr = String(d.getFullYear()).slice(-2);
            return `${m}/${yr}`;
          })()
        : "-",
      clean(it.sku || "-"),
      qtyStr,
      it.mrp != null ? it.mrp.toFixed(2) : "-",
      `${it.taxPercent}%`,
      it.price.toFixed(2),
      line.toFixed(2),
    ];
  };

  const currentPageBeforeChunks = (doc as any).internal.getNumberOfPages();
  let drawnPagesCount = currentPageBeforeChunks;

  for (let chunkIdx = 0; chunkIdx < itemChunks.length; chunkIdx++) {
    const chunk = itemChunks[chunkIdx];
    const isFirstChunk = chunkIdx === 0;
    const isLastChunk = chunkIdx === itemChunks.length - 1;

    if (!isFirstChunk) {
      doc.addPage();
      drawLockedHeader();
      drawnPagesCount = (doc as any).internal.getNumberOfPages();
    }

    let tableStartY = lockedHeaderBottomY + 12;

    // On Page 2+, display Brought Forward (previous page's running grand total)
    if (isMultiPage && !isFirstChunk) {
      const bfBarBottom = drawCarryBar(
        tableStartY,
        `BROUGHT FORWARD (B/F FROM PAGE ${chunkIdx})`,
        "Previous Total:",
        `${RUPEE} ${broughtForwardAmount.toFixed(2)}`,
        "bf",
      );
      tableStartY = bfBarBottom + 6;
    }

    const pageAmount = chunk.items.reduce((sum, it) => sum + it.price * it.qty, 0);

    autoTable(doc, {
      startY: tableStartY,
      head: [
        ["#", "Medicine Name", "Pack", "Batch", "Exp.", "HSN", "Qty", "MRP", "GST", "Rate", "Amount"],
      ],
      body: chunk.items.map((it, localIdx) => mapItemToRow(it, chunk.startIndex + localIdx)),
      styles: {
        fontSize: 7.5,
        cellPadding: 3.5,
        lineColor: [220, 220, 220],
        lineWidth: 0.5,
        textColor: [40, 40, 40],
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [100, 116, 139],
        fontStyle: "bold",
        halign: "center",
      },
      columnStyles: {
        0: { cellWidth: 16, halign: "center" },
        1: { halign: "left" },
        2: { halign: "center", cellWidth: "wrap" },
        3: { halign: "center", cellWidth: "wrap" },
        4: { halign: "center", cellWidth: "wrap" },
        5: { halign: "center", cellWidth: "wrap" },
        6: { halign: "right", cellWidth: 26 },
        7: { halign: "right", cellWidth: 36 },
        8: { halign: "center", cellWidth: 28 },
        9: { halign: "right", cellWidth: 38 },
        10: { halign: "right", cellWidth: 46, fontStyle: "bold", textColor: primaryRgb },
      },
      margin: {
        top: lockedHeaderBottomY + 12,
        bottom: 58,
        left,
        right: 20,
      },
      didDrawPage: (data) => {
        // Ensure locked header is drawn even if a single 15-item chunk ever wraps onto an extra page
        if (data.pageNumber > drawnPagesCount) {
          drawLockedHeader();
          drawnPagesCount = data.pageNumber;
        }
      },
      theme: "grid",
    });

    const tableEndY = (doc as any).lastAutoTable?.finalY ?? tableStartY;
    lastTableEndY = tableEndY;

    if (!isLastChunk) {
      const nextCumulative = broughtForwardAmount + pageAmount;
      const pageQty = chunk.items.reduce((acc, item) => acc + Number(item.qty || 0), 0);
      const pageFree = chunk.items.reduce((acc, item) => acc + (Number(item.freeQty) || 0), 0);

      // Fill Page 1 (and any middle continuation page) with matching page-total box, terms & conditions, and signature
      const contLeftWidth = (pageWidth - 80) * 0.55;
      const contRightWidth = (pageWidth - 80) * 0.4;
      const contRightBoxLeft = right - contRightWidth;
      const contValuesX = right - 12;
      const contLeftHeight = 50 + 10 + 36 + 10 + 52; // 158pt (QR + Words + Terms)
      const contRightHeight = chunkIdx === 0 ? 120 : 104;
      const contBlockHeight = Math.max(contLeftHeight, contRightHeight);
      const contStartY = tableEndY + 14;

      if (contStartY + contBlockHeight <= maxBodyBottomBeforeSig) {
        // Left side: QR + Page Items/Qty + Amount in Words + Terms & Conditions
        let clY = contStartY;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.5);
        doc.roundedRect(left, clY, contLeftWidth, 50, 6, 6, "FD");

        if (qrDataUrl) {
          try {
            doc.addImage(qrDataUrl, "PNG", left + 6, clY + 5, 40, 40);
          } catch (e) {}
        }

        doc.setFontSize(9);
        doc.setTextColor(110, 110, 110);
        doc.setFont("helvetica", "normal");
        doc.text(`Page ${chunkIdx + 1} Items:`, left + 56, clY + 20);
        doc.setTextColor(35, 35, 35);
        doc.text(String(chunk.items.length), left + 120, clY + 20);

        doc.setTextColor(110, 110, 110);
        doc.text(`Page ${chunkIdx + 1} Qty:`, left + 56, clY + 36);
        doc.setTextColor(35, 35, 35);
        const pqStr = String(pageQty);
        doc.text(pqStr, left + 112, clY + 36);
        if (pageFree > 0) {
          doc.setTextColor(...primaryRgb);
          doc.text(` (+${pageFree} Free)`, left + 112 + doc.getTextWidth(pqStr), clY + 36);
        }

        clY += 60;
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setGState(new doc.GState({ opacity: 0.05 }));
        doc.roundedRect(left, clY, contLeftWidth, 36, 6, 6, "F");
        doc.setGState(new doc.GState({ opacity: 1 }));
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setGState(new doc.GState({ opacity: 0.1 }));
        doc.roundedRect(left, clY, contLeftWidth, 36, 6, 6, "S");
        doc.setGState(new doc.GState({ opacity: 1 }));

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(...primaryRgb);
        doc.text("CARRIED FORWARD (IN WORDS):", left + 10, clY + 14);
        doc.setFontSize(9);
        doc.setTextColor(35, 35, 35);
        doc.text(numberToWords(nextCumulative), left + 10, clY + 28);

        clY += 46;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(35, 35, 35);
        doc.text("TERMS & CONDITIONS:", left, clY + 10);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(110, 110, 110);
        doc.text("• Goods once sold will not be taken back or exchanged.", left + 6, clY + 22);
        doc.text("• verify the exp. date printed on the medicine strip.", left + 6, clY + 34);
        doc.text("• Keep medicines out of reach of children.", left + 6, clY + 46);

        // Right side: Bill-amount style summary box showing Page balance / C/F
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(220, 220, 220);
        doc.roundedRect(contRightBoxLeft, contStartY, contRightWidth, contRightHeight, 6, 6, "FD");

        let cty = contStartY + 18;
        doc.setFontSize(9);
        if (chunkIdx > 0) {
          doc.setFont("helvetica", "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(`Prev. Page (B/F)`, contRightBoxLeft + 12, cty);
          doc.setTextColor(35, 35, 35);
          doc.setFont("helvetica", "bold");
          doc.text(broughtForwardAmount.toFixed(2), contValuesX, cty, { align: "right" });

          cty += 16;
          doc.setFont("helvetica", "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(`Page ${chunkIdx + 1} Amount`, contRightBoxLeft + 12, cty);
          doc.setTextColor(35, 35, 35);
          doc.setFont("helvetica", "bold");
          doc.text(pageAmount.toFixed(2), contValuesX, cty, { align: "right" });
        } else {
          doc.setFont("helvetica", "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(`Page 1 Amount`, contRightBoxLeft + 12, cty);
          doc.setTextColor(35, 35, 35);
          doc.setFont("helvetica", "bold");
          doc.text(pageAmount.toFixed(2), contValuesX, cty, { align: "right" });

          cty += 16;
          doc.setFont("helvetica", "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(`Page 1 Items`, contRightBoxLeft + 12, cty);
          doc.setTextColor(35, 35, 35);
          doc.setFont("helvetica", "bold");
          doc.text(`${chunk.items.length}`, contValuesX, cty, { align: "right" });

          cty += 16;
          doc.setFont("helvetica", "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(`Page 1 Qty`, contRightBoxLeft + 12, cty);
          doc.setTextColor(35, 35, 35);
          doc.setFont("helvetica", "bold");
          doc.text(`${pageQty}`, contValuesX, cty, { align: "right" });
        }

        cty += 10;
        doc.setDrawColor(220, 220, 220);
        doc.line(contRightBoxLeft + 12, cty, contValuesX, cty);

        cty += 18;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(...primaryRgb);
        doc.text(`PAGE ${chunkIdx + 1} TOTAL (C/F)`, contRightBoxLeft + 12, cty);
        doc.text(`Rs. ${nextCumulative.toFixed(2)}`, contValuesX, cty, { align: "right" });

        cty += 10;
        doc.setDrawColor(220, 220, 220);
        doc.line(contRightBoxLeft + 12, cty, contValuesX, cty);

        cty += 16;
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(`Continued on Page ${chunkIdx + 2}...`, contRightBoxLeft + 12, cty);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(217, 119, 6);
        doc.text("C/F Balance", contValuesX, cty, { align: "right" });

        // Draw signature at locked bottom position on Page 1 / continuation page
        drawSignatureBlock();
      } else {
        // Fallback when very long wrapped names leave less vertical room: compact C/F bar + signature
        const cfLabelLeft =
          chunkIdx === 0
            ? `PAGE ${chunkIdx + 1} TOTAL (CARRIED FORWARD TO PAGE ${chunkIdx + 2})`
            : `PAGE ${chunkIdx + 1} SUBTOTAL: ${RUPEE} ${pageAmount.toFixed(2)}  |  C/F TO PAGE ${chunkIdx + 2}`;
        const cfBarY = Math.min(tableEndY + 8, maxBodyBottomBeforeSig - 22);
        drawCarryBar(
          cfBarY,
          cfLabelLeft,
          chunkIdx === 0 ? "C/F Total:" : "Running Total:",
          `${RUPEE} ${nextCumulative.toFixed(2)}`,
          "cf",
        );
        drawSignatureBlock();
      }

      broughtForwardAmount = nextCumulative;
    } else {
      lastPageAmount = pageAmount;
    }
  }

  // 4. Totals & Summary Box (kept intact — NEVER split across pages, NEVER overlapping signatures!)
  const netPayable = bill.total;
  const isPostDiscountBill =
    (bill.discount || 0) > 0
      ? Math.abs(bill.total - (bill.subtotal + bill.tax)) <=
        Math.abs(bill.total - (bill.subtotal + bill.tax - (bill.discount || 0)))
      : true;
  const grossDisplay = isPostDiscountBill ? bill.subtotal + (bill.discount || 0) : bill.subtotal;
  const taxableDisplay = isPostDiscountBill ? bill.subtotal : Math.max(0, bill.subtotal - (bill.discount || 0));
  const roundOff =
    isReturn || bill.hasReturns
      ? 0
      : isPostDiscountBill
        ? bill.total - (bill.subtotal + bill.tax)
        : bill.total - (bill.subtotal + bill.tax - (bill.discount || 0));
  const cgst = bill.tax / 2;
  const sgst = bill.tax / 2;
  const totalQty = bill.items.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const totalFree = bill.items.reduce((acc, item) => acc + (Number(item.freeQty) || 0), 0);

  // Measure exact heights before drawing so we can page-break cleanly BEFORE the Gross Amount box if needed
  const carrySummaryBarHeight = isMultiPage ? 22 : 0;
  const carrySummaryGap = isMultiPage ? 10 : 0;
  const leftTotalHeight = 50 + 10 + 36 + 10 + 52; // QR box + Amount in Words + Terms = 158pt

  let rightBoxHeight = 16; // top padding + Gross Amount / Original Gross baseline
  if ((bill as any).hasReturns && (bill as any).returnedSubtotal) rightBoxHeight += 16; // Sale Return row
  if ((bill.discount || 0) !== 0) rightBoxHeight += 16;
  rightBoxHeight += 16; // Taxable Amount
  rightBoxHeight += 16; // CGST
  rightBoxHeight += 16; // SGST
  rightBoxHeight += 6; // Divider
  if (!isReturn && Math.abs(roundOff) >= 0.005) rightBoxHeight += 12; // Round Off
  rightBoxHeight += 16; // NET PAYABLE
  if (!isReturn) {
    rightBoxHeight += 8 + 14 + 14; // Divider + Paid + Balance
  }
  rightBoxHeight += 12; // Bottom padding

  const summaryBlockHeight = carrySummaryBarHeight + carrySummaryGap + Math.max(leftTotalHeight, rightBoxHeight);
  let y = lastTableEndY + 14;

  // If the entire Gross Amount box + Left info + Signature cannot fit without overlap, move to a new page with locked header
  if (y + summaryBlockHeight > maxBodyBottomBeforeSig) {
    doc.addPage();
    drawLockedHeader();
    y = lockedHeaderBottomY + 16;
  }

  // On multi-page bills, display Page 1 (B/F) + This Page Total = Cumulative Total right above Gross Amount box
  if (isMultiPage) {
    const cumulativeItemsTotal = broughtForwardAmount + lastPageAmount;
    const bfStripText = `B/F (Prev. Total): ${RUPEE} ${broughtForwardAmount.toFixed(2)}   +   This Page Total: ${RUPEE} ${lastPageAmount.toFixed(2)}`;
    drawCarryBar(
      y,
      bfStripText,
      "Total Amount:",
      `${RUPEE} ${cumulativeItemsTotal.toFixed(2)}`,
      "bf",
    );
    y += carrySummaryBarHeight + carrySummaryGap;
  }

  const leftWidth = (pageWidth - 80) * 0.55;
  let leftSideY = y;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 220, 220);
  doc.roundedRect(left, leftSideY, leftWidth, 50, 6, 6, "FD");

  if (qrDataUrl) {
    try {
      doc.addImage(qrDataUrl, "PNG", left + 6, leftSideY + 5, 40, 40);
    } catch (e) {}
  }

  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text("Total Items:", left + 56, leftSideY + 20);
  doc.setTextColor(35, 35, 35);
  let itemsCountStr = isReturn
    ? String(bill.items.length)
    : String(bill.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length);
  if (!isReturn && bill.hasReturns) {
    itemsCountStr += ` (+${bill.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} ret)`;
  }
  doc.text(itemsCountStr, left + 110, leftSideY + 20);

  doc.setTextColor(110, 110, 110);
  doc.text(isReturn ? "Return Qty:" : "Net Qty:", left + 56, leftSideY + 36);
  doc.setTextColor(35, 35, 35);
  const qtyVal = isReturn ? Math.abs(totalQty) : totalQty;
  let qtyText = String(qtyVal);
  if (!isReturn && bill.hasReturns) {
    const origQ = bill.items
      .filter((it) => !it.isReturnItem && Number(it.qty) > 0)
      .reduce((s, it) => s + Number(it.qty || 0), 0);
    const retQ = Math.abs(
      bill.items
        .filter((it) => it.isReturnItem || Number(it.qty) < 0)
        .reduce((s, it) => s + Number(it.qty || 0), 0),
    );
    qtyText += ` (${origQ} sold - ${retQ} ret)`;
  }
  doc.text(qtyText, left + 105, leftSideY + 36);
  if (totalFree > 0) {
    doc.setTextColor(...primaryRgb);
    doc.text(` (+${totalFree} Free)`, left + 105 + doc.getTextWidth(qtyText), leftSideY + 36);
  }

  leftSideY += 60;

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.setGState(new doc.GState({ opacity: 0.05 }));
  doc.roundedRect(left, leftSideY, leftWidth, 36, 6, 6, "F");
  doc.setGState(new doc.GState({ opacity: 1 }));
  doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.setGState(new doc.GState({ opacity: 0.1 }));
  doc.roundedRect(left, leftSideY, leftWidth, 36, 6, 6, "S");
  doc.setGState(new doc.GState({ opacity: 1 }));

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...primaryRgb);
  doc.text("AMOUNT IN WORDS:", left + 10, leftSideY + 14);
  doc.setFontSize(9);
  doc.setTextColor(35, 35, 35);
  doc.text(numberToWords(netPayable), left + 10, leftSideY + 28);

  leftSideY += 46;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(35, 35, 35);
  doc.text("TERMS & CONDITIONS:", left, leftSideY + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 110);
  doc.text("• Goods once sold will not be taken back or exchanged.", left + 6, leftSideY + 22);
  doc.text("• verify the exp. date printed on the medicine strip.", left + 6, leftSideY + 34);
  doc.text("• Keep medicines out of reach of children.", left + 6, leftSideY + 46);

  const rightWidth = (pageWidth - 80) * 0.4;
  const rightBoxLeft = right - rightWidth;
  const totalsValueX = right - 12;
  const rightSideY = y;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 220, 220);
  doc.roundedRect(rightBoxLeft, rightSideY, rightWidth, rightBoxHeight, 6, 6, "FD");

  let ty = rightSideY + 16;
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  if ((bill as any).hasReturns && (bill as any).returnedSubtotal) {
    doc.text("Original Gross", rightBoxLeft + 12, ty);
    doc.setTextColor(35, 35, 35);
    doc.setFont("helvetica", "bold");
    const origGross =
      ((bill as any).originalSubtotal ?? bill.subtotal) +
      ((bill as any).originalDiscount ?? bill.discount ?? 0);
    doc.text(origGross.toFixed(2), totalsValueX, ty, { align: "right" });

    ty += 16;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(217, 119, 6); // amber
    const retLabel = `Sale Return ${(bill as any).returns?.length ? `(${((bill as any).returns as any[]).map((r) => r.number).join(", ")})` : ""}`;
    doc.text(retLabel, rightBoxLeft + 12, ty);
    doc.setFont("helvetica", "bold");
    doc.text(Number((bill as any).returnedSubtotal).toFixed(2), totalsValueX, ty, { align: "right" });
  } else {
    doc.text("Gross Amount", rightBoxLeft + 12, ty);
    doc.setTextColor(35, 35, 35);
    doc.setFont("helvetica", "bold");
    doc.text(grossDisplay.toFixed(2), totalsValueX, ty, { align: "right" });
  }

  if ((bill.discount || 0) > 0) {
    ty += 16;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(22, 163, 74); // green
    doc.text("Discount", rightBoxLeft + 12, ty);
    doc.setFont("helvetica", "bold");
    doc.text(`-${(bill.discount || 0).toFixed(2)}`, totalsValueX, ty, { align: "right" });
  } else if ((bill.discount || 0) < 0) {
    ty += 16;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(217, 119, 6); // amber
    doc.text("Discount Reversed", rightBoxLeft + 12, ty);
    doc.setFont("helvetica", "bold");
    doc.text(`+${Math.abs(bill.discount || 0).toFixed(2)}`, totalsValueX, ty, { align: "right" });
  }

  ty += 16;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(110, 110, 110);
  doc.text("Taxable Amount", rightBoxLeft + 12, ty);
  doc.setTextColor(35, 35, 35);
  doc.setFont("helvetica", "bold");
  doc.text(taxableDisplay.toFixed(2), totalsValueX, ty, { align: "right" });

  ty += 16;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(110, 110, 110);
  doc.text("CGST", rightBoxLeft + 12, ty);
  doc.setTextColor(35, 35, 35);
  doc.setFont("helvetica", "bold");
  doc.text(cgst.toFixed(2), totalsValueX, ty, { align: "right" });

  ty += 16;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(110, 110, 110);
  doc.text("SGST", rightBoxLeft + 12, ty);
  doc.setTextColor(35, 35, 35);
  doc.setFont("helvetica", "bold");
  doc.text(sgst.toFixed(2), totalsValueX, ty, { align: "right" });

  ty += 6;
  doc.setDrawColor(220, 220, 220);
  doc.line(rightBoxLeft + 12, ty, totalsValueX, ty);

  if (!isReturn && Math.abs(roundOff) >= 0.005) {
    ty += 12;
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(110, 110, 110);
    doc.text("Round Off", rightBoxLeft + 12, ty);
    doc.text(`${roundOff > 0 ? "+" : ""}${roundOff.toFixed(2)}`, totalsValueX, ty, {
      align: "right",
    });
    doc.setFontSize(9);
  }

  ty += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...primaryRgb);
  doc.text("NET PAYABLE", rightBoxLeft + 12, ty);
  doc.text(`Rs. ${netPayable.toFixed(2)}`, totalsValueX, ty, { align: "right" });

  if (!isReturn) {
    ty += 8;
    doc.setDrawColor(220, 220, 220);
    doc.line(rightBoxLeft + 12, ty, totalsValueX, ty);

    ty += 14;
    if (bill.paymentMethod === "credit") {
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(110, 110, 110);
      doc.text("Advance Paid", rightBoxLeft + 12, ty);
      doc.setTextColor(35, 35, 35);
      doc.setFont("helvetica", "bold");
      doc.text(`Rs. ${bill.advanceAmount.toFixed(2)}`, totalsValueX, ty, { align: "right" });

      ty += 14;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(220, 38, 38);
      doc.text("Balance Due", rightBoxLeft + 12, ty);
      doc.text(`Rs. ${(netPayable - bill.advanceAmount).toFixed(2)}`, totalsValueX, ty, {
        align: "right",
      });
    } else {
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(110, 110, 110);
      doc.text("Amount Paid", rightBoxLeft + 12, ty);
      doc.setTextColor(35, 35, 35);
      doc.setFont("helvetica", "bold");
      doc.text(`Rs. ${netPayable.toFixed(2)}`, totalsValueX, ty, { align: "right" });

      ty += 14;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(22, 163, 74);
      doc.text("Balance", rightBoxLeft + 12, ty);
      doc.text(`Rs. 0.00`, totalsValueX, ty, { align: "right" });
    }
  }

  // 5. Locked Signatures (guaranteed clearance below Summary Box on final page)
  drawSignatureBlock();

  // 6. Locked Absolute Footer on EVERY page
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    doc.setDrawColor(230, 230, 230);
    doc.setLineWidth(0.5);
    doc.line(left, footerLineY, right, footerLineY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
    doc.text("THANK YOU FOR CHOOSING US.", pageWidth / 2, pageHeight - 24, { align: "center" });

    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.text(`Page ${i} of ${totalPages}`, right, pageHeight - 24, { align: "right" });
  }

  if (settings?.print) {
    doc.autoPrint();
    const pdfUrl = doc.output("bloburl");
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = pdfUrl;
    document.body.appendChild(iframe);

    iframe.onload = () => {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
        URL.revokeObjectURL(pdfUrl);
      }, 60000); // Clean up after a minute
    };
  } else {
    doc.save(`${clean(bill.number) || "bill"}.pdf`);
  }
}
