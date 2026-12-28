import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Search, TrendingDown, TrendingUp, Wallet, X } from "lucide-react";
import { billsStore, purchasesStore, type Bill, type Purchase } from "@/lib/storage";
import { usePersistentSearch } from "@/lib/use-persistent-search";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/auth-context";
import { TableSkeleton } from "@/components/loading-skeleton";
import { cn } from "@/lib/utils";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

type Range = "today" | "yesterday" | "7d" | "30d" | "custom" | "all";
type LedgerSearch = { range?: Range; from?: string; to?: string };

export const Route = createFileRoute("/_app/ledger")({
  validateSearch: (search: Record<string, unknown>): LedgerSearch => {
    const valid: Range[] = ["today", "yesterday", "7d", "30d", "custom", "all"];
    const r = search.range as string | undefined;
    return {
      range: valid.includes(r as Range) ? (r as Range) : undefined,
      from: typeof search.from === "string" ? search.from : undefined,
      to: typeof search.to === "string" ? search.to : undefined,
    };
  },
  component: LedgerPage,
});

function formatMoney(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
}

function formatMoneyPdf(n: number) {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function rangeBounds(range: Range, from?: string, to?: string): { start: Date; end: Date } {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  switch (range) {
    case "today":
      break;
    case "yesterday":
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
      break;
    case "7d":
      start.setDate(start.getDate() - 6);
      break;
    case "30d":
      start.setDate(start.getDate() - 29);
      break;
    case "custom": {
      const s = from ? new Date(from) : new Date(0);
      const e = to ? new Date(to) : new Date();
      s.setHours(0, 0, 0, 0);
      e.setHours(23, 59, 59, 999);
      return { start: s, end: e };
    }
    case "all":
    default:
      return { start: new Date(0), end };
  }
  return { start, end };
}

type LedgerEntry = {
  id: string;
  date: string;
  type: "sale" | "purchase";
  number: string;
  partyName: string;
  paymentMethod: string;
  items: { name: string; qty: number }[];
  itemsSummary: string;
  total: number;
  subtotal: number;
  tax: number;
  discount: number;
};

function LedgerPage() {
  const { session } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const range: Range = search.range ?? "30d";
  const [loading, setLoading] = useState(true);
  const [bills, setBills] = useState<Bill[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [filterType, setFilterType] = useState<"all" | "sale" | "purchase">("all");
  const [searchQuery, setSearchQuery, clearSearchQuery] = usePersistentSearch("medistock_search_ledger", "");
  const [focusedIdx, setFocusedIdx] = useState(0);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    Promise.all([billsStore.list(), purchasesStore.list()])
      .then(([b, p]) => {
        if (!cancelled) {
          setBills(b);
          setPurchases(p);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBills([]);
          setPurchases([]);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const { start, end } = useMemo(
    () => rangeBounds(range, search.from, search.to),
    [range, search.from, search.to],
  );

  const ledgerEntries = useMemo(() => {
    const list: LedgerEntry[] = [];

    bills.forEach((b) => {
      if (b.status === "deleted" || b.status === "rejected") return;
      list.push({
        id: b.id,
        date: b.createdAt,
        type: "sale",
        number: b.number,
        partyName: b.customerName || "Walk-in Customer",
        paymentMethod: b.paymentMethod,
        items: b.items.map((it) => ({ name: it.name, qty: it.qty })),
        itemsSummary: b.items.map((it) => `${it.name} (x${it.qty})`).join(", "),
        total: b.total,
        subtotal: b.subtotal,
        tax: b.tax,
        discount: b.discount || 0,
      });
    });

    purchases.forEach((p) => {
      list.push({
        id: p.id,
        date: p.createdAt,
        type: "purchase",
        number: p.number,
        partyName: p.supplierName || "Direct Supplier",
        paymentMethod: p.paymentMethod,
        items: p.items.map((it) => ({ name: it.name, qty: it.qty })),
        itemsSummary: p.items.map((it) => `${it.name} (x${it.qty})`).join(", "),
        total: p.total,
        subtotal: p.subtotal,
        tax: p.tax,
        discount: p.discount || 0,
      });
    });

    let filtered = list.filter((e) => {
      const time = new Date(e.date).getTime();
      return time >= start.getTime() && time <= end.getTime();
    });

    if (filterType !== "all") {
      filtered = filtered.filter((e) => e.type === filterType);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (e) =>
          e.number.toLowerCase().includes(q) ||
          e.partyName.toLowerCase().includes(q) ||
          e.itemsSummary.toLowerCase().includes(q),
      );
    }

    return filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [bills, purchases, start, end, filterType, searchQuery]);

  const stats = useMemo(() => {
    let salesTotal = 0;
    let purchasesTotal = 0;
    let salesCount = 0;
    let purchasesCount = 0;

    ledgerEntries.forEach((e) => {
      if (e.type === "sale") {
        salesTotal += e.total;
        salesCount++;
      } else {
        purchasesTotal += e.total;
        purchasesCount++;
      }
    });

    return {
      salesTotal,
      purchasesTotal,
      salesCount,
      purchasesCount,
      netFlow: salesTotal - purchasesTotal,
    };
  }, [ledgerEntries]);

  useEffect(() => {
    if (focusedIdx >= ledgerEntries.length) setFocusedIdx(0);
  }, [ledgerEntries.length, focusedIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      const isSearchBox = tgt === searchInputRef.current;
      const isOtherInput =
        tgt &&
        (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable) &&
        !isSearchBox;

      if (isOtherInput) return;
      if (ledgerEntries.length === 0) return;

      if (e.key === "ArrowDown" || (!isSearchBox && e.key === "j")) {
        e.preventDefault();
        setFocusedIdx((i) => {
          const next = Math.min(ledgerEntries.length - 1, i + 1);
          if (!isSearchBox) rowRefs.current[next]?.focus();
          rowRefs.current[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return next;
        });
      } else if (e.key === "ArrowUp" || (!isSearchBox && e.key === "k")) {
        e.preventDefault();
        setFocusedIdx((i) => {
          const next = Math.max(0, i - 1);
          if (!isSearchBox) rowRefs.current[next]?.focus();
          rowRefs.current[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ledgerEntries, focusedIdx]);

  const handleRangeChange = (r: Range) => {
    if (r === "custom") {
      navigate({ search: { range: r, from: search.from || "", to: search.to || "" } });
    } else {
      navigate({ search: { range: r } });
    }
  };

  const handleCustomDateChange = (field: "from" | "to", val: string) => {
    navigate({
      search: {
        ...search,
        range: "custom",
        [field]: val || undefined,
      },
    });
  };

  const handleDownloadPdf = async () => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const left = 20;
    const right = pageWidth - 20;

    const pharmacyName = session?.pharmacyName || "MediStock Pharmacy";
    const pharmacyPhone = session?.pharmacyPhone || "";
    const pharmacyAddress = session?.pharmacyAddress || "";
    const gstNumber = session?.gstNumber || "";
    const drugLicNo = session?.drugLicNo || "";
    const billColor = session?.billColor || "#1a9890";

    const hexToRgb = (hex: string): [number, number, number] => {
      const cleanHex = hex.replace("#", "");
      const num = parseInt(cleanHex, 16);
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    };

    const primaryRgb = hexToRgb(billColor);

    // 1. Header Logo & Details
    let currentY = 40;

    const iconSize = 46;
    doc.setFillColor(...primaryRgb);
    doc.roundedRect(left, currentY, iconSize, iconSize, 6, 6, "F");

    // Draw the Pill logo as PNG via SVG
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

    doc.addImage(pillBase64, "PNG", left + 8, currentY + 8, 30, 30);

    let headerLeftX = left + iconSize + 12;

    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text(pharmacyName.toUpperCase(), headerLeftX, currentY + 16);

    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    let addrLines = pharmacyAddress ? doc.splitTextToSize(pharmacyAddress, 220) : [];
    if (addrLines.length > 0) {
      doc.text(addrLines, headerLeftX, currentY + 30);
    }

    let headerBottomY = currentY + 30 + addrLines.length * 12;
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");

    if (pharmacyPhone) {
      doc.text(`Phone: ${pharmacyPhone}`, headerLeftX, headerBottomY);
      headerBottomY += 12;
    }
    if (gstNumber) {
      doc.text(`GSTIN: ${gstNumber.toUpperCase()}`, headerLeftX, headerBottomY);
      headerBottomY += 12;
    }
    if (drugLicNo) {
      doc.text(`D.L.No.: ${drugLicNo.toUpperCase()}`, headerLeftX, headerBottomY);
      headerBottomY += 12;
    }

    // Right Side Header
    let rightY = currentY;
    doc.setTextColor(...primaryRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("LEDGER REPORT", right, rightY + 12, { align: "right" });

    rightY += 30;
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.text("Period:", right - 220, rightY);
    doc.setTextColor(35, 35, 35);
    doc.setFont("helvetica", "bold");
    doc.text(
      `${start.toLocaleDateString("en-IN")} to ${end.toLocaleDateString("en-IN")}`,
      right,
      rightY,
      { align: "right" }
    );

    rightY += 14;
    doc.setTextColor(110, 110, 110);
    doc.setFont("helvetica", "normal");
    doc.text("Generated:", right - 220, rightY);
    doc.setTextColor(35, 35, 35);
    doc.text(
      `${new Date().toLocaleDateString("en-IN")} ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`,
      right,
      rightY,
      { align: "right" }
    );

    let y = Math.max(headerBottomY - 12, rightY) + 12;
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(1.5);
    doc.line(left, y, right, y);

    // 2. Stats boxes (Three modern side-by-side cards)
    y += 16;
    const statsBoxTop = y;
    const statsBoxHeight = 46;
    const totalWidth = pageWidth - left * 2;
    const cardGap = 12;
    const cardWidth = (totalWidth - cardGap * 2) / 3;

    // Card 1: TOTAL SALES
    const card1Left = left;
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(187, 247, 208);
    doc.setLineWidth(0.75);
    doc.roundedRect(card1Left, statsBoxTop, cardWidth, statsBoxHeight, 6, 6, "FD");

    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(71, 85, 105); // Slate-600
    doc.text("TOTAL SALES", card1Left + 14, statsBoxTop + 16);

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(21, 128, 61); // Emerald-700
    doc.text(formatMoneyPdf(stats.salesTotal), card1Left + 14, statsBoxTop + 33);

    // Card 2: TOTAL PURCHASES
    const card2Left = left + cardWidth + cardGap;
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(254, 205, 211);
    doc.setLineWidth(0.75);
    doc.roundedRect(card2Left, statsBoxTop, cardWidth, statsBoxHeight, 6, 6, "FD");

    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(71, 85, 105); // Slate-600
    doc.text("TOTAL PURCHASES", card2Left + 14, statsBoxTop + 16);

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(190, 24, 74); // Rose-700
    doc.text(formatMoneyPdf(stats.purchasesTotal), card2Left + 14, statsBoxTop + 33);

    // Card 3: NET CASH FLOW
    const card3Left = left + (cardWidth + cardGap) * 2;
    const isNetPositive = stats.netFlow >= 0;
    
    if (isNetPositive) {
      doc.setFillColor(240, 253, 244);
      doc.setDrawColor(187, 247, 208);
    } else {
      doc.setFillColor(255, 241, 242);
      doc.setDrawColor(254, 205, 211);
    }
    doc.setLineWidth(0.75);
    doc.roundedRect(card3Left, statsBoxTop, cardWidth, statsBoxHeight, 6, 6, "FD");

    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(71, 85, 105); // Slate-600
    doc.text("NET CASH FLOW", card3Left + 14, statsBoxTop + 16);

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(isNetPositive ? 21 : 190, isNetPositive ? 128 : 24, isNetPositive ? 61 : 74);
    doc.text(formatMoneyPdf(stats.netFlow), card3Left + 14, statsBoxTop + 33);

    y += statsBoxHeight + 16;

    // 3. Transactions Table
    autoTable(doc, {
      startY: y,
      head: [
        ["Date", "Ref #", "Type", "Party Name", "Items Summary", "Debit (Out)", "Credit (In)"],
      ],
      body: ledgerEntries.map((e) => [
        new Date(e.date).toLocaleDateString("en-IN"),
        e.number,
        e.type === "sale" ? "Sale" : "Purchase",
        e.partyName,
        e.items.map((it) => `${it.name} (x${it.qty})`).join("\n"),
        e.type === "purchase" ? e.total.toFixed(2) : "—",
        e.type === "sale" ? e.total.toFixed(2) : "—",
      ]),
      styles: {
        fontSize: 7.5,
        cellPadding: 5,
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
        0: { cellWidth: 55, halign: "center" },
        1: { cellWidth: 55, halign: "center" },
        2: { cellWidth: 45, halign: "center" },
        3: { cellWidth: 95, halign: "left" },
        4: { halign: "left" },
        5: { halign: "right", cellWidth: 60, textColor: [225, 29, 72] },
        6: { halign: "right", cellWidth: 60, textColor: primaryRgb, fontStyle: "bold" },
      },
      margin: { left, right: 20 },
      theme: "grid",
    });

    doc.save(`ledger_report_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Ledger</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track all inward purchase invoices and outward sale entries.
          </p>
        </div>
        <Button onClick={handleDownloadPdf} disabled={ledgerEntries.length === 0} className="shadow-soft bg-primary hover:bg-primary/90 text-primary-foreground">
          <Download className="w-4 h-4 mr-2" /> Download PDF Ledger
        </Button>
      </div>

      <Card className="shadow-soft border">
        <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Date Range</Label>
            <div className="flex flex-wrap gap-1.5">
              {(["today", "yesterday", "7d", "30d", "all", "custom"] as Range[]).map((r) => (
                <Button
                  key={r}
                  variant={range === r ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleRangeChange(r)}
                  className="capitalize"
                >
                  {r === "7d" ? "7 Days" : r === "30d" ? "30 Days" : r}
                </Button>
              ))}
            </div>
          </div>

          {range === "custom" && (
            <div className="flex gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="from-date" className="text-xs">From</Label>
                <Input
                  id="from-date"
                  type="date"
                  value={search.from || ""}
                  onChange={(e) => handleCustomDateChange("from", e.target.value)}
                />
              </div>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="to-date" className="text-xs">To</Label>
                <Input
                  id="to-date"
                  type="date"
                  value={search.to || ""}
                  onChange={(e) => handleCustomDateChange("to", e.target.value)}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="shadow-soft border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Total Sales (+)</CardTitle>
            <TrendingUp className="h-5 w-5 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">{formatMoney(stats.salesTotal)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Registered across {stats.salesCount} sale bills
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-soft border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Total Purchases (-)</CardTitle>
            <TrendingDown className="h-5 w-5 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-600">{formatMoney(stats.purchasesTotal)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Registered across {stats.purchasesCount} purchase orders
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-soft border bg-slate-50/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Net Ledger Flow</CardTitle>
            <Wallet className="h-5 w-5 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${stats.netFlow >= 0 ? "text-indigo-600" : "text-rose-600"}`}>
              {formatMoney(stats.netFlow)}
            </div>
            <p className="text-xs text-muted-foreground mt-1 font-medium">
              {stats.netFlow >= 0 ? "Surplus Cash Flow" : "Deficit / Net Investment"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-soft border">
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row gap-4 justify-between items-center mb-6">
            <div className="flex bg-slate-100 p-1 rounded-lg w-full sm:w-auto">
              {(["all", "sale", "purchase"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setFilterType(t)}
                  className={`flex-1 sm:flex-none px-4 py-1.5 text-xs font-semibold rounded-md transition-all uppercase tracking-wider ${
                    filterType === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {t === "all" ? "All Entries" : t === "sale" ? "Sales" : "Purchases"}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                placeholder="Search ref #, party or item..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-8 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={clearSearchQuery}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={5} cols={7} />
          ) : ledgerEntries.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              No ledger transactions found matching the filters.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Ref #</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Party Name</TableHead>
                    <TableHead className="max-w-xs">Items Summary</TableHead>
                    <TableHead className="text-right">Out (Debit)</TableHead>
                    <TableHead className="text-right">In (Credit)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledgerEntries.map((e, idx) => (
                    <TableRow
                      key={e.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      tabIndex={0}
                      onFocus={() => setFocusedIdx(idx)}
                      className={cn(
                        "transition-colors border-l-4 outline-none",
                        idx === focusedIdx
                          ? "bg-primary/15 dark:bg-primary/25 border-l-primary ring-1 ring-primary/30 font-medium"
                          : "hover:bg-slate-50/50 border-l-transparent",
                      )}
                    >
                      <TableCell className="font-medium">
                        {new Date(e.date).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{e.number}</TableCell>
                      <TableCell>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                          e.type === "sale" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                        }`}>
                          {e.type === "sale" ? "Sale" : "Purchase"}
                        </span>
                      </TableCell>
                      <TableCell className="font-medium text-slate-700">{e.partyName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-xs truncate" title={e.itemsSummary}>
                        {e.itemsSummary}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium text-rose-600">
                        {e.type === "purchase" ? formatMoney(e.total) : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium text-emerald-600">
                        {e.type === "sale" ? formatMoney(e.total) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
