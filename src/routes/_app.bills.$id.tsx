import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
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
import { BillDetailSkeleton } from "@/components/loading-skeleton";
import { toast } from "sonner";
import { resolveBusinessCategory } from "@/features";
import { isTabOrCap, getPiecesPerStrip, formatStripPcDisplay } from "@/lib/pack-utils";
import { PrinterSettingsService } from "@/lib/printer-settings";
import { printBillDocument } from "@/lib/print-renderer";
import { PrintBillModal } from "@/components/printer/PrintBillModal";

export const Route = createFileRoute("/_app/bills/$id")({
  component: BillDetailPage,
});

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

function BillDetailPage() {
  const { id } = useParams({ from: "/_app/bills/$id" });
  const navigate = useNavigate();
  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const { session } = useAuth();
  const isEmployee = Boolean(session?.isEmployee);
  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";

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

  const pharmacyName = bill?.pharmacyName || session?.pharmacyName || "MediStock Pharmacy";
  const pharmacyAddress = bill?.pharmacyAddress || session?.pharmacyAddress || "";
  const pharmacyPhone = bill?.pharmacyPhone || session?.pharmacyPhone || "";
  const gstNumber = bill?.pharmacyGstNumber || session?.gstNumber || "";
  const drugLicNo = bill?.pharmacyDrugLicNo || session?.drugLicNo || "";

  // Backspace → go back one page (Escape is handled globally by AppShell)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Backspace") return;
      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
        (e.target as HTMLElement)?.isContentEditable;
      if (isTyping) return;
      const hasOpenDialog = Boolean(
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-radix-portal] [data-state="open"]'
        )
      );
      if (hasOpenDialog) return;

      e.preventDefault();
      if (typeof window !== "undefined" && window.history.state?.__TSR_index > 0) {
        window.history.back();
      } else {
        if (isEmployee) {
          void navigate({ to: "/new-sale" });
        } else {
          void navigate({ to: "/bills" });
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigate, isEmployee]);

  const loadBill = () => {
    billsStore
      .get(id)
      .then((b) => {
        setBill(b);
        setLoading(false);
      })
      .catch(() => {
        setBill(null);
        setLoading(false);
      });
  };

  useEffect(() => {
    setLoading(true);
    loadBill();
  }, [id]);

  const handleApprove = async () => {
    if (!bill) return;
    setActionLoading(true);
    try {
      await billsStore.approve(bill.id);
      toast.success(`Bill ${bill.number} approved and confirmed! Stock updated.`);
      loadBill();
    } catch (err: any) {
      toast.error(err.message || "Failed to approve bill");
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!bill) return;
    if (!confirm(`Are you sure you want to reject bill ${bill.number}?`)) return;
    setActionLoading(true);
    try {
      await billsStore.reject(bill.id);
      toast.success(`Bill ${bill.number} has been rejected.`);
      loadBill();
    } catch (err: any) {
      toast.error(err.message || "Failed to reject bill");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) return <BillDetailSkeleton />;

  if (!bill) {
    return (
      <div className="text-center py-20">
        <p className="text-sm text-muted-foreground">Bill not found.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to={isEmployee ? "/new-sale" : "/bills"}>
            {isEmployee ? "Back to New Sale" : "Back to bills"}
          </Link>
        </Button>
      </div>
    );
  }

  const isReturn = bill.number.startsWith("SR-");
  const totalQty = bill.items.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const totalFree = bill.items.reduce((acc, item) => acc + (Number(item.freeQty) || 0), 0);
  const cgst = bill.tax / 2;
  const sgst = bill.tax / 2;

  const netPayable = bill.total;
  const roundOff = isReturn ? 0 : bill.total - (bill.subtotal + bill.tax - (bill.discount || 0));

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

  const handleOpenCustomerEdit = () => {
    if (!bill) return;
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
    if (!bill) return;
    setCustomerSaving(true);
    try {
      await billsStore.updateCustomer(bill.id, customerForm);
      toast.success("Customer details updated successfully");
      setCustomerEditOpen(false);
      loadBill();
    } catch (err: any) {
      toast.error(err.message || "Failed to update customer details");
    } finally {
      setCustomerSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-20">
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
          /* Print page numbers at bottom center */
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

      {/* Action Bar (Hidden in Print) */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden bg-background sticky top-0 z-10 py-4 border-b">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.state?.__TSR_index > 0) {
              window.history.back();
            } else {
              void navigate({ to: isEmployee ? "/new-sale" : "/bills" });
            }
          }}
          title="Back (Esc)"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {isEmployee ? "My Bills" : "All Bills"}
          <kbd className="ml-2 hidden sm:inline-flex items-center rounded border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
            Esc
          </kbd>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {!isEmployee && bill.status === "pending" && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="text-rose-600 hover:bg-rose-50 border-rose-200 dark:hover:bg-rose-950/30"
                onClick={handleReject}
                disabled={actionLoading}
              >
                <XCircle className="h-4 w-4 mr-1.5" />
                Reject
              </Button>
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                onClick={handleApprove}
                disabled={actionLoading}
              >
                <CheckCircle2 className="h-4 w-4 mr-1.5" />
                Confirm & Add to Stock
              </Button>
            </>
          )}

          {/* Enhanced Print Action: Quick Print + Format Options Dropdown */}
          <div className="flex items-center shadow-xs rounded-md">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCustomPrint}
              className="rounded-r-none border-r-0 font-medium"
            >
              <Printer className="h-4 w-4 mr-1.5 text-primary" />
              <span>Print Bill</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-l-none px-2"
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
                <DropdownMenuItem onClick={handleCustomPrint}>
                  <Printer className="h-4 w-4 mr-2 text-primary" />
                  <span>Quick Print (Active Template)</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handlePrint}>
                  <FileText className="h-4 w-4 mr-2 text-muted-foreground" />
                  <span>Original Standard Print</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    void downloadBillPdf(bill, {
                      pharmacyName,
                      pharmacyPhone,
                      pharmacyAddress,
                      gstNumber,
                      drugLicNo,
                      billColor: session?.billColor,
                      signature: session?.signature,
                      print: false,
                    })
                  }
                >
                  <Download className="h-4 w-4 mr-2 text-muted-foreground" />
                  <span>Original Classic PDF</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button
            size="sm"
            onClick={() =>
              void downloadBillPdf(bill, {
                pharmacyName,
                pharmacyPhone,
                pharmacyAddress,
                gstNumber,
                drugLicNo,
                billColor: session?.billColor,
                signature: session?.signature,
                print: false,
              })
            }
          >
            <Download className="h-4 w-4 mr-2" />
            Download PDF
          </Button>
        </div>
      </div>

      {/* Approved Status Alert Banner */}
      {bill.status === "completed" && bill.approvedBy && (
        <div className="print:hidden rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-sm">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">Sale Approved & Confirmed</span>
              <span className="text-xs text-muted-foreground ml-2">
                by {bill.approvedBy} {bill.approvedAt ? `on ${new Date(bill.approvedAt).toLocaleString()}` : ""}
              </span>
            </div>
          </div>
          <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
            Approved
          </span>
        </div>
      )}

      {/* Pending Status Alert Banner */}
      {bill.status === "pending" && (
        <div className="print:hidden rounded-lg bg-amber-500/10 border border-amber-500/30 p-4 text-amber-900 dark:text-amber-200 flex items-start gap-3 shadow-xs">
          <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0 animate-pulse" />
          <div className="space-y-1 text-sm">
            <div className="font-semibold flex items-center gap-2">
              <span>Pending Admin Confirmation</span>
              <span className="text-[10px] bg-amber-500 text-white px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                Pending
              </span>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {isEmployee
                ? `This bill was created by you (${bill.createdByName || bill.cashier || "Staff"}) and is pending approval from the store admin. It will not be added to full store stock or accounting until confirmed.`
                : `This bill was created by staff member "${bill.createdByName || bill.cashier || "Staff"}" and requires your confirmation before stock is deducted and revenue is recorded in the system.`}
            </p>
          </div>
        </div>
      )}

      {bill.status === "rejected" && (
        <div className="print:hidden rounded-lg bg-rose-500/10 border border-rose-500/30 p-4 text-rose-900 dark:text-rose-200 flex items-start gap-3">
          <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
          <div className="space-y-1 text-sm">
            <div className="font-semibold">Bill Rejected</div>
            <p className="text-muted-foreground text-xs">
              This bill was rejected by administrator {bill.approvedBy ? `(${bill.approvedBy})` : ""}. No stock was deducted.
            </p>
          </div>
        </div>
      )}

      {/* Return Applied Alert Banner */}
      {bill.hasReturns && (
        <div className="print:hidden rounded-lg bg-amber-500/10 border border-amber-500/30 p-3.5 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                Sale Return Applied {bill.returns?.length ? `(${bill.returns.map((r: any) => r.number).join(", ")})` : ""}
              </span>
              <span className="text-xs text-muted-foreground ml-2">
                Invoice total adjusted from ₹{bill.originalTotal != null ? bill.originalTotal.toFixed(2) : bill.total.toFixed(2)} to ₹{bill.total.toFixed(2)} (Returned: -₹{Math.abs(bill.returnedTotal || 0).toFixed(2)})
              </span>
            </div>
          </div>
          {bill.returns && bill.returns.length > 0 && (
            <div className="flex gap-1.5">
              {bill.returns.map((r: any) => (
                <Button key={r.id || r.number} asChild size="sm" variant="outline" className="text-xs h-7 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20">
                  <Link to="/bills/$id" params={{ id: r.id }}>View {r.number}</Link>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Invoice Document */}
      <div className="bg-card text-card-foreground p-8 sm:p-10 shadow-lg print:shadow-none print:p-0 print:m-0 w-full min-h-[297mm] mx-auto border print:border-none relative rounded-xl">
        {/* Header */}
        <div className="flex justify-between items-start border-b-2 border-primary pb-4 mb-4">
          <div className="flex gap-4">
            <div className="h-16 w-16 rounded-xl bg-gradient-primary flex items-center justify-center text-primary-foreground print:bg-primary print:text-white">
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
                <span className={bill.status === "pending" ? "font-bold text-amber-600 dark:text-amber-400 uppercase" : "font-bold text-rose-600 uppercase"}>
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
            <p className="font-semibold mb-1 uppercase text-xs text-primary">{isReturn ? "DISPATCH" : "DISPATCH & PAYMENT"}</p>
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
                <th className="py-3 px-2 text-left w-[10%] font-medium whitespace-nowrap">
                  Batch No
                </th>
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
                // lineAmount = pre-tax amount (price × qty)
                // The summary section separately shows GST, so Amount here is pre-tax
                // to ensure: SUM(Amount) = Taxable Amount in summary
                const lineAmount = it.price * it.qty;
                const isReturned = it.qty < 0 || it.isReturnItem;

                const expFormatted = it.expiry
                  ? (() => {
                      const d = new Date(it.expiry);
                      const m = String(d.getMonth() + 1).padStart(2, "0");
                      const y = String(d.getFullYear()).slice(-2);
                      return `${m}/${y}`;
                    })()
                  : "-";

                return (
                  <tr key={idx} className={`break-inside-avoid hover:bg-muted/30 transition-colors ${isReturned ? "bg-amber-500/5 dark:bg-amber-500/10" : ""}`}>
                    <td className="py-3 px-2 text-center align-top text-muted-foreground">
                      {idx + 1}
                    </td>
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
                      {expFormatted}
                    </td>
                    <td className="py-3 px-2 text-left align-top font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                      {it.sku || "-"}
                    </td>
                    <td className={`py-3 px-2 text-right align-top font-medium whitespace-nowrap ${isReturned ? "text-destructive font-bold" : ""}`}>
                      {(() => {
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
                      })()}
                    </td>
                    <td className="py-3 px-2 text-right align-top font-mono text-muted-foreground">
                      {it.mrp != null ? it.mrp.toFixed(2) : "-"}
                    </td>
                    <td className="py-3 px-2 text-center align-top text-muted-foreground">
                      {it.taxPercent}%
                    </td>
                    <td className="py-3 px-2 text-right align-top font-mono">
                      {it.price.toFixed(2)}
                    </td>
                    <td className={`py-3 px-2 text-right align-top font-mono font-bold ${isReturned ? "text-destructive" : "text-primary"}`}>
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
                  {isReturn
                    ? bill.items.length
                    : bill.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length}
                  {!isReturn && bill.hasReturns && (
                    <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                      (+{bill.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} returned)
                    </span>
                  )}
                </p>
                <p>
                  <strong className="text-muted-foreground font-medium">{isReturn ? "Return Qty:" : "Net Qty:"}</strong>{" "}
                  {isReturn ? Math.abs(totalQty) : totalQty}{" "}
                  {!isReturn && bill.hasReturns && (
                    <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                      ({bill.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).reduce((s, it) => s + Number(it.qty || 0), 0)} sold - {Math.abs(bill.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).reduce((s, it) => s + Number(it.qty || 0), 0))} returned)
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
                    <span>Sale Return {bill.returns?.length ? `(${bill.returns.map((r: any) => r.number).join(", ")})` : ""}</span>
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

              {!isReturn && (
                bill.paymentMethod === "credit" ? (
                  <div className="text-xs pt-2 space-y-1.5 border-t border-border">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Advance Paid</span>
                      <span className="font-mono text-foreground">
                        ₹{bill.advanceAmount.toFixed(2)}
                      </span>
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
                )
              )}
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
            <div className="h-12"></div> {/* Space for signature or stamp */}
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
                  onChange={(e) => setCustomerForm({ ...customerForm, customerDrugLicNo: e.target.value.toUpperCase() })}
                  placeholder="e.g. KMJ/3351/3352 or 20B/21B"
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-gstin">GSTIN</Label>
                <Input
                  id="cust-gstin"
                  value={customerForm.customerGstin}
                  onChange={(e) => setCustomerForm({ ...customerForm, customerGstin: e.target.value.toUpperCase() })}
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
      {printModalOpen && bill && (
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
    </div>
  );
}
