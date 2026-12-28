import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Download,
  Eye,
  ReceiptText,
  Search,
  Smartphone,
  CreditCard,
  Plus,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  FileText,
  Trash2,
  ArrowRight,
  Package,
  UserRound,
  X,
  Pencil,
  History,
} from "lucide-react";
import { billsStore, type Bill } from "@/lib/storage";
import { useAuth } from "@/lib/auth-context";
import { useCart, type DraftBill } from "@/lib/cart-context";
import { usePersistentSearch } from "@/lib/use-persistent-search";
import { DraftBillsDialog } from "@/components/draft-bills-dialog";
import { SaleVoucherView } from "@/components/sale-voucher-view";
import { BillVersionHistoryModal } from "@/components/bill-version-history-modal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { downloadBillPdf } from "@/lib/bill-pdf";
import { toast } from "sonner";
import { TableSkeleton } from "@/components/loading-skeleton";
import { cn } from "@/lib/utils";

type FilterRange = "all" | "day" | "month" | "year" | "custom";
type PayFilter = "all" | "cash" | "online" | "credit";
type StatusTab = "all" | "pending" | "completed" | "drafts" | "returns" | "deleted";
type BillsSearch = { range?: FilterRange; from?: string; to?: string; pay?: PayFilter; status?: StatusTab; q?: string };

export const Route = createFileRoute("/_app/bills/")({
  validateSearch: (search: Record<string, unknown>): BillsSearch => {
    const r = search.range as string | undefined;
    const valid: FilterRange[] = ["all", "day", "month", "year", "custom"];
    const p = search.pay as string | undefined;
    const validPay: PayFilter[] = ["all", "cash", "online", "credit"];
    const s = search.status as string | undefined;
    const validStatus: StatusTab[] = ["all", "pending", "completed", "drafts", "returns", "deleted"];
    return {
      range: valid.includes(r as FilterRange) ? (r as FilterRange) : undefined,
      from: typeof search.from === "string" ? search.from : undefined,
      to: typeof search.to === "string" ? search.to : undefined,
      pay: validPay.includes(p as PayFilter) ? (p as PayFilter) : undefined,
      status: validStatus.includes(s as StatusTab) ? (s as StatusTab) : undefined,
      q: typeof search.q === "string" ? search.q : undefined,
    };
  },
  component: BillsPage,
});

const LAST_FOCUSED_BILL_KEY = "medistock_bills_last_focused_id";

function formatMoney(n: number) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(n);
}

