import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useMemo } from "react";
import { ArrowLeft, Truck, Printer, Download, Pill, FileText, CheckCircle, AlertTriangle } from "lucide-react";
import { purchasesStore, type Purchase } from "@/lib/storage";
import { downloadPurchasePdf } from "@/lib/purchase-pdf";
import { useAuth } from "@/lib/auth-context";
import { resolveBusinessCategory } from "@/features";
import {
  isTabOrCap,
  getPiecesPerStrip,
  formatStripPcDisplay,
  getPerPcPrice,
} from "@/lib/pack-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/purchases/$id")({
  component: PurchaseDetailsPage,
});

function formatMoney(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
}

function numberToWords(num: number): string {
  const a = [
    "", "One ", "Two ", "Three ", "Four ", "Five ", "Six ", "Seven ", "Eight ", "Nine ", "Ten ",
    "Eleven ", "Twelve ", "Thirteen ", "Fourteen ", "Fifteen ", "Sixteen ", "Seventeen ", "Eighteen ", "Nineteen "
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const val = Math.floor(Math.abs(num));
  if (val === 0) return "Zero Rupees Only";

  const isNegative = num < 0;
  const n = ("000000000" + val).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return "";

  let str = "";
  str += n[1] != "00" ? (a[Number(n[1])] || b[n[1][0] as any] + " " + a[n[1][1] as any]) + "Crore " : "";
  str += n[2] != "00" ? (a[Number(n[2])] || b[n[2][0] as any] + " " + a[n[2][1] as any]) + "Lakh " : "";
  str += n[3] != "00" ? (a[Number(n[3])] || b[n[3][0] as any] + " " + a[n[3][1] as any]) + "Thousand " : "";
  str += n[4] != "0" ? (a[Number(n[4])] || b[n[4][0] as any] + " " + a[n[4][1] as any]) + "Hundred " : "";
  str += n[5] != "00" ? (str != "" ? "and " : "") + (a[Number(n[5])] || b[n[5][0] as any] + " " + a[n[5][1] as any]) + "Rupees " : "Rupees ";
  return (isNegative ? "Minus " : "") + str.trim() + " Only";
}

function PurchaseDetailsPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";
  const { id } = Route.useParams();
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [loading, setLoading] = useState(true);

  // De-serialize metadata
  const meta = useMemo(() => {
    if (!purchase?.notes) return null;
    try {
      return JSON.parse(purchase.notes);
    } catch {
      return null;
    }
  }, [purchase]);

  // Backspace → go back one page (Escape is handled globally by AppShell)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && e.key === "Backspace") {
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
          void navigate({ to: "/purchases" });
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigate]);

  useEffect(() => {
    purchasesStore
      .get(id)
      .then((p) => {
        setPurchase(p);
        setLoading(false);
      })
      .catch((err) => {
        toast.error(err.message || "Failed to load purchase");
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground animate-pulse">Loading purchase...</div>;
  }
  if (!purchase) {
    return <div className="p-8 text-center text-rose-500">Purchase not found.</div>;
  }

  const cgst = purchase.tax / 2;
  const sgst = purchase.tax / 2;
  const isReturn = purchase.number.startsWith("PR-");
  const totalQty = purchase.items.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const totalFree = purchase.items.reduce((acc, item) => acc + (Number(item.freeQty) || 0), 0);
  const netPayable = purchase.total;
  const roundOff = isReturn ? 0 : netPayable - (purchase.subtotal + purchase.tax - purchase.discount);

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20">
      {/* Top action header */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden bg-background py-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.state?.__TSR_index > 0) {
              window.history.back();
            } else {
              void navigate({ to: "/purchases" });
            }
          }}
          title="Back (Esc)"
        >
          <ArrowLeft className="h-4 w-4 mr-2" /> Back
          <kbd className="ml-2 hidden sm:inline-flex items-center rounded border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
            Esc
          </kbd>
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => purchase && downloadPurchasePdf(purchase, meta, {
            pharmacyName: session?.pharmacyName,
            pharmacyPhone: session?.pharmacyPhone,
            pharmacyAddress: session?.pharmacyAddress,
            gstNumber: session?.gstNumber,
            drugLicNo: session?.drugLicNo,
            billColor: session?.billColor
          })}>
            <Download className="h-4 w-4 mr-2" /> Download PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4 mr-2" /> Print PO
          </Button>
        </div>
      </div>

      {/* Return Applied Alert Banner */}
      {purchase.hasReturns && (
        <div className="print:hidden rounded-lg bg-amber-500/10 border border-amber-500/30 p-3.5 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                Purchase Return Applied {purchase.returns?.length ? `(${purchase.returns.map((r: any) => r.number).join(", ")})` : ""}
              </span>
              <span className="text-xs text-muted-foreground ml-2">
                Purchase total adjusted from ₹{purchase.originalTotal != null ? purchase.originalTotal.toFixed(2) : purchase.total.toFixed(2)} to ₹{purchase.total.toFixed(2)} (Returned: -₹{Math.abs(purchase.returnedTotal || 0).toFixed(2)})
              </span>
            </div>
          </div>
          {purchase.returns && purchase.returns.length > 0 && (
            <div className="flex gap-1.5">
              {purchase.returns.map((r: any) => (
                <Button key={r.id || r.number} asChild size="sm" variant="outline" className="text-xs h-7 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20">
                  <Link to="/purchases/$id" params={{ id: r.id }}>View {r.number}</Link>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Invoice Document Layout */}
      <div className="bg-card text-card-foreground p-8 sm:p-10 shadow-lg print:shadow-none print:p-0 print:m-0 w-full min-h-[297mm] mx-auto border print:border-none relative rounded-xl">
        {/* Header */}
        <div className="flex justify-between items-start border-b-2 border-primary pb-4 mb-4">
          <div className="flex gap-4">
            <div className="h-16 w-16 rounded-xl bg-gradient-primary flex items-center justify-center text-primary-foreground print:bg-primary print:text-white">
              <Pill className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-2xl font-bold uppercase tracking-wide m-0 leading-tight text-primary">
                {isReturn ? "PURCHASE RETURN RECORD" : "PURCHASE INWARD RECORD"}
              </h1>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                {isReturn ? "Outward debit voucher generated for returned purchase items." : "Intake voucher generated dynamically upon supplier invoice clearance."}
              </p>
            </div>
          </div>
          <div className="text-right text-sm flex flex-col gap-1">
            <h2 className="text-xl font-bold uppercase tracking-widest text-primary mb-1">
              {isReturn ? "PR Voucher" : "PO Voucher"}
            </h2>
            {purchase.hasReturns && (
              <div className="flex justify-end mb-1">
                <span className="text-xs bg-amber-600 text-white font-bold px-2 py-0.5 rounded tracking-wide uppercase">
                  Return Modified
                </span>
              </div>
            )}
            <div className="flex justify-end gap-2 text-xs">
              <span className="text-muted-foreground font-medium">{isReturn ? "PR Ref No:" : "PO Ref No:"}</span>
              <span className="font-extrabold font-mono text-sm text-primary tracking-wide">{purchase.number}</span>
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <span className="text-muted-foreground font-medium">Invoice No:</span>
              <span className="font-extrabold font-mono text-sm text-foreground tracking-wide">{purchase.supplierInvoice || "—"}</span>
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <span className="text-muted-foreground">Date:</span>
              <span>{new Date(purchase.createdAt).toLocaleDateString("en-IN")}</span>
            </div>
          </div>
        </div>

        {/* Distributor details */}
        <div className="border border-border rounded-lg p-4 mb-4 flex flex-col sm:flex-row justify-between text-xs gap-4 bg-muted/20">
          <div className="sm:w-1/2">
            <p className="font-semibold mb-1 uppercase text-xs text-primary">SUPPLIER / DISTRIBUTOR</p>
            <p className="font-bold uppercase text-base">{purchase.supplierName}</p>
            {purchase.supplierPhone && (
              <p className="text-muted-foreground mt-0.5">
                PHONE: <span className="text-foreground">{purchase.supplierPhone}</span>
              </p>
            )}
            {meta?.supplierGst && (
              <p className="text-muted-foreground mt-0.5">
                GSTIN: <span className="text-foreground uppercase font-mono">{meta.supplierGst}</span>
              </p>
            )}
            {meta?.supplierDl && (
              <p className="text-muted-foreground mt-0.5">
                DRUG LIC NO: <span className="text-foreground uppercase">{meta.supplierDl}</span>
              </p>
            )}
            {meta?.supplierAddress && (
              <p className="text-muted-foreground mt-0.5">
                ADDRESS: <span className="text-foreground">{meta.supplierAddress}</span>
              </p>
            )}
          </div>
          <div className="sm:w-1/2 sm:border-l border-border sm:pl-4 space-y-1">
            <p className="font-semibold mb-1 uppercase text-xs text-primary">{isReturn ? "OUTWARD LOGISTICS" : "INWARD LOGISTICS"}</p>
            {!isReturn && (
              <p className="text-muted-foreground">
                Payment Method: <span className="uppercase font-semibold text-primary">{purchase.paymentMethod}</span>
              </p>
            )}
            {meta?.transportName && (
              <p className="text-muted-foreground">
                Transport: <span className="text-foreground">{meta.transportName}</span>
              </p>
            )}
            {meta?.lrNumber && (
              <p className="text-muted-foreground">
                LR Number: <span className="text-foreground font-mono">{meta.lrNumber}</span>
              </p>
            )}
            {!isReturn && purchase.paymentMethod === "credit" && meta?.dueDate && (
              <p className="text-muted-foreground font-semibold text-rose-600">
                Payment Due Date: <span>{meta.dueDate}</span>
              </p>
            )}
          </div>
        </div>

        {/* Items table */}
        <div className="mb-6 w-full overflow-x-auto rounded-lg border border-border">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50 text-[10px] tracking-wider uppercase">
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Medicine Name</TableHead>
                <TableHead>Batch No.</TableHead>
                <TableHead>HSN Code</TableHead>
                <TableHead>Expiry</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Free</TableHead>
                <TableHead className="text-right">MRP</TableHead>
                <TableHead className="text-center">GST%</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {purchase.items.map((it, idx) => {
                const lineAmount = it.costPrice * it.qty;
                const isReturned = it.qty < 0 || it.isReturnItem;
                const pps = getPiecesPerStrip(it.pack, (it as any).stockType, it.conversionFactor);
                const isItemTabCap = isRetailer && (pps > 1 || isTabOrCap((it as any).stockType, it.pack, it.name));

                return (
                  <TableRow key={idx} className={`hover:bg-muted/10 ${isReturned ? "bg-amber-500/5 dark:bg-amber-500/10" : ""}`}>
                    <TableCell className="text-center">{idx + 1}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold">{it.name}</span>
                        {isReturned && (
                          <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30">
                            {it.returnBillNumber ? `Return: ${it.returnBillNumber}` : "Purchase Return"}
                          </span>
                        )}
                      </div>
                      {it.pack && (
                        <span className="text-[10px] font-medium text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/20">
                          {it.pack}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono uppercase text-muted-foreground">{String(it.batch || "—").toUpperCase()}</TableCell>
                    <TableCell className="font-mono text-muted-foreground">{it.hsn || "—"}</TableCell>
                    <TableCell className="font-mono text-muted-foreground">{it.expiry ? it.expiry.substring(0, 7) : "—"}</TableCell>
                    <TableCell className={`text-right font-medium ${isReturned ? "text-destructive font-bold" : ""}`}>
                      {isReturned
                        ? Number(it.qty).toFixed(2)
                        : isItemTabCap
                          ? formatStripPcDisplay(it.qty, pps, (it as any).stockType, it.pack, it.name)
                          : `${it.qty} Pcs`}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {it.freeQty
                        ? isItemTabCap
                          ? formatStripPcDisplay(it.freeQty, pps, (it as any).stockType, it.pack, it.name)
                          : `${it.freeQty} Pcs`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">
                      {it.mrp != null ? (
                        <div>
                          <span>₹{(it.mrp || 0).toFixed(2)}</span>
                          {isItemTabCap && (
                            <span className="text-[10px] text-muted-foreground block">
                              (₹{getPerPcPrice(it.mrp, pps).toFixed(2)}/pc)
                            </span>
                          )}
                        </div>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="text-center">{it.taxPercent}%</TableCell>
                    <TableCell className="text-right font-mono">
                      <div>
                        <span>₹{it.costPrice.toFixed(2)}</span>
                        {isItemTabCap && (
                          <span className="text-[10px] text-muted-foreground block">
                            (₹{getPerPcPrice(it.costPrice, pps).toFixed(2)}/pc)
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className={`text-right font-mono font-bold ${isReturned ? "text-destructive" : "text-primary"}`}>
                      ₹{lineAmount.toFixed(2)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Live summary breakdown */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-4">
          <div className="w-full sm:w-[55%] flex flex-col gap-4">
            <div className="p-3 border border-border rounded-lg bg-muted/10 text-xs space-y-1">
              <p>
                <strong className="text-muted-foreground font-medium">Total Items:</strong>{" "}
                {isReturn
                  ? purchase.items.length
                  : purchase.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length}
                {!isReturn && purchase.hasReturns && (
                  <span className="text-amber-600 dark:text-amber-400 font-medium ml-1">
                    (+{purchase.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} returned)
                  </span>
                )}
              </p>
              <p>
                <strong className="text-muted-foreground font-medium">{isReturn ? "Return Qty:" : "Net Qty:"}</strong>{" "}
                {isReturn ? Math.abs(totalQty) : totalQty}{" "}
                {!isReturn && purchase.hasReturns && (
                  <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                    ({purchase.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).reduce((s, it) => s + Number(it.qty || 0), 0)} inward - {Math.abs(purchase.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).reduce((s, it) => s + Number(it.qty || 0), 0))} returned)
                  </span>
                )}
                {totalFree > 0 ? (
                  <span className="text-primary font-medium ml-1">(+{totalFree} Free)</span>
                ) : (
                  ""
                )}
              </p>
            </div>
            <div className="text-xs p-3 bg-primary/5 border border-primary/10 rounded-lg">
              <p className="font-semibold text-primary uppercase mb-1">Amount in Words:</p>
              <p className="font-bold capitalize">{numberToWords(purchase.total)}</p>
            </div>
            {meta?.remarks && (
              <div className="text-xs p-3 border border-border rounded-lg">
                <p className="font-semibold text-muted-foreground mb-1">Remarks:</p>
                <p className="italic">{meta.remarks}</p>
              </div>
            )}
          </div>

          <div className="w-full sm:w-[40%] text-sm">
            <div className="space-y-2 w-full p-4 border border-border rounded-lg bg-muted/10">
              {purchase.hasReturns && purchase.returnedSubtotal ? (
                <>
                  <div className="flex justify-between text-muted-foreground text-xs">
                    <span>Original Gross</span>
                    <span className="font-mono text-foreground">
                      {formatMoney((purchase.originalSubtotal ?? purchase.subtotal) + (purchase.discount || 0))}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium text-xs">
                    <span>Purchase Return {purchase.returns?.length ? `(${purchase.returns.map((r: any) => r.number).join(", ")})` : ""}</span>
                    <span className="font-mono">{formatMoney(purchase.returnedSubtotal)}</span>
                  </div>
                </>
              ) : null}
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Taxable Amount</span>
                <span className="font-mono text-foreground">{formatMoney(purchase.subtotal)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>CGST</span>
                <span className="font-mono text-foreground">{formatMoney(cgst)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground text-xs pb-2 border-b">
                <span>SGST</span>
                <span className="font-mono text-foreground">{formatMoney(sgst)}</span>
              </div>
              {purchase.discount > 0 && (
                <div className="flex justify-between text-success text-xs">
                  <span>Discount</span>
                  <span className="font-mono">-{formatMoney(purchase.discount)}</span>
                </div>
              )}
              {!isReturn && Math.abs(roundOff) >= 0.005 && (
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Round Off</span>
                  <span className="font-mono">
                    {roundOff > 0 ? "+" : ""}
                    {roundOff.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2 text-xl font-bold uppercase tracking-wide text-primary">
                <span>{isReturn ? "Net Return" : "Net Inward"}</span>
                <span className="font-mono">{formatMoney(purchase.total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
