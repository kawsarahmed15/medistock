import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Download,
  Printer,
  Pill,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Pencil,
  ChevronDown,
  Sparkles,
  FileText,
  Eye,
  EyeOff,
  Phone,
  X,
} from "lucide-react";
import QRCode from "react-qr-code";
import { billsStore, type Bill } from "@/lib/storage";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadBillPdf } from "@/lib/bill-pdf";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";
import { resolveBusinessCategory } from "@/features";
import { isTabOrCap, getPiecesPerStrip, formatStripPcDisplay } from "@/lib/pack-utils";
import { PrinterSettingsService } from "@/lib/printer-settings";
import { printBillDocument } from "@/lib/print-renderer";
import { PrintBillModal } from "@/components/printer/PrintBillModal";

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

function formatExpiry(expiry?: string | null): string {
  if (!expiry) return "-";
  const d = new Date(expiry);
  if (Number.isNaN(d.getTime())) return String(expiry);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const y = String(d.getFullYear()).slice(-2);
  return `${m}/${y}`;
}

export interface SaleVoucherViewProps {
  bill: Bill;
  mode: "modal" | "page";
  onClose: () => void;
  onBillUpdated?: (updatedBill?: Bill | null) => void;
}

export function SaleVoucherView({ bill, mode, onClose, onBillUpdated }: SaleVoucherViewProps) {
  const { session } = useAuth();
  const isEmployee = Boolean(session?.isEmployee);
  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";

  const [showFullBill, setShowFullBill] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [customerEditOpen, setCustomerEditOpen] = useState(false);
  const [customerForm, setCustomerForm] = useState({
    customerName: "",
    customerPhone: "",
    customerDrugLicNo: "",
    customerGstin: "",
    customerAddress: "",
  });
  const [customerSaving, setCustomerSaving] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const closeBtnRef = useRef<HTMLButtonElement>(null);

  // Reset full-bill toggle when switching to a different invoice
  useEffect(() => {
    setShowFullBill(false);
  }, [bill.id]);

  // Focus close button on mount for modal mode so keyboard users can immediately press Esc / Enter
  useEffect(() => {
    if (mode !== "modal") return;
    const t = setTimeout(() => closeBtnRef.current?.focus(), 40);
    return () => clearTimeout(t);
  }, [mode, bill.id]);

  const pharmacyName = bill.pharmacyName || session?.pharmacyName || "MediStock Pharmacy";
  const pharmacyAddress = bill.pharmacyAddress || session?.pharmacyAddress || "";
  const pharmacyPhone = bill.pharmacyPhone || session?.pharmacyPhone || "";
  const gstNumber = bill.pharmacyGstNumber || session?.gstNumber || "";
  const drugLicNo = bill.pharmacyDrugLicNo || session?.drugLicNo || "";

  // Exact existing calculations preserved 1:1
  const isReturn = bill.number.startsWith("SR-");
  const totalQty = bill.items.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const totalFree = bill.items.reduce((acc, item) => acc + (Number(item.freeQty) || 0), 0);
  const cgst = bill.tax / 2;
  const sgst = bill.tax / 2;
  const netPayable = bill.total;
  const roundOff = isReturn ? 0 : bill.total - (bill.subtotal + bill.tax - (bill.discount || 0));

  const regularItemsCount = isReturn
    ? bill.items.length
    : bill.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length;
  const returnedItemsCount = !isReturn
    ? bill.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length
    : 0;
  const soldQtySum = bill.items
    .filter((it) => !it.isReturnItem && Number(it.qty) > 0)
    .reduce((s, it) => s + Number(it.qty || 0), 0);
  const returnedQtySum = Math.abs(
    bill.items
      .filter((it) => it.isReturnItem || Number(it.qty) < 0)
      .reduce((s, it) => s + Number(it.qty || 0), 0),
  );

  const handleCustomPrint = async () => {
    const printerSettings = PrinterSettingsService.getSettings();
    if (printerSettings.workflowMode === "DIRECT_PRINT") {
      try {
        await printBillDocument(bill, {
          ...printerSettings,
          customization: {
            ...printerSettings.customization,
            primaryColor: session?.billColor || printerSettings.customization.primaryColor,
          },
        });
        toast.success("Bill dispatched to printer spooler.");
      } catch (err: any) {
        toast.error(err.message || "Failed to print bill.");
      }
    } else {
      setPrintModalOpen(true);
    }
  };

  const handlePrint = () => {
    downloadBillPdf(bill, {
      pharmacyName,
      pharmacyPhone,
      pharmacyAddress,
      gstNumber,
      drugLicNo,
      billColor: session?.billColor,
      signature: session?.signature,
      print: true,
    });
  };

  const handleDownload = () => {
    void downloadBillPdf(bill, {
      pharmacyName,
      pharmacyPhone,
      pharmacyAddress,
      gstNumber,
      drugLicNo,
      billColor: session?.billColor,
      signature: session?.signature,
      print: false,
    });
  };

  const handleApprove = async () => {
    setActionLoading(true);
    try {
      await billsStore.approve(bill.id);
      toast.success(`Bill ${bill.number} approved and confirmed! Stock updated.`);
      const updated = await billsStore.get(bill.id).catch(() => null);
      onBillUpdated?.(updated);
    } catch (err: any) {
      toast.error(err.message || "Failed to approve bill");
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!confirm(`Are you sure you want to reject bill ${bill.number}?`)) return;
    setActionLoading(true);
    try {
      await billsStore.reject(bill.id);
      toast.success(`Bill ${bill.number} has been rejected.`);
      const updated = await billsStore.get(bill.id).catch(() => null);
      onBillUpdated?.(updated);
    } catch (err: any) {
      toast.error(err.message || "Failed to reject bill");
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenCustomerEdit = () => {
    setCustomerForm({
      customerName: bill.customerName || "",
      customerPhone: bill.customerPhone || "",
      customerDrugLicNo: bill.customerDrugLicNo || "",
      customerGstin: bill.customerGstin || "",
      customerAddress: bill.customerAddress || "",
    });
    setCustomerEditOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomerSaving(true);
    try {
      await billsStore.updateCustomer(bill.id, customerForm);
      toast.success("Customer details updated successfully");
      setCustomerEditOpen(false);
      const updated = await billsStore.get(bill.id).catch(() => null);
      onBillUpdated?.(updated);
    } catch (err: any) {
      toast.error(err.message || "Failed to update customer details");
    } finally {
      setCustomerSaving(false);
    }
  };

  // Keyboard shortcuts matching PharmaPOS voucher viewer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || customerEditOpen || printModalOpen) return;

      // Ignore if a nested Radix menu/dialog is open
      const openMenus = document.querySelectorAll('[role="menu"], [data-radix-portal] [data-state="open"]');
      if (openMenus.length > 0) return;

      if (e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        e.stopPropagation();
        void handleCustomPrint();
        return;
      }

      if (e.key === "Escape") {
        if (mode === "modal") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        return;
      }

      if (e.key === "Enter" && mode === "modal") {
        const tgt = e.target as HTMLElement | null;
        const isInteractiveOther =
          tgt &&
          tgt !== closeBtnRef.current &&
          (tgt.tagName === "BUTTON" ||
            tgt.tagName === "A" ||
            tgt.tagName === "INPUT" ||
            tgt.tagName === "TEXTAREA" ||
            tgt.tagName === "SELECT" ||
            tgt.isContentEditable);
        if (!isInteractiveOther) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const renderQtyCell = (it: Bill["items"][number], isReturned: boolean) => {
    if (isReturned) {
      return Number(it.qty).toFixed(2);
    }
    const pps = getPiecesPerStrip(it.pack, undefined, it.conversionFactor);
    const isDual = isRetailer && (pps > 1 || isTabOrCap(it.pack, undefined, it.name));
    if (isDual) {
      return (
        <>
          {formatStripPcDisplay(it.qty, pps, undefined, it.pack, it.name)}
          {it.freeQty ? ` + ${formatStripPcDisplay(it.freeQty, pps, undefined, it.pack, it.name)}` : ""}
        </>
      );
    }
    return (
      <>
        {it.qty}
        {it.freeQty ? `+${it.freeQty}` : ""}
      </>
    );
  };

  const renderPrintControls = (darkHeader = false) => (
    <div className="flex items-center shadow-xs rounded-md">
      <Button
        variant={darkHeader ? "secondary" : "outline"}
        size="sm"
        onClick={() => void handleCustomPrint()}
        className={
          darkHeader
            ? "h-7 px-2.5 text-xs rounded-r-none border-r border-slate-600 bg-slate-700 hover:bg-slate-600 text-white font-semibold"
            : "h-7 px-2.5 text-xs rounded-r-none border-r-0 bg-slate-800 hover:bg-slate-700 text-white border-slate-800 font-semibold"
        }
      >
        <Printer className="h-3.5 w-3.5 mr-1.5" />
        <span>Print</span>
        <kbd className="ml-1.5 hidden sm:inline-block bg-slate-900/50 text-[10px] px-1 py-0.2 rounded text-slate-200 font-mono">
          Alt+P
        </kbd>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant={darkHeader ? "secondary" : "outline"}
            size="sm"
            className={
              darkHeader
                ? "h-7 rounded-l-none px-1.5 bg-slate-700 hover:bg-slate-600 text-white border-0"
                : "h-7 rounded-l-none px-1.5 bg-slate-800 hover:bg-slate-700 text-white border-slate-800 border-l border-slate-600"
            }
            title="Print formats and options"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 text-xs">
          <DropdownMenuItem onClick={() => setPrintModalOpen(true)}>
            <Sparkles className="h-4 w-4 mr-2 text-amber-500" />
            <span>Choose Format &amp; Preview</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void handleCustomPrint()}>
            <Printer className="h-4 w-4 mr-2 text-primary" />
            <span>Quick Print (Active Template)</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handlePrint}>
            <FileText className="h-4 w-4 mr-2 text-muted-foreground" />
            <span>Original Standard Print</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleDownload}>
            <Download className="h-4 w-4 mr-2 text-muted-foreground" />
            <span>Original Classic PDF</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  // Full A4 Invoice Document (preserved verbatim, shown on demand via "Show Full Bill" or during browser print on page mode)
  const fullInvoiceDocument = (
    <div className="bg-card text-card-foreground p-6 sm:p-10 shadow-lg print:shadow-none print:p-0 print:m-0 w-full min-h-[297mm] mx-auto border print:border-none relative rounded-xl">
      {/* Header */}
      <div className="flex justify-between items-start border-b-2 border-primary pb-4 mb-4">
        <div className="flex gap-4">
          <div className="h-16 w-16 rounded-xl bg-gradient-primary flex items-center justify-center text-primary-foreground print:bg-primary print:text-white shrink-0">
            <Pill className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold uppercase tracking-wide m-0 leading-tight text-primary">
              {pharmacyName}
            </h1>
            {pharmacyAddress && (
              <p className="text-sm max-w-xs leading-snug mt-1 whitespace-pre-wrap text-muted-foreground">
                {pharmacyAddress}
              </p>
            )}
            <div className="flex flex-wrap flex-col gap-y-1 mt-2 text-xs font-mono text-muted-foreground">
              {pharmacyPhone && (
                <p>
                  <strong>Phone:</strong> {pharmacyPhone}
                </p>
              )}
              {gstNumber && (
                <p>
                  <strong>GSTIN:</strong> {gstNumber.toUpperCase()}
                </p>
              )}
              {drugLicNo && (
                <p>
                  <strong>D.L.No.:</strong> {drugLicNo.toUpperCase()}
                </p>
              )}
            </div>
          </div>
        </div>
        <div className="text-right text-sm flex flex-col gap-1">
          <h2 className="text-xl font-bold uppercase tracking-widest text-primary mb-1">
            {isReturn ? "Sale Return" : "Tax Invoice"}
          </h2>
          {bill.status === "pending" && (
            <div className="flex justify-end mb-1">
              <span className="text-xs bg-amber-500 text-white font-bold px-2 py-0.5 rounded tracking-wide uppercase">
                Pending Confirmation
              </span>
            </div>
          )}
          {bill.status === "rejected" && (
            <div className="flex justify-end mb-1">
              <span className="text-xs bg-rose-500 text-white font-bold px-2 py-0.5 rounded tracking-wide uppercase">
                Rejected
              </span>
            </div>
          )}
          {bill.hasReturns && (
            <div className="flex justify-end mb-1">
              <span className="text-xs bg-amber-600 text-white font-bold px-2 py-0.5 rounded tracking-wide uppercase">
                Return Modified
              </span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <span className="text-muted-foreground font-medium">Inv No:</span>
            <span className="font-extrabold font-mono text-base text-primary tracking-wide">{bill.number}</span>
          </div>
          <div className="flex justify-end gap-2">
            <span className="text-muted-foreground">Date:</span>
            <span>{new Date(bill.createdAt).toLocaleDateString("en-IN")}</span>
          </div>
          <div className="flex justify-end gap-2">
            <span className="text-muted-foreground">Time:</span>
            <span>
              {new Date(bill.createdAt).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
          <div className="flex justify-end gap-2 mt-1">
            <span className="text-muted-foreground">Cashier:</span>
            <span className="font-medium">{bill.cashier || "Admin"}</span>
          </div>
          {bill.status && bill.status !== "completed" && (
            <div className="flex justify-end gap-2">
              <span className="text-muted-foreground">Status:</span>
              <span
                className={
                  bill.status === "pending"
                    ? "font-bold text-amber-600 dark:text-amber-400 uppercase"
                    : "font-bold text-rose-600 uppercase"
                }
              >
                {bill.status}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Customer Details */}
      <div className="border border-border rounded-lg p-4 mb-4 flex flex-col sm:flex-row justify-between text-xs gap-4 bg-muted/20">
        <div className="sm:w-1/2">
          <div className="flex items-center justify-between mb-1">
            <p className="font-semibold uppercase text-xs text-primary">CUSTOMER DETAILS</p>
            {!isEmployee && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-primary print:hidden"
                onClick={handleOpenCustomerEdit}
              >
                <Pencil className="h-3 w-3 mr-1" />
                Edit
              </Button>
            )}
          </div>
          <p className="font-bold uppercase text-base">
            {bill.customerName || "Walk-in Customer"}
          </p>
          {bill.customerPhone && (
            <p className="text-muted-foreground">
              PHONE: <span className="text-foreground">{bill.customerPhone}</span>
            </p>
          )}
          {bill.customerDrugLicNo && (
            <p className="text-muted-foreground">
              D.L.NO.: <span className="text-foreground uppercase font-semibold">{bill.customerDrugLicNo}</span>
            </p>
          )}
          {bill.customerGstin && (
            <p className="text-muted-foreground">
              GSTIN: <span className="text-foreground uppercase">{bill.customerGstin}</span>
            </p>
          )}
          {bill.customerAddress && (
            <p className="text-muted-foreground truncate">
              ADDRESS: <span className="text-foreground">{bill.customerAddress}</span>
            </p>
          )}
        </div>
        <div className="sm:w-1/2 sm:border-l border-border sm:pl-4">
          <p className="font-semibold mb-1 uppercase text-xs text-primary">
            {isReturn ? "DISPATCH" : "DISPATCH & PAYMENT"}
          </p>
          <p className="text-muted-foreground">
            Transport: <span className="text-foreground">Direct / By Hand</span>
          </p>
          {!isReturn && (
            <p className="text-muted-foreground">
              Payment Mode:{" "}
              <span className="uppercase font-semibold text-primary">{bill.paymentMethod}</span>
            </p>
          )}
          {bill.customerNotes && (
            <p className="mt-1 text-xs text-muted-foreground italic">{bill.customerNotes}</p>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="mb-6 w-full overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-xs border-collapse table-fixed min-w-[700px]">
          <thead className="table-header-group bg-muted/50 text-muted-foreground uppercase text-[10px] tracking-wider">
            <tr>
              <th className="py-3 px-2 text-center w-[4%] font-medium">#</th>
              <th className="py-3 px-2 text-left w-[20%] font-medium">Medicine Name</th>
              <th className="py-3 px-2 text-center w-[8%] font-medium whitespace-nowrap">Pack</th>
              <th className="py-3 px-2 text-left w-[10%] font-medium whitespace-nowrap">Batch No</th>
              <th className="py-3 px-2 text-center w-[8%] font-medium">Expiry</th>
              <th className="py-3 px-2 text-left w-[6%] font-medium">HSN</th>
              <th className="py-3 px-2 text-right w-[8%] font-medium">Qty</th>
              <th className="py-3 px-2 text-right w-[10%] font-medium">MRP</th>
              <th className="py-3 px-2 text-center w-[6%] font-medium">GST%</th>
              <th className="py-3 px-2 text-right w-[10%] font-medium">Rate</th>
              <th className="py-3 px-2 text-right w-[10%] font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bill.items.map((it, idx) => {
              const lineAmount = it.price * it.qty;
              const isReturned = it.qty < 0 || it.isReturnItem;
              return (
                <tr
                  key={idx}
                  className={`break-inside-avoid hover:bg-muted/30 transition-colors ${isReturned ? "bg-amber-500/5 dark:bg-amber-500/10" : ""}`}
                >
                  <td className="py-3 px-2 text-center align-top text-muted-foreground">{idx + 1}</td>
                  <td className="py-3 px-2 text-left align-top font-semibold truncate break-words whitespace-normal">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{it.name}</span>
                      {isReturned && (
                        <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30">
                          {it.returnBillNumber ? `Return: ${it.returnBillNumber}` : "Sale Return"}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-2 text-center align-top text-[10px] font-mono text-muted-foreground whitespace-nowrap">
                    {it.pack ? it.pack.replace(/[*x]/gi, "X") : "-"}
                  </td>
                  <td className="py-3 px-2 text-left align-top font-mono text-[10px] uppercase text-muted-foreground whitespace-nowrap">
                    {String(it.batch || "-").toUpperCase()}
                  </td>
                  <td className="py-3 px-2 text-center align-top font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                    {formatExpiry(it.expiry)}
                  </td>
                  <td className="py-3 px-2 text-left align-top font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                    {it.sku || "-"}
                  </td>
                  <td
                    className={`py-3 px-2 text-right align-top font-medium whitespace-nowrap ${isReturned ? "text-destructive font-bold" : ""}`}
                  >
                    {renderQtyCell(it, Boolean(isReturned))}
                  </td>
                  <td className="py-3 px-2 text-right align-top font-mono text-muted-foreground">
                    {it.mrp != null ? it.mrp.toFixed(2) : "-"}
                  </td>
                  <td className="py-3 px-2 text-center align-top text-muted-foreground">
                    {it.taxPercent}%
                  </td>
                  <td className="py-3 px-2 text-right align-top font-mono">{it.price.toFixed(2)}</td>
                  <td
                    className={`py-3 px-2 text-right align-top font-mono font-bold ${isReturned ? "text-destructive" : "text-primary"}`}
                  >
                    {lineAmount.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Summary Area */}
      <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-4 break-inside-avoid">
        {/* Left Footer Area */}
        <div className="w-full sm:w-[55%] flex flex-col gap-4">
          <div className="flex gap-4 items-center p-3 border border-border rounded-lg bg-muted/10">
            <div className="p-1.5 bg-white rounded-md shrink-0">
              <QRCode value={bill.number} size={56} level="M" />
            </div>
            <div className="text-sm space-y-1">
              <p>
                <strong className="text-muted-foreground font-medium">Total Items:</strong>{" "}
                {regularItemsCount}
                {!isReturn && bill.hasReturns && (
                  <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                    (+{returnedItemsCount} returned)
                  </span>
                )}
              </p>
              <p>
                <strong className="text-muted-foreground font-medium">
                  {isReturn ? "Return Qty:" : "Net Qty:"}
                </strong>{" "}
                {isReturn ? Math.abs(totalQty) : totalQty}{" "}
                {!isReturn && bill.hasReturns && (
                  <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                    ({soldQtySum} sold - {returnedQtySum} returned)
                  </span>
                )}
                {totalFree > 0 ? (
                  <span className="text-primary font-medium ml-1">(+{totalFree} Free)</span>
                ) : (
                  ""
                )}
              </p>
            </div>
          </div>

          <div className="text-xs p-3 bg-primary/5 border border-primary/10 rounded-lg">
            <p className="font-semibold text-primary uppercase mb-1">Amount in Words:</p>
            <p className="font-bold capitalize">{numberToWords(netPayable)}</p>
          </div>

          <div className="text-[10px] text-muted-foreground mt-2 leading-relaxed">
            <p className="font-bold uppercase text-foreground mb-1">Terms & Conditions:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Goods once sold will not be taken back or exchanged.</li>
              <li>verify the exp. date printed on the medicine strip.</li>
              <li>Keep medicines out of reach of children.</li>
            </ul>
          </div>
        </div>

        {/* Right Summary Area */}
        <div className="w-full sm:w-[40%] text-sm">
          <div className="space-y-2 w-full p-4 border border-border rounded-lg bg-muted/10">
            {bill.hasReturns && bill.returnedSubtotal ? (
              <>
                <div className="flex justify-between text-muted-foreground">
                  <span>Original Gross</span>
                  <span className="font-mono text-foreground">
                    {((bill.originalSubtotal ?? bill.subtotal) + (bill.discount || 0)).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium">
                  <span>
                    Sale Return{" "}
                    {bill.returns?.length
                      ? `(${bill.returns.map((r: any) => r.number).join(", ")})`
                      : ""}
                  </span>
                  <span className="font-mono">{bill.returnedSubtotal.toFixed(2)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-muted-foreground">
                <span>Gross Amount</span>
                <span className="font-mono text-foreground">
                  {(bill.subtotal + (bill.discount || 0)).toFixed(2)}
                </span>
              </div>
            )}
            {(bill.discount || 0) > 0 && (
              <div className="flex justify-between text-success">
                <span>Discount</span>
                <span className="font-mono font-medium">-{bill.discount!.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>Taxable Amount</span>
              <span className="font-mono text-foreground">{bill.subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>CGST</span>
              <span className="font-mono text-foreground">{cgst.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground pb-2 border-b border-border">
              <span>SGST</span>
              <span className="font-mono text-foreground">{sgst.toFixed(2)}</span>
            </div>
            {!isReturn && Math.abs(roundOff) >= 0.005 && (
              <div className="flex justify-between text-xs text-muted-foreground pt-1">
                <span>Round Off</span>
                <span className="font-mono">
                  {roundOff > 0 ? "+" : ""}
                  {roundOff.toFixed(2)}
                </span>
              </div>
            )}

            <div className="flex justify-between py-2 text-xl font-bold uppercase tracking-wide text-primary">
              <span>Net Payable</span>
              <span className="font-mono">₹{netPayable.toFixed(2)}</span>
            </div>

            {!isReturn &&
              (bill.paymentMethod === "credit" ? (
                <div className="text-xs pt-2 space-y-1.5 border-t border-border">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Advance Paid</span>
                    <span className="font-mono text-foreground">₹{bill.advanceAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-destructive">
                    <span>Balance Due</span>
                    <span className="font-mono">
                      ₹{(netPayable - bill.advanceAmount).toFixed(2)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-xs pt-2 space-y-1.5 border-t border-border">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Amount Paid</span>
                    <span className="font-mono text-foreground">₹{netPayable.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-success">
                    <span>Balance</span>
                    <span className="font-mono">₹0.00</span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Signatures */}
      <div className="mt-16 flex justify-between items-end text-sm break-inside-avoid px-4">
        <div className="text-center">
          <div className="border-t border-border w-40 pt-2 text-muted-foreground">
            Customer Signature
          </div>
        </div>
        <div className="text-center">
          <div className="h-12"></div>
          <div className="font-bold text-xs uppercase text-primary mb-2">For {pharmacyName}</div>
          <div className="border-t border-border w-48 pt-2 text-muted-foreground">
            Authorized Signatory
          </div>
        </div>
      </div>

      {/* Absolute Footer message */}
      <div className="mt-10 pt-4 border-t border-border text-center text-[10px] font-semibold tracking-widest uppercase text-muted-foreground">
        Thank you for your business. Get well soon!
      </div>
    </div>
  );

  // Compact Voucher Card matching pharma.teklin.in/#/sale-book
  const compactVoucherCard = (
    <div
      className={
        mode === "modal"
          ? "bg-white dark:bg-card border border-slate-300 dark:border-border rounded-lg shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden ring-1 ring-slate-900/10 print:hidden"
          : "bg-white dark:bg-card border border-slate-300 dark:border-border rounded-lg shadow-lg w-full flex flex-col overflow-hidden print:hidden"
      }
      role={mode === "modal" ? "dialog" : undefined}
      aria-modal={mode === "modal" ? "true" : undefined}
      aria-label={`Sale Voucher Details ${bill.number}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Dark Slate Header Bar */}
      <div className="bg-slate-800 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="font-mono font-black text-sm bg-blue-600 px-2.5 py-0.5 rounded text-white shadow-xs tracking-wide">
            {bill.number}
          </span>
          <span className="text-xs font-semibold text-slate-300">
            {isReturn ? "Sale Return Details & Item Breakdown" : "Sale Voucher Details & Item Breakdown"}
          </span>
          {bill.status === "pending" && (
            <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
              Pending
            </span>
          )}
          {bill.status === "rejected" && (
            <span className="bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
              Rejected
            </span>
          )}
          {bill.hasReturns && (
            <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
              Return Applied
            </span>
          )}
          {isReturn && (
            <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
              Returned
            </span>
          )}
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          className="text-slate-300 hover:text-white text-xs font-bold px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 cursor-pointer focus:ring-2 focus:ring-blue-400 focus:outline-none inline-flex items-center gap-1"
          title="Press Esc or Enter to close"
        >
          <X className="h-3.5 w-3.5" />
          <span>{mode === "modal" ? "Close [Esc]" : "Back [Esc]"}</span>
        </button>
      </div>

      {/* Compact Status Banners */}
      {bill.status === "completed" && bill.approvedBy && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-4 py-2 text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              <strong className="text-emerald-800 dark:text-emerald-300">Approved &amp; Confirmed</strong>{" "}
              by {bill.approvedBy}
              {bill.approvedAt ? ` on ${new Date(bill.approvedAt).toLocaleString()}` : ""}
            </span>
          </div>
          <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
            Approved
          </span>
        </div>
      )}

      {bill.status === "pending" && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-amber-900 dark:text-amber-200 flex items-start gap-2 text-xs shrink-0">
          <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
          <span>
            <strong>Pending Admin Confirmation:</strong>{" "}
            {isEmployee
              ? `Created by you (${bill.createdByName || bill.cashier || "Staff"}). Stock & accounting update after admin approval.`
              : `Created by "${bill.createdByName || bill.cashier || "Staff"}". Approve below before stock is deducted.`}
          </span>
        </div>
      )}

      {bill.status === "rejected" && (
        <div className="bg-rose-500/10 border-b border-rose-500/20 px-4 py-2 text-rose-900 dark:text-rose-200 flex items-center gap-2 text-xs shrink-0">
          <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>
            <strong>Bill Rejected</strong>
            {bill.approvedBy ? ` by ${bill.approvedBy}` : ""}. No stock was deducted.
          </span>
        </div>
      )}

      {bill.hasReturns && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Sale Return Applied</strong>{" "}
              {bill.returns?.length ? `(${bill.returns.map((r: any) => r.number).join(", ")})` : ""}{" "}
              — Adjusted from ₹{bill.originalTotal != null ? bill.originalTotal.toFixed(2) : bill.total.toFixed(2)} to ₹{bill.total.toFixed(2)}{" "}
              (Returned: -₹{Math.abs(bill.returnedTotal || 0).toFixed(2)})
            </span>
          </div>
          {bill.returns && bill.returns.length > 0 && (
            <div className="flex gap-1.5">
              {bill.returns.map((r: any) => (
                <Button
                  key={r.id || r.number}
                  asChild
                  size="sm"
                  variant="outline"
                  className="text-[11px] h-6 px-2 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                >
                  <Link to="/bills/$id" params={{ id: r.id }} onClick={() => mode === "modal" && onClose()}>
                    View {r.number}
                  </Link>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4-Column Metadata Strip */}
      <div className="p-3.5 bg-slate-50 dark:bg-muted/30 border-b border-slate-200 dark:border-border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs shrink-0">
        <div className="flex flex-col">
          <span className="text-[10px] uppercase font-bold text-slate-400">Date &amp; Time</span>
          <span className="font-mono font-bold text-slate-800 dark:text-foreground">
            {new Date(bill.createdAt).toLocaleDateString("en-IN")}{" "}
            {new Date(bill.createdAt).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>

        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] uppercase font-bold text-slate-400">Customer / Party</span>
            {!isEmployee && (
              <button
                type="button"
                onClick={handleOpenCustomerEdit}
                className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                title="Edit customer details"
              >
                <Pencil className="h-2.5 w-2.5" />
                Edit
              </button>
            )}
          </div>
          <span className="font-bold text-slate-900 dark:text-foreground truncate">
            {bill.customerName || "Walk-in Customer"}
          </span>
          {bill.customerPhone && (
            <span className="font-mono text-[11px] text-slate-500 inline-flex items-center gap-1 truncate">
              <Phone className="h-2.5 w-2.5 shrink-0" />
              {bill.customerPhone}
            </span>
          )}
          {bill.customerDrugLicNo && (
            <span className="font-mono text-[10px] text-slate-500 uppercase truncate">
              D.L.: {bill.customerDrugLicNo}
            </span>
          )}
        </div>

        <div className="flex flex-col min-w-0">
          <span className="text-[10px] uppercase font-bold text-slate-400">Cashier / Staff</span>
          <span className="font-bold text-slate-800 dark:text-foreground truncate">
            {bill.cashier || "Admin"}
          </span>
          {bill.customerGstin && (
            <span className="font-mono text-[10px] text-slate-500 uppercase truncate">
              GST: {bill.customerGstin}
            </span>
          )}
        </div>

        <div className="flex flex-col min-w-0">
          <span className="text-[10px] uppercase font-bold text-slate-400">Payment Mode / Type</span>
          <span className="font-bold text-blue-700 dark:text-blue-400 uppercase truncate">
            {isReturn ? "RETURN" : bill.paymentMethod}{" "}
            <span className="text-slate-600 dark:text-muted-foreground font-semibold normal-case">
              • {isReturn ? "Sale Return" : "Tax Invoice"}
            </span>
          </span>
          {bill.customerNotes && (
            <span className="text-[10px] text-slate-500 italic truncate" title={bill.customerNotes}>
              {bill.customerNotes}
            </span>
          )}
        </div>
      </div>

      {/* Compact Scrollable Items Table */}
      <div className="flex-1 overflow-auto p-3 min-h-[140px]">
        <table className="w-full border-collapse text-xs min-w-[680px]">
          <thead className="bg-slate-100 dark:bg-muted text-[10px] font-bold text-slate-600 dark:text-muted-foreground uppercase tracking-wider sticky top-0 border-b border-slate-200 dark:border-border">
            <tr>
              <th className="px-2 py-1.5 text-center w-8">#</th>
              <th className="px-2 py-1.5 text-left">Medicine Name</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">Pack</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">HSN</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">Batch</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">Exp</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">Qty</th>
              <th className="px-2 py-1.5 text-right whitespace-nowrap">MRP</th>
              <th className="px-2 py-1.5 text-right whitespace-nowrap">Rate</th>
              <th className="px-2 py-1.5 text-center whitespace-nowrap">GST%</th>
              <th className="px-2 py-1.5 text-right whitespace-nowrap">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-border font-mono">
            {bill.items.map((it, idx) => {
              const lineAmount = it.price * it.qty;
              const isReturned = it.qty < 0 || it.isReturnItem;
              return (
                <tr
                  key={idx}
                  className={
                    isReturned
                      ? "bg-amber-500/10 hover:bg-amber-500/15"
                      : "hover:bg-slate-50 dark:hover:bg-muted/40"
                  }
                >
                  <td className="px-2 py-1.5 text-center text-slate-400 font-bold">{idx + 1}</td>
                  <td className="px-2 py-1.5 text-left font-sans font-bold text-slate-900 dark:text-foreground max-w-[260px]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{it.name}</span>
                      {isReturned && (
                        <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30">
                          {it.returnBillNumber ? `Return: ${it.returnBillNumber}` : "Sale Return"}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-center text-slate-500 whitespace-nowrap">
                    {it.pack ? it.pack.replace(/[*x]/gi, "X") : "-"}
                  </td>
                  <td className="px-2 py-1.5 text-center text-slate-600 dark:text-muted-foreground whitespace-nowrap">
                    {it.sku || "-"}
                  </td>
                  <td className="px-2 py-1.5 text-center font-bold text-slate-700 dark:text-foreground uppercase whitespace-nowrap">
                    {String(it.batch || "-").toUpperCase()}
                  </td>
                  <td className="px-2 py-1.5 text-center text-slate-600 dark:text-muted-foreground whitespace-nowrap">
                    {formatExpiry(it.expiry)}
                  </td>
                  <td
                    className={`px-2 py-1.5 text-center font-bold whitespace-nowrap ${
                      isReturned ? "text-destructive" : "text-slate-800 dark:text-foreground"
                    }`}
                  >
                    {renderQtyCell(it, Boolean(isReturned))}
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-600 dark:text-muted-foreground whitespace-nowrap">
                    {it.mrp != null ? it.mrp.toFixed(2) : "-"}
                  </td>
                  <td className="px-2 py-1.5 text-right font-medium text-slate-800 dark:text-foreground whitespace-nowrap">
                    {it.price.toFixed(2)}
                  </td>
                  <td className="px-2 py-1.5 text-center text-slate-500 whitespace-nowrap">
                    {it.taxPercent}%
                  </td>
                  <td
                    className={`px-2 py-1.5 text-right font-black whitespace-nowrap ${
                      isReturned ? "text-destructive" : "text-slate-900 dark:text-foreground"
                    }`}
                  >
                    {lineAmount.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Compact Inline Summary Strip */}
      <div className="bg-slate-50 dark:bg-muted/30 border-t border-slate-200 dark:border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-muted-foreground font-mono">
          {bill.hasReturns && bill.returnedSubtotal ? (
            <>
              <div>
                Orig. Gross:{" "}
                <span className="font-bold text-slate-900 dark:text-foreground">
                  {((bill.originalSubtotal ?? bill.subtotal) + (bill.discount || 0)).toFixed(2)}
                </span>
              </div>
              <div className="text-amber-700 dark:text-amber-400">
                Return: <span className="font-bold">{bill.returnedSubtotal.toFixed(2)}</span>
              </div>
            </>
          ) : (
            <div>
              Gross:{" "}
              <span className="font-bold text-slate-900 dark:text-foreground">
                {(bill.subtotal + (bill.discount || 0)).toFixed(2)}
              </span>
            </div>
          )}
          {(bill.discount || 0) > 0 && (
            <div>
              Discount:{" "}
              <span className="font-bold text-amber-700 dark:text-amber-400">
                -{bill.discount!.toFixed(2)}
              </span>
            </div>
          )}
          <div>
            Taxable:{" "}
            <span className="font-bold text-slate-900 dark:text-foreground">
              {bill.subtotal.toFixed(2)}
            </span>
          </div>
          <div title={`CGST: ${cgst.toFixed(2)} | SGST: ${sgst.toFixed(2)}`}>
            GST:{" "}
            <span className="font-bold text-slate-900 dark:text-foreground">
              {bill.tax.toFixed(2)}
            </span>
          </div>
          {!isReturn && Math.abs(roundOff) >= 0.005 && (
            <div>
              Round:{" "}
              <span className="font-bold text-slate-900 dark:text-foreground">
                {roundOff > 0 ? "+" : ""}
                {roundOff.toFixed(2)}
              </span>
            </div>
          )}
          <div className="bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded text-[10px] font-bold font-sans">
            {regularItemsCount} item{regularItemsCount === 1 ? "" : "s"} • Qty:{" "}
            {isReturn ? Math.abs(totalQty) : totalQty}
            {totalFree > 0 ? ` (+${totalFree} Free)` : ""}
            {!isReturn && bill.hasReturns ? ` (${returnedItemsCount} ret)` : ""}
          </div>
        </div>

        <div className="flex items-center gap-4 font-mono">
          <div className="text-right">
            <span className="text-[10px] uppercase font-bold text-slate-400 block font-sans">
              Net Payable
            </span>
            <span className="font-black text-base text-blue-700 dark:text-blue-400">
              ₹{netPayable.toFixed(2)}
            </span>
          </div>
          {!isReturn && bill.paymentMethod === "credit" && (
            <div className="text-right pl-3 border-l border-slate-200 dark:border-border">
              <span className="text-[10px] uppercase font-bold text-rose-500 block font-sans">
                Balance Due
              </span>
              <span className="font-black text-sm text-rose-700 dark:text-rose-400">
                ₹{(netPayable - bill.advanceAmount).toFixed(2)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Footer Action Bar */}
      <div className="bg-slate-100 dark:bg-muted/50 px-4 py-2.5 border-t border-slate-200 dark:border-border flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowFullBill(true)}
            className="h-7 px-2.5 text-xs font-semibold bg-white dark:bg-card border-slate-300 dark:border-border hover:bg-slate-50"
            title="Show full A4 Tax Invoice layout"
          >
            <Eye className="h-3.5 w-3.5 mr-1.5 text-blue-600 dark:text-blue-400" />
            Show Full Bill
          </Button>
          <span className="text-[11px] text-slate-500 hidden sm:inline">
            Cashier: <strong className="text-slate-700 dark:text-foreground">{bill.cashier || "Admin"}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isEmployee && bill.status === "pending" && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs text-rose-600 hover:bg-rose-50 border-rose-200 dark:hover:bg-rose-950/30"
                onClick={() => void handleReject()}
                disabled={actionLoading}
              >
                <XCircle className="h-3.5 w-3.5 mr-1" />
                Reject
              </Button>
              <Button
                size="sm"
                className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                onClick={() => void handleApprove()}
                disabled={actionLoading}
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                Approve
              </Button>
            </>
          )}
          {renderPrintControls(false)}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownload}
            className="h-7 px-2.5 text-xs font-semibold bg-white dark:bg-card border-slate-300 dark:border-border"
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            PDF
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onClose}
            className="h-7 px-3 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white"
          >
            {mode === "modal" ? "OK / Close (Enter)" : "Back to Bills"}
          </Button>
        </div>
      </div>
    </div>
  );

  // Expanded Full Bill View (with sticky toolbar to hide back to compact voucher)
  const expandedFullBillView = (
    <div
      className={
        mode === "modal"
          ? "bg-slate-100 dark:bg-background border border-slate-300 dark:border-border rounded-lg shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden ring-1 ring-slate-900/10"
          : "w-full space-y-4"
      }
      role={mode === "modal" ? "dialog" : undefined}
      aria-modal={mode === "modal" ? "true" : undefined}
      aria-label={`Full Invoice ${bill.number}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={
          mode === "modal"
            ? "bg-slate-800 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden"
            : "flex flex-wrap items-center justify-between gap-2 print:hidden bg-slate-800 text-white px-4 py-2.5 rounded-lg sticky top-0 z-10 shadow-sm"
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => setShowFullBill(false)}
            className="h-7 px-2.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
          >
            <EyeOff className="h-3.5 w-3.5 mr-1.5" />
            Hide Full Bill
          </Button>
          <span className="font-mono font-bold text-xs text-slate-300">{bill.number}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isEmployee && bill.status === "pending" && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs bg-rose-600/20 text-rose-200 hover:bg-rose-600/40 border-rose-500/40"
                onClick={() => void handleReject()}
                disabled={actionLoading}
              >
                <XCircle className="h-3.5 w-3.5 mr-1" />
                Reject
              </Button>
              <Button
                size="sm"
                className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => void handleApprove()}
                disabled={actionLoading}
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                Confirm &amp; Add to Stock
              </Button>
            </>
          )}
          {renderPrintControls(true)}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={handleDownload}
            className="h-7 px-2.5 text-xs bg-slate-700 hover:bg-slate-600 text-white border-0"
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            Download PDF
          </Button>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white text-xs font-bold px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 cursor-pointer inline-flex items-center gap-1"
            title="Press Esc to close"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{mode === "modal" ? "Close" : "Back"}</span>
          </button>
        </div>
      </div>

      <div className={mode === "modal" ? "flex-1 overflow-y-auto p-3 sm:p-5" : ""}>
        {fullInvoiceDocument}
      </div>
    </div>
  );

  return (
    <>
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          @page {
            margin: 1.5cm;
          }
          body {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          @page {
            @bottom-center {
              content: "Page " counter(page) " of " counter(pages);
              font-size: 10px;
              color: #666;
            }
          }
        }
      `,
        }}
      />

      {mode === "modal" ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5 animate-fade-in"
          onClick={onClose}
        >
          {showFullBill ? expandedFullBillView : compactVoucherCard}
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-4 pb-16">
          {showFullBill ? (
            expandedFullBillView
          ) : (
            <>
              {compactVoucherCard}
              {/* Keep full A4 invoice available exclusively for direct browser print on page mode */}
              <div className="hidden print:block">{fullInvoiceDocument}</div>
            </>
          )}
        </div>
      )}

      {/* Edit Customer Details Dialog */}
      <Dialog open={customerEditOpen} onOpenChange={setCustomerEditOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveCustomer}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-primary" />
                Edit Customer Details
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-4 text-xs">
              <div className="space-y-1">
                <Label htmlFor="cust-name">Customer Name</Label>
                <Input
                  id="cust-name"
                  value={customerForm.customerName}
                  onChange={(e) => setCustomerForm({ ...customerForm, customerName: e.target.value })}
                  placeholder="e.g. S.A DRUGS or Walk-in Customer"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-phone">Phone Number</Label>
                <Input
                  id="cust-phone"
                  value={customerForm.customerPhone}
                  onChange={(e) => setCustomerForm({ ...customerForm, customerPhone: e.target.value })}
                  placeholder="+91 9876543210"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-dl">Drug License Number (D.L. No.)</Label>
                <Input
                  id="cust-dl"
                  value={customerForm.customerDrugLicNo}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, customerDrugLicNo: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. KMJ/3351/3352 or 20B/21B"
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-gstin">GSTIN</Label>
                <Input
                  id="cust-gstin"
                  value={customerForm.customerGstin}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, customerGstin: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. 18AABCT1234G1Z5"
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-address">Address</Label>
                <Input
                  id="cust-address"
                  value={customerForm.customerAddress}
                  onChange={(e) => setCustomerForm({ ...customerForm, customerAddress: e.target.value })}
                  placeholder="Customer address"
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setCustomerEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={customerSaving}>
                {customerSaving ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Interactive Bill Print Modal with Format Selection */}
      {printModalOpen && (
        <PrintBillModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          bill={bill}
          pharmacyInfo={{
            pharmacyName,
            pharmacyPhone,
            pharmacyAddress,
            gstNumber,
            drugLicNo,
            billColor: session?.billColor,
            signature: session?.signature,
          }}
        />
      )}
    </>
  );
}