function BillsPage() {
  const { session } = useAuth();
  const cart = useCart();
  const search = Route.useSearch();
  const [bills, setBills] = useState<Bill[]>([]);
  const [query, setQuery, clearQuery] = usePersistentSearch("medistock_search_bills", search.q || "");
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const navigate = Route.useNavigate();
  const routerNavigate = useNavigate();
  const range: FilterRange = search.range ?? "all";
  const pay: PayFilter = search.pay ?? "all";
  const statusTab: StatusTab = search.status ?? "all";
  const [focusedIdx, setFocusedIdx] = useState(0);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const restoredFocusRef = useRef(false);

  const [selectedVoucherBill, setSelectedVoucherBill] = useState<Bill | null>(null);
  const selectedVoucherIdRef = useRef<string | null>(null);
  const [historyBill, setHistoryBill] = useState<Bill | null>(null);

  const handleEditBill = (b: Bill, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (b.number.startsWith("SR-")) {
      toast.error("Sale Return vouchers cannot be edited.");
      return;
    }
    if (b.status === "deleted") {
      toast.error("Deleted bills are locked and cannot be edited.");
      return;
    }
    if (b.status === "rejected") {
      toast.error("Rejected bills cannot be edited.");
      return;
    }
    void routerNavigate({ to: "/cart", search: { editId: b.id } });
  };

  const openBillDetails = (b: Bill, idx?: number) => {
    try {
      sessionStorage.setItem(LAST_FOCUSED_BILL_KEY, b.id);
    } catch {
      // ignore storage errors
    }
    if (typeof idx === "number") {
      setFocusedIdx(idx);
    }
    selectedVoucherIdRef.current = b.id;
    setSelectedVoucherBill(b);
    billsStore
      .get(b.id)
      .then((fresh) => {
        if (fresh && selectedVoucherIdRef.current === b.id) {
          setSelectedVoucherBill(fresh);
        }
      })
      .catch(() => {
        // Keep displaying the list row bill copy if refresh fails
      });
  };

  const closeBillDetails = () => {
    const idxToFocus = focusedIdx;
    selectedVoucherIdRef.current = null;
    setSelectedVoucherBill(null);
    requestAnimationFrame(() => {
      rowRefs.current[idxToFocus]?.focus();
    });
  };

  // Delete Bill Dialog State (Soft-delete + restore inventory & stock value)
  const [deleteTargetBill, setDeleteTargetBill] = useState<Bill | null>(null);
  const [deletingBill, setDeletingBill] = useState(false);

  const handleRequestDeleteBill = (b: Bill, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (b.status === "deleted") {
      toast.error("This bill is already deleted.");
      return;
    }
    if (b.number.startsWith("SR-")) {
      toast.error("Sale Return vouchers cannot be deleted.");
      return;
    }
    if (b.hasReturns) {
      toast.error("Cannot delete a bill that has linked Sale Return voucher(s).");
      return;
    }
    setDeleteTargetBill(b);
  };

  const handleConfirmDeleteBill = async () => {
    if (!deleteTargetBill) return;
    setDeletingBill(true);
    try {
      await billsStore.delete(deleteTargetBill.id);
      toast.success(`Bill ${deleteTargetBill.number} deleted`, {
        description:
          deleteTargetBill.status === "pending" || deleteTargetBill.status === "rejected"
            ? "Bill locked as deleted in Bill Book."
            : "Inventory quantities & stock value restored; tax & profit updated.",
      });
      setDeleteTargetBill(null);
      loadBills();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete bill");
    } finally {
      setDeletingBill(false);
    }
  };

  const handleProcessDraft = (d: DraftBill, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    cart.loadDraft(d.id);
    toast.success("Draft loaded into active bill", {
      description: "You can edit items or proceed to generate the bill.",
    });
    routerNavigate({ to: "/cart" });
  };

  const handleDeleteDraft = (d: DraftBill, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    if (!confirm(`Are you sure you want to delete draft "${d.name}"?`)) return;
    cart.deleteDraft(d.id);
    toast.success("Draft bill deleted", {
      description: "Reserved stock has been unlocked.",
    });
  };

  const loadBills = () => {
    setLoading(true);
    billsStore
      .list()
      .then((b) => {
        setBills(b);
        setLoading(false);
      })
      .catch(() => {
        setBills([]);
        setLoading(false);
      });
  };

  useEffect(() => {
    loadBills();
  }, []);

  useEffect(() => {
    if (statusTab === "drafts") {
      cart.refreshDrafts();
    }
  }, [statusTab]);

  const handleApproveBill = async (b: Bill, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setActionLoading(b.id);
    try {
      await billsStore.approve(b.id);
      toast.success(`Bill ${b.number} approved! Stock decremented and registered.`);
      loadBills();
    } catch (err: any) {
      toast.error(err.message || "Failed to approve bill");
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectBill = async (b: Bill, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!confirm(`Are you sure you want to reject bill ${b.number}?`)) return;
    setActionLoading(b.id);
    try {
      await billsStore.reject(b.id);
      toast.success(`Bill ${b.number} rejected.`);
      loadBills();
    } catch (err: any) {
      toast.error(err.message || "Failed to reject bill");
    } finally {
      setActionLoading(null);
    }
  };


  const setRange = (r: FilterRange) => {
    navigate({
      search: (prev: BillsSearch) => ({ ...prev, range: r === "all" ? undefined : r }),
      replace: true,
    });
  };

  const setFrom = (v: string) =>
    navigate({
      search: (prev: BillsSearch) => ({ ...prev, range: "custom", from: v || undefined }),
      replace: true,
    });
  const setTo = (v: string) =>
    navigate({
      search: (prev: BillsSearch) => ({ ...prev, range: "custom", to: v || undefined }),
      replace: true,
    });

  const setStatus = (s: StatusTab) => {
    navigate({
      search: (prev: BillsSearch) => ({ ...prev, status: s === "all" ? undefined : s }),
      replace: true,
    });
  };

  const pendingCount = useMemo(() => bills.filter((b) => b.status === "pending").length, [bills]);
  const deletedCount = useMemo(() => bills.filter((b) => b.status === "deleted").length, [bills]);

  const filtered = useMemo(() => {
    const now = new Date();
    let from: Date | null = null;
    let to: Date | null = null;
    if (range === "day") {
      from = new Date(now);
      from.setHours(0, 0, 0, 0);
    } else if (range === "month") {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (range === "year") {
      from = new Date(now.getFullYear(), 0, 1);
    } else if (range === "custom") {
      if (search.from) from = new Date(search.from);
      if (search.to) {
        to = new Date(search.to);
        to.setHours(23, 59, 59, 999);
      }
    }

    return bills.filter((b) => {
      // Status tab filter
      if (statusTab === "pending" && b.status !== "pending") return false;
      if (statusTab === "completed" && (b.status === "pending" || b.status === "rejected" || b.status === "deleted" || b.number.startsWith("SR-"))) return false;
      if (statusTab === "returns" && (!b.number.startsWith("SR-") || b.status === "deleted")) return false;
      if (statusTab === "deleted" && b.status !== "deleted") return false;

      const t = new Date(b.createdAt).getTime();
      if (from && t < from.getTime()) return false;
      if (to && t > to.getTime()) return false;
      if (pay !== "all" && b.paymentMethod !== pay) return false;
      const q = query.toLowerCase();
      if (
        q &&
        !b.number.toLowerCase().includes(q) &&
        !(b.customerName ?? "").toLowerCase().includes(q) &&
        !(b.customerPhone ?? "").toLowerCase().includes(q) &&
        !(b.cashier ?? "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [bills, range, search.from, search.to, query, pay, statusTab]);

  const filteredDrafts = useMemo(() => {
    return cart.drafts.filter((d) => {
      const q = query.toLowerCase();
      if (
        q &&
        !d.name.toLowerCase().includes(q) &&
        !(d.customer?.name ?? "").toLowerCase().includes(q) &&
        !(d.customer?.phone ?? "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [cart.drafts, query]);

  const includedForTotals = useMemo(() => {
    const invBills = filtered.filter(
      (b) => !b.number.startsWith("SR-") && b.status !== "rejected" && b.status !== "deleted",
    );
    return filtered.filter((b) => {
      if (b.status === "rejected" || b.status === "deleted") return false;
      if (statusTab !== "returns" && b.number.startsWith("SR-")) {
        const notes = b.customerNotes || "";
        const parentInFiltered = invBills.some(
          (inv) => notes.includes(inv.number) || notes.includes(inv.id),
        );
        if (parentInFiltered) return false;
      }
      return true;
    });
  }, [filtered, statusTab]);

  const totalForRange = includedForTotals.reduce((s, b) => s + b.total, 0);
  const cashTotal = includedForTotals
    .filter((b) => b.paymentMethod === "cash")
    .reduce((s, b) => s + b.total, 0);
  const onlineTotal = includedForTotals
    .filter((b) => b.paymentMethod === "online")
    .reduce((s, b) => s + b.total, 0);
  const creditTotal = includedForTotals
    .filter((b) => b.paymentMethod === "credit")
    .reduce((s, b) => s + b.total, 0);

  const setPay = (p: PayFilter) => {
    navigate({
      search: (prev: BillsSearch) => ({ ...prev, pay: p === "all" ? undefined : p }),
      replace: true,
    });
  };

  const handleDownload = async (b: Bill, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const fresh = (await billsStore.get(b.id)) ?? b;
      await downloadBillPdf(fresh, {
        pharmacyName: fresh.pharmacyName || session?.pharmacyName,
        pharmacyPhone: fresh.pharmacyPhone || session?.pharmacyPhone,
        pharmacyAddress: fresh.pharmacyAddress || session?.pharmacyAddress,
        gstNumber: fresh.pharmacyGstNumber || session?.gstNumber,
        drugLicNo: fresh.pharmacyDrugLicNo || session?.drugLicNo,
        billColor: session?.billColor,
        signature: session?.signature,
      });
    } catch {
      await downloadBillPdf(b, {
        pharmacyName: b.pharmacyName || session?.pharmacyName,
        pharmacyPhone: b.pharmacyPhone || session?.pharmacyPhone,
        pharmacyAddress: b.pharmacyAddress || session?.pharmacyAddress,
        gstNumber: b.pharmacyGstNumber || session?.gstNumber,
        drugLicNo: b.pharmacyDrugLicNo || session?.drugLicNo,
        billColor: session?.billColor,
        signature: session?.signature,
      });
      toast.error("Could not refresh, downloaded cached copy");
    }
  };

  // Restore last focused bill when returning (e.g. via Esc) & keep focusedIdx in bounds
  useEffect(() => {
    if (filtered.length === 0) return;
    if (!restoredFocusRef.current) {
      restoredFocusRef.current = true;
      try {
        const savedId = sessionStorage.getItem(LAST_FOCUSED_BILL_KEY);
        if (savedId) {
          const targetIdx = filtered.findIndex((b) => b.id === savedId);
          if (targetIdx >= 0) {
            setFocusedIdx(targetIdx);
            requestAnimationFrame(() => {
              rowRefs.current[targetIdx]?.scrollIntoView({ block: "nearest" });
              rowRefs.current[targetIdx]?.focus();
            });
            return;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    if (focusedIdx >= filtered.length) setFocusedIdx(0);
  }, [filtered, focusedIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      const isSearchBox = tgt === searchInputRef.current;
      const isOtherField =
        tgt &&
        (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable) &&
        !isSearchBox;

      if (isOtherField || Boolean(deleteTargetBill) || Boolean(selectedVoucherBill) || Boolean(historyBill)) {
        return;
      }
      if (filtered.length === 0) return;

      if (e.key === "ArrowDown" || (!isSearchBox && e.key === "j")) {
        e.preventDefault();
        setFocusedIdx((i) => {
          const next = Math.min(filtered.length - 1, i + 1);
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
      } else if (e.key === "Enter") {
        const b = filtered[focusedIdx];
        if (b) {
          e.preventDefault();
          openBillDetails(b, focusedIdx);
        }
      } else if (!isSearchBox && (e.key === "d" || e.key === "D")) {
        const b = filtered[focusedIdx];
        if (b && b.status !== "deleted") {
          e.preventDefault();
          void handleDownload(b, { preventDefault() {}, stopPropagation() {} } as React.MouseEvent);
        }
      } else if (!isSearchBox && e.key === "F3" && !session?.isEmployee) {
        const b = filtered[focusedIdx];
        if (b && !b.number.startsWith("SR-") && b.status !== "rejected" && b.status !== "deleted") {
          e.preventDefault();
          handleEditBill(b);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, focusedIdx, routerNavigate, deleteTargetBill, selectedVoucherBill, historyBill, session?.isEmployee]);

  if (loading && bills.length === 0) return <TableSkeleton cols={7} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">
            {session?.isEmployee ? "My Bills & Sales" : "Sales & Bills"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {session?.isEmployee
              ? "All sales bills generated by you. Track live approval status (Pending, Approved, or Rejected)."
              : "All customer invoices and sale returns generated in your pharmacy."}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1 hidden md:block">
            Tip: use <kbd className="px-1 rounded border bg-muted">↑</kbd>
            <kbd className="px-1 rounded border bg-muted ml-1">↓</kbd> to move,
            <kbd className="px-1 rounded border bg-muted ml-1">Enter</kbd> to open,
            {!session?.isEmployee && (
              <>
                <kbd className="px-1 rounded border bg-muted ml-1">F3</kbd> to edit,
              </>
            )}
            <kbd className="px-1 rounded border bg-muted ml-1">D</kbd> to download PDF.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="relative w-full md:w-72">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              placeholder="Search by invoice or customer…"
              className="pl-9 pr-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                onClick={clearQuery}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <Card className="shadow-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Tabs
          value={statusTab}
          onValueChange={(v) => setStatus(v as StatusTab)}
          className="w-full sm:w-auto"
        >
          <TabsList className="flex flex-wrap h-auto">
            <TabsTrigger value="all">All Bills</TabsTrigger>
            <TabsTrigger value="pending" className="relative flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              <span>Pending Approval</span>
              {pendingCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  {pendingCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="completed">
              {session?.isEmployee ? "Approved / Completed" : "Completed Sales"}
            </TabsTrigger>
            <TabsTrigger value="drafts" className="relative flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-amber-500" />
              <span>Draft Bills</span>
              {cart.drafts.length > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  {cart.drafts.length}
                </span>
              )}
            </TabsTrigger>
            {!session?.isEmployee && <TabsTrigger value="returns">Sale Returns</TabsTrigger>}
            <TabsTrigger value="deleted" className="relative flex items-center gap-1.5">
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              <span>Deleted</span>
              {deletedCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                  {deletedCount}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </Card>

      <Card className="shadow-soft p-4 flex flex-col lg:flex-row lg:items-end gap-4">
        <Tabs
          value={range}
          onValueChange={(v) => setRange(v as FilterRange)}
          className="w-full lg:w-auto"
        >
          <TabsList className="flex flex-wrap h-auto">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="day">Today</TabsTrigger>
            <TabsTrigger value="month">This month</TabsTrigger>
            <TabsTrigger value="year">This year</TabsTrigger>
            <TabsTrigger value="custom">Custom</TabsTrigger>
          </TabsList>
        </Tabs>
        {range === "custom" && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">From</Label>
              <Input
                type="date"
                value={search.from ?? ""}
                onChange={(e) => setFrom(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">To</Label>
              <Input
                type="date"
                value={search.to ?? ""}
                onChange={(e) => setTo(e.target.value)}
                className="w-40"
              />
            </div>
          </div>
        )}
        <div className="lg:ml-auto text-left lg:text-right">
          <div className="text-xs text-muted-foreground">
            {filtered.length} bill{filtered.length === 1 ? "" : "s"}
          </div>
          <div className="text-lg font-semibold tabular-nums">{formatMoney(totalForRange)}</div>
        </div>
      </Card>

      <Card className="shadow-soft p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <Tabs
          value={pay}
          onValueChange={(v) => setPay(v as PayFilter)}
          className="w-full sm:w-auto"
        >
          <TabsList className="flex flex-wrap h-auto">
            <TabsTrigger value="all">All payments</TabsTrigger>
            <TabsTrigger value="cash">
              <Banknote className="h-3.5 w-3.5" /> Cash
            </TabsTrigger>
            <TabsTrigger value="online">
              <Smartphone className="h-3.5 w-3.5" /> Online
            </TabsTrigger>
            <TabsTrigger value="credit">
              <CreditCard className="h-3.5 w-3.5" /> Credit
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="sm:ml-auto flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success/15 text-success font-medium">
            <Banknote className="h-3.5 w-3.5" /> Cash {formatMoney(cashTotal)}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-medium">
            <Smartphone className="h-3.5 w-3.5" /> Online {formatMoney(onlineTotal)}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-destructive/10 text-destructive font-medium">
            <CreditCard className="h-3.5 w-3.5" /> Credit {formatMoney(creditTotal)}
          </span>
        </div>
      </Card>

      {/* Mobile: card list */}
      <div className="space-y-3 md:hidden">
        {statusTab === "drafts" ? (
          filteredDrafts.length === 0 ? (
            <Card className="shadow-soft p-10 text-center text-muted-foreground">
              <FileText className="h-8 w-8 mx-auto mb-2 opacity-50 text-amber-500" />
              No draft bills found.
            </Card>
          ) : (
            filteredDrafts.map((d) => (
              <Card
                key={d.id}
                className="shadow-soft p-4 border-l-4 border-l-amber-500 bg-amber-500/5 transition-smooth"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-foreground">{d.name}</span>
                      <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                        Draft
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {new Date(d.updatedAt || d.createdAt).toLocaleString()}
                    </div>
                    <div className="text-sm mt-1 truncate font-medium">
                      {d.customer?.name ? `${d.customer.name} (${d.customer.phone || "No phone"})` : "Walk-in"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-semibold tabular-nums text-foreground">
                      {formatMoney(d.total)}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {d.items.length} item{d.items.length === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                    {d.items.reduce((s, i) => s + (Number(i.qty) || 0), 0)} units locked
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="default"
                      className="h-7 text-xs px-2.5 gap-1 shadow-xs"
                      onClick={(e) => handleProcessDraft(d, e)}
                    >
                      <span>Process</span>
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => handleDeleteDraft(d, e)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )
        ) : filtered.length === 0 ? (
          <Card className="shadow-soft p-10 text-center text-muted-foreground">
            <ReceiptText className="h-8 w-8 mx-auto mb-2 opacity-50" />
            No bills in this range.
          </Card>
        ) : (
          filtered.map((b, idx) => {
            const isReturnBill = b.number.startsWith("SR-");
            const isPending = b.status === "pending";
            const isRejected = b.status === "rejected";
            const isDeleted = b.status === "deleted";
            return (
              <Card
                key={b.id}
                ref={(el) => {
                  if (!rowRefs.current[idx]) rowRefs.current[idx] = el as any;
                }}
                className={cn(
                  "shadow-soft p-4 active:scale-[0.99] transition-smooth cursor-pointer border-l-4",
                  idx === focusedIdx
                    ? "bg-primary/15 dark:bg-primary/25 border-l-primary ring-2 ring-primary/40 shadow-md font-medium"
                    : isDeleted
                      ? "bg-rose-500/5 border-rose-300 border-l-rose-600 opacity-75"
                      : isPending
                        ? "bg-amber-500/10 border-amber-500/40 border-l-amber-500 hover:border-amber-500"
                        : isRejected
                          ? "bg-rose-500/10 border-rose-300 border-l-rose-500 opacity-75"
                          : isReturnBill
                            ? "bg-amber-50/40 border-amber-200 border-l-amber-500 hover:border-primary/30"
                            : "hover:border-primary/30 border-l-transparent"
                )}
                onClick={() => openBillDetails(b, idx)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cn("font-extrabold text-base text-primary font-mono tracking-wide", isDeleted && "line-through text-rose-600 dark:text-rose-400")}>{b.number}</span>
                      {isDeleted && (
                        <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                          Deleted
                        </Badge>
                      )}
                      {isPending && (
                        <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-[10px] gap-1 px-1.5 py-0">
                          <Clock className="h-3 w-3" /> Pending
                        </Badge>
                      )}
                      {isRejected && (
                        <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                          Rejected
                        </Badge>
                      )}
                      {isReturnBill && (
                        <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                          Sale Return
                        </Badge>
                      )}
                      {b.isEdited && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHistoryBill(b);
                          }}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 cursor-pointer"
                          title={`Edited ${b.editCount || 1} time(s). Click to view Version History.`}
                        >
                          EDITED v{(b.editCount || 1) + 1}
                        </button>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                      <span>{new Date(b.createdAt).toLocaleString()}</span>
                      {b.cashier && (
                        <span className="text-[11px] bg-muted px-1.5 py-0.2 rounded font-medium">
                          By: {b.cashier}
                        </span>
                      )}
                    </div>
                    <div className="text-sm mt-1.5 truncate">
                      <span>{b.customerName ?? "Walk-in"}</span>
                      {b.customerDrugLicNo && (
                        <span className="ml-1.5 text-[11px] text-muted-foreground font-mono">
                          (D.L. {b.customerDrugLicNo})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-semibold tabular-nums ${isReturnBill ? "text-amber-700" : ""}`}>
                      {formatMoney(b.total)}
                    </div>
                    {b.hasReturns && b.returnedTotal && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                        Return: {b.returns?.map((r) => r.number).join(", ")} ({formatMoney(b.returnedTotal)})
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {isReturnBill
                        ? `${b.items.length} item${b.items.length === 1 ? "" : "s"}`
                        : `${b.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length} item${b.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length === 1 ? "" : "s"}`}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  {!isReturnBill ? (
                    <span
                      className={
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium capitalize " +
                          (b.paymentMethod === "cash"
                          ? "bg-success/15 text-success"
                          : "bg-primary/10 text-primary")
                      }
                    >
                      {b.paymentMethod === "cash" ? (
                        <Banknote className="h-3 w-3" />
                      ) : (
                        <Smartphone className="h-3 w-3" />
                      )}
                      {b.paymentMethod}
                    </span>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {isDeleted ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs px-2 text-muted-foreground"
                        onClick={() => openBillDetails(b, idx)}
                        title="View deleted bill (read-only)"
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" /> View
                      </Button>
                    ) : (
                      <>
                        {isPending && (
                          !session?.isEmployee ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs px-2 text-rose-600 hover:bg-rose-50 border-rose-200"
                                onClick={(e) => handleRejectBill(b, e)}
                                disabled={actionLoading === b.id}
                              >
                                <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={(e) => handleApproveBill(b, e)}
                                disabled={actionLoading === b.id}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
                              </Button>
                            </>
                          ) : (
                            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20">
                              Awaiting Admin
                            </span>
                          )
                        )}
                        {!isReturnBill && !isRejected && !session?.isEmployee && (
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7 text-amber-700 hover:bg-amber-100 border-amber-300"
                            onClick={(e) => handleEditBill(b, e)}
                            title="Edit Bill (F3)"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {!isReturnBill && !b.hasReturns && (
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7 text-rose-600 hover:bg-rose-50 border-rose-200"
                            onClick={(e) => handleRequestDeleteBill(b, e)}
                            title="Delete Bill & Restore Stock"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={(e) => void handleDownload(b, e)}
                          title="Download PDF"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Desktop / tablet table */}
      <Card className="shadow-soft overflow-x-auto hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{statusTab === "drafts" ? "Draft Name" : "Invoice"}</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              {statusTab !== "drafts" && <TableHead>Staff / Cashier</TableHead>}
              <TableHead>Payment</TableHead>
              <TableHead className="text-right">Items</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {statusTab === "drafts" ? (
              filteredDrafts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground py-12">
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-50 text-amber-500" />
                    No draft bills found.
                  </TableCell>
                </TableRow>
              ) : (
                filteredDrafts.map((d) => (
                  <TableRow
                    key={d.id}
                    className="animate-fade-in hover:bg-amber-500/5 transition-colors border-l-4 border-l-amber-500"
                  >
                    <TableCell className="font-bold text-sm text-foreground">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>{d.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-xs">
                        Draft (No Stock Decrease)
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {new Date(d.updatedAt || d.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      {d.customer?.name ? (
                        <span>
                          {d.customer.name} {d.customer.phone ? `(${d.customer.phone})` : ""}
                        </span>
                      ) : (
                        <span className="text-muted-foreground italic">Walk-in</span>
                      )}
                    </TableCell>
                    <TableCell className="capitalize text-xs font-medium">
                      {d.paymentMethod || "cash"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div>{d.items.length} items</div>
                      <div className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                        {d.items.reduce((s, i) => s + (Number(i.qty) || 0), 0)} units locked
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-bold">
                      {formatMoney(d.total)}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="default"
                          className="h-7 text-xs px-2.5 gap-1 shadow-xs"
                          onClick={(e) => handleProcessDraft(d, e)}
                        >
                          <span>Process &amp; Generate</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={(e) => handleDeleteDraft(d, e)}
                          title="Delete draft"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-muted-foreground py-12">
                  <ReceiptText className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  No bills in this range.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((b, idx) => {
                const isReturnBill = b.number.startsWith("SR-");
                const isPending = b.status === "pending";
                const isRejected = b.status === "rejected";
                const isDeleted = b.status === "deleted";
                return (
                  <TableRow
                    key={b.id}
                    ref={(el) => {
                      rowRefs.current[idx] = el as any;
                    }}
                    tabIndex={0}
                    onFocus={() => setFocusedIdx(idx)}
                    data-focused={idx === focusedIdx}
                    className={cn(
                      "animate-fade-in cursor-pointer transition-colors border-l-4 focus:outline-none",
                      idx === focusedIdx
                        ? "bg-primary/15 dark:bg-primary/25 border-l-primary shadow-sm ring-1 ring-primary/30 font-medium"
                        : isDeleted
                          ? "bg-rose-500/5 opacity-70 border-l-rose-600"
                          : isPending
                            ? "bg-amber-500/5 hover:bg-amber-500/10 border-l-amber-500"
                            : isRejected
                              ? "bg-rose-500/5 opacity-75 border-l-rose-500"
                              : isReturnBill
                                ? "bg-amber-50/40 hover:bg-amber-100/50 border-l-amber-500"
                                : "hover:bg-muted/40 border-l-transparent"
                    )}
                    onClick={() => openBillDetails(b, idx)}
                  >
                    <TableCell className="font-extrabold text-base text-primary font-mono tracking-wide">
                      <div className="flex items-center gap-2">
                        <span className={cn(isDeleted && "line-through text-rose-600 dark:text-rose-400")}>{b.number}</span>
                        {isDeleted && (
                          <Badge variant="destructive" className="text-[10px]">
                            Deleted
                          </Badge>
                        )}
                        {isReturnBill && (
                          <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                            Sale Return
                          </Badge>
                        )}
                        {b.hasReturns && (
                          <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px]">
                            Return Applied
                          </Badge>
                        )}
                        {b.isEdited && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHistoryBill(b);
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 cursor-pointer"
                            title={`Bill edited ${b.editCount || 1} time(s). Click to view version history.`}
                          >
                            <History className="h-2.5 w-2.5" />
                            EDITED v{(b.editCount || 1) + 1}
                          </button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {isDeleted ? (
                        <Badge variant="destructive" className="text-xs gap-1 font-medium">
                          <Trash2 className="h-3 w-3" /> Deleted
                        </Badge>
                      ) : isPending ? (
                        <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-xs gap-1 font-medium">
                          <Clock className="h-3 w-3" /> Pending
                        </Badge>
                      ) : isRejected ? (
                        <Badge variant="destructive" className="text-xs">
                          Rejected
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                          Completed
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {new Date(b.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{b.customerName ?? "Walk-in"}</div>
                      {b.customerDrugLicNo && (
                        <div className="text-[11px] text-muted-foreground font-mono">
                          D.L.: {b.customerDrugLicNo}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-xs font-medium text-muted-foreground">
                        {b.cashier || "Admin"}
                      </span>
                    </TableCell>
                    <TableCell>
                      {isReturnBill ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <span
                          className={
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium capitalize " +
                            (b.paymentMethod === "cash"
                              ? "bg-success/15 text-success"
                              : "bg-primary/10 text-primary")
                          }
                        >
                          {b.paymentMethod === "cash" ? (
                            <Banknote className="h-3 w-3" />
                          ) : (
                            <Smartphone className="h-3 w-3" />
                          )}
                          {b.paymentMethod}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {isReturnBill
                        ? b.items.length
                        : b.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length}
                      {!isReturnBill && b.hasReturns && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400 block font-normal">
                          (+{b.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} ret)
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums font-medium", isReturnBill && "text-amber-700", isDeleted && "line-through text-muted-foreground")}>
                      <div>{formatMoney(b.total)}</div>
                      {b.hasReturns && b.returnedTotal && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400 block font-normal">
                          Return: {b.returns?.map((r) => r.number).join(", ")} ({formatMoney(b.returnedTotal)})
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {isDeleted ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs px-2.5 text-muted-foreground"
                            onClick={() => openBillDetails(b, idx)}
                            title="View deleted bill (read-only)"
                          >
                            <Eye className="h-3.5 w-3.5 mr-1" /> View
                          </Button>
                        ) : (
                          <>
                            {isPending ? (
                              !session?.isEmployee ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs px-2 text-rose-600 hover:bg-rose-50 border-rose-200"
                                    onClick={(e) => handleRejectBill(b, e)}
                                    disabled={actionLoading === b.id}
                                    title="Reject Bill"
                                  >
                                    <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-7 text-xs px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                                    onClick={(e) => handleApproveBill(b, e)}
                                    disabled={actionLoading === b.id}
                                    title="Confirm & Deduct Stock"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
                                  </Button>
                                </>
                              ) : (
                                <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20">
                                  Awaiting Admin
                                </span>
                              )
                            ) : (
                              <>
                                {!isReturnBill && !isRejected && !session?.isEmployee && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7 text-amber-700 hover:bg-amber-100 border-amber-300"
                                    onClick={(e) => handleEditBill(b, e)}
                                    title="Edit Bill (F3)"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </>
                            )}
                            {!isReturnBill && !b.hasReturns && (
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7 text-rose-600 hover:bg-rose-50 border-rose-200"
                                onClick={(e) => handleRequestDeleteBill(b, e)}
                                title="Delete Bill & Restore Stock"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-7 w-7"
                              onClick={(e) => void handleDownload(b, e)}
                              title="Download PDF"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Delete Bill Confirmation Dialog */}
      <Dialog open={Boolean(deleteTargetBill)} onOpenChange={(open) => { if (!open && !deletingBill) setDeleteTargetBill(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <Trash2 className="h-5 w-5" /> Delete Bill {deleteTargetBill?.number}
            </DialogTitle>
          </DialogHeader>
          {deleteTargetBill && (
            <div className="space-y-3 py-2 text-sm">
              <div className="rounded-md border border-rose-200 bg-rose-50/70 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-rose-900 dark:text-rose-200">
                <p className="font-semibold">This action is permanent and cannot be undone.</p>
                <ul className="list-disc pl-5 mt-1.5 space-y-1 text-xs">
                  <li>
                    {deleteTargetBill.status === "pending" || deleteTargetBill.status === "rejected"
                      ? "No stock will be changed (this bill never deducted inventory)."
                      : "All sold & free quantities will be restored to their exact inventory batches and stock value."}
                  </li>
                  <li>Tax, profit, revenue, and customer balances will exclude this bill.</li>
                  <li>The invoice row remains visible in the Bill Book as <strong>Deleted (Read Only)</strong> — no edits or actions will be allowed.</li>
                </ul>
              </div>
              <div className="rounded-md border p-3 text-xs space-y-1 bg-muted/30">
                <div className="flex justify-between"><span className="text-muted-foreground">Invoice:</span><span className="font-mono font-bold">{deleteTargetBill.number}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Customer:</span><span className="font-medium">{deleteTargetBill.customerName || "Walk-in"}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Amount:</span><span className="font-mono font-bold">{formatMoney(deleteTargetBill.total)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Items:</span><span>{deleteTargetBill.items.length} line item(s)</span></div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTargetBill(null)} disabled={deletingBill}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleConfirmDeleteBill()} disabled={deletingBill}>
              {deletingBill ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedVoucherBill && (
        <SaleVoucherView
          bill={selectedVoucherBill}
          mode="modal"
          onClose={closeBillDetails}
          onBillUpdated={(updated) => {
            if (updated) {
              setSelectedVoucherBill(updated);
            }
            loadBills();
          }}
        />
      )}

      <DraftBillsDialog open={draftsOpen} onOpenChange={setDraftsOpen} />
      {historyBill && (
        <BillVersionHistoryModal
          open={Boolean(historyBill)}
          billId={historyBill.id}
          billNumber={historyBill.number}
          onClose={() => setHistoryBill(null)}
        />
      )}
    </div>
  );
}
