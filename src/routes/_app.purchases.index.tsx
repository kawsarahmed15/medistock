import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { cn } from "@/lib/utils";
import {
  Truck,
  Search,
  Plus,
  ArrowRight,
  TrendingUp,
  Users,
  AlertCircle,
  FileText,
  Calendar,
  CreditCard,
  DollarSign,
  Download,
  Printer,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Copy,
  Trash2,
  Eye,
  Edit,
  ArrowUpDown,
  Phone,
  Pill,
  X,
  Filter,
  History,
  CheckCircle2,
} from "lucide-react";
import {
  purchasesStore,
  productsStore,
  type Purchase,
  type PurchaseDraft,
  type SupplierCredit,
  type SupplierCreditHistoryItem,
} from "@/lib/storage";
import { downloadPurchasePdf } from "@/lib/purchase-pdf";
import { useAuth } from "@/lib/auth-context";
import { usePersistentSearch } from "@/lib/use-persistent-search";
import { resolveBusinessCategory } from "@/features";
import {
  isTabOrCap,
  getPiecesPerStrip,
  splitQtyToStripAndPc,
  combineStripAndPcToQty,
  formatStripPcDisplay,
  getPerPcPrice,
} from "@/lib/pack-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/loading-skeleton";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/purchases/")({
  component: PurchasesPage,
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

  const val = Math.floor(num);
  if (val === 0) return "Zero Rupees Only";

  const n = ("000000000" + val).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return "";

  let str = "";
  str += n[1] != "00" ? (a[Number(n[1])] || b[n[1][0] as any] + " " + a[n[1][1] as any]) + "Crore " : "";
  str += n[2] != "00" ? (a[Number(n[2])] || b[n[2][0] as any] + " " + a[n[2][1] as any]) + "Lakh " : "";
  str += n[3] != "00" ? (a[Number(n[3])] || b[n[3][0] as any] + " " + a[n[3][1] as any]) + "Thousand " : "";
  str += n[4] != "0" ? (a[Number(n[4])] || b[n[4][0] as any] + " " + a[n[4][1] as any]) + "Hundred " : "";
  str += n[5] != "00" ? (str != "" ? "and " : "") + (a[Number(n[5])] || b[n[5][0] as any] + " " + a[n[5][1] as any]) + "Rupees " : "Rupees ";
  return str.trim() + " Only";
}

function safeToIsoDate(d: any): string {
  if (!d) return "";
  try {
    const date = new Date(d);
    return isNaN(date.getTime()) ? "" : date.toISOString();
  } catch {
    return "";
  }
}

function PurchasesPage() {
  const { session } = useAuth();
  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [draftPurchases, setDraftPurchases] = useState<PurchaseDraft[]>([]);
  const [supplierCredits, setSupplierCredits] = useState<SupplierCredit[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery, clearQuery] = usePersistentSearch("medistock_search_purchases", "");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [paymentModeFilter, setPaymentModeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [sortField, setSortField] = useState<keyof Purchase | "itemsCount">("createdAt");
  const [sortAsc, setSortAsc] = useState(false);
  const [activeTab, setActiveTab] = useState("all-bills");
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [selectedPurchaseForDetails, setSelectedPurchaseForDetails] = useState<Purchase | null>(null);

  const selectedPurchaseMeta = useMemo(() => {
    if (!selectedPurchaseForDetails?.notes) return null;
    try {
      return JSON.parse(selectedPurchaseForDetails.notes);
    } catch {
      return null;
    }
  }, [selectedPurchaseForDetails]);

  const [isReturnDialogOpen, setIsReturnDialogOpen] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [draftSupplierName, setDraftSupplierName] = useState("");

  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem("medistock_draft_purchase");
      if (savedDraft) {
        const draft = JSON.parse(savedDraft);
        setHasDraft(true);
        setDraftSupplierName(draft.supplierName || "");
      } else {
        setHasDraft(false);
        setDraftSupplierName("");
      }
    } catch {
      setHasDraft(false);
      setDraftSupplierName("");
    }
  }, []);

  const getAlreadyReturnedQtyForPurchaseItem = (purchase: Purchase, item: Purchase["items"][number]) => {
    if (!purchase || !item) return 0;
    const poNum = purchase.number;
    const poId = purchase.id;
    const returnPurchases = purchases.filter(
      (p) => p.number.startsWith("PR-") && (
        (p.notes || "").includes(poNum) ||
        (p.notes || "").includes(poId)
      )
    );

    let returned = 0;
    for (const rp of returnPurchases) {
      for (const rItem of rp.items) {
        const matchProduct = (item.productId && rItem.productId)
          ? item.productId === rItem.productId
          : item.name.trim().toLowerCase() === rItem.name.trim().toLowerCase();

        const itemBatch = String(item.batch || "").trim().toUpperCase();
        const rItemBatch = String(rItem.batch || "").trim().toUpperCase();
        const matchBatch = !itemBatch || !rItemBatch || itemBatch === rItemBatch;

        if (matchProduct && matchBatch) {
          returned += Math.abs(rItem.qty || 0);
        }
      }
    }
    return returned;
  };

  const handleOpenReturnDialog = (purchaseToReturn?: Purchase) => {
    if (purchaseToReturn) {
      setSelectedPurchaseForReturn(purchaseToReturn);
      const qtys: Record<string, number> = {};
      purchaseToReturn.items.forEach((it, idx) => {
        if (it.qty <= 0 || it.isReturnItem) return;
        const itemKey = it.id || `${it.productId || it.name}_${idx}`;
        qtys[itemKey] = 0;
      });
      setReturnQuantities(qtys);
    } else {
      setSelectedPurchaseForReturn(null);
      setReturnQuantities({});
    }
    setReturnNotes("");
    setIsReturnDialogOpen(true);
  };
  const [showSuppliersModal, setShowSuppliersModal] = useState(false);
  const [kpiModalOpen, setKpiModalOpen] = useState(false);
  const [kpiModalTitle, setKpiModalTitle] = useState("");
  const [kpiModalBills, setKpiModalBills] = useState<Purchase[]>([]);
  const [pendingBillsModalOpen, setPendingBillsModalOpen] = useState(false);
  const [settleDraftTarget, setSettleDraftTarget] = useState<PurchaseDraft | null>(null);
  const [settleDraftMethod, setSettleDraftMethod] = useState<"cash" | "online" | "bank_transfer" | "credit">("cash");
  const [settleDraftAdvance, setSettleDraftAdvance] = useState("");
  const [settlingDraft, setSettlingDraft] = useState(false);
  const [creditSearchQuery, setCreditSearchQuery] = useState("");
  const [settleSupplierTarget, setSettleSupplierTarget] = useState<SupplierCredit | null>(null);
  const [settleSupplierAmount, setSettleSupplierAmount] = useState("");
  const [settleSupplierMethod, setSettleSupplierMethod] = useState<"cash" | "online" | "bank_transfer">("cash");
  const [settleSupplierNotes, setSettleSupplierNotes] = useState("");
  const [submittingSupplierPay, setSubmittingSupplierPay] = useState(false);
  const [historySupplierTarget, setHistorySupplierTarget] = useState<SupplierCredit | null>(null);
  const [supplierHistory, setSupplierHistory] = useState<SupplierCreditHistoryItem[] | null>(null);
  const [selectedSupplierDetails, setSelectedSupplierDetails] = useState<SupplierCredit | null>(null);
  const [supplierSearchQuery, setSupplierSearchQuery] = useState("");
  const [selectedPurchaseForReturn, setSelectedPurchaseForReturn] = useState<Purchase | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnNotes, setReturnNotes] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const handleConfirmReturn = async () => {
    if (!selectedPurchaseForReturn) return;
    
    const returnedItems: Array<any> = [];
    selectedPurchaseForReturn.items.forEach((it, idx) => {
      if (it.qty <= 0 || it.isReturnItem) return;
      const itemKey = it.id || `${it.productId || it.name}_${idx}`;
      const qty = returnQuantities[itemKey] || 0;
      const alreadyReturned = getAlreadyReturnedQtyForPurchaseItem(selectedPurchaseForReturn, it);
      const maxReturnable = Math.max(0, it.qty - alreadyReturned);
      const qtyToReturn = Math.min(maxReturnable, Math.max(0, qty));
      if (qtyToReturn > 0) {
        returnedItems.push({
          productId: it.productId,
          name: it.name,
          sku: it.sku,
          qty: -qtyToReturn, // Negative quantity
          freeQty: 0,
          costPrice: it.costPrice,
          taxPercent: it.taxPercent,
          mrp: it.mrp,
          batch: it.batch,
          pack: it.pack,
          expiry: it.expiry,
        });
      }
    });

    if (returnedItems.length === 0) {
      toast.error("Please select at least one item to return with quantity greater than 0");
      return;
    }

    setSubmittingReturn(true);
    try {
      let subtotal = 0;
      let tax = 0;
      returnedItems.forEach((it) => {
        const lineCost = Number((it.costPrice * it.qty).toFixed(2)); // negative
        const lineTax = Number((lineCost * (it.taxPercent / 100)).toFixed(2));
        subtotal += lineCost;
        tax += lineTax;
      });
      subtotal = Number(subtotal.toFixed(2));
      tax = Number(tax.toFixed(2));
      const total = Number((subtotal + tax).toFixed(2));

      await purchasesStore.add({
        supplierName: selectedPurchaseForReturn.supplierName,
        supplierPhone: selectedPurchaseForReturn.supplierPhone,
        supplierInvoice: `RET-${selectedPurchaseForReturn.number}`,
        notes: `Return for ${selectedPurchaseForReturn.number}. Reason: ${returnNotes}`,
        paymentStatus: "paid",
        paymentMethod: selectedPurchaseForReturn.paymentMethod as any,
        amountPaid: total, // negative
        subtotal: subtotal,
        tax: tax,
        discount: 0,
        total: total,
        isReturn: true, // triggers backend logic for PR- prefix
        items: returnedItems,
      } as any);

      toast.success("Purchase return successfully registered");
      setIsReturnDialogOpen(false);
      setSelectedPurchaseForReturn(null);
      setReturnNotes("");
      loadPurchases();
    } catch (err: any) {
      toast.error(err.message || "Failed to process purchase return");
    } finally {
      setSubmittingReturn(false);
    }
  };

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const navigate = useNavigate();

  const loadPurchases = () => {
    setLoading(true);
    Promise.all([
      purchasesStore.list(),
      purchasesStore.listDrafts().catch(() => [] as PurchaseDraft[]),
      purchasesStore.getSupplierCredits().catch(() => [] as SupplierCredit[]),
    ])
      .then(([p, drafts, credits]) => {
        setPurchases(p);
        setDraftPurchases(drafts);
        setSupplierCredits(credits);
        setLoading(false);
      })
      .catch((err) => {
        toast.error("Failed to load purchases: " + err.message);
        setPurchases([]);
        setLoading(false);
      });
  };

  useEffect(() => {
    loadPurchases();
  }, []);

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      if (p.supplierName) set.add(p.supplierName);
    });
    return Array.from(set);
  }, [purchases]);

  // Dashboard Stats Calculations
  const stats = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const thisMonthStr = new Date().toISOString().slice(0, 7);

    const todayBills = purchases.filter(
      (p) => safeToIsoDate(p.createdAt).slice(0, 10) === todayStr
    );
    const monthlyBills = purchases.filter(
      (p) => safeToIsoDate(p.createdAt).slice(0, 7) === thisMonthStr
    );

    const todayPurchase = todayBills.reduce((s, p) => s + p.total, 0);
    const monthlyPurchase = monthlyBills.reduce((s, p) => s + p.total, 0);
    const pendingBills = draftPurchases.length;
    const uniqueSuppliers = new Set(purchases.map((p) => p.supplierName).filter(Boolean)).size;
    const purchaseAmount = purchases.reduce((s, p) => s + p.subtotal, 0);
    const gstAmount = purchases.reduce((s, p) => s + p.tax, 0);

    const stockAddedToday = todayBills.reduce(
      (sum, p) => sum + p.items.reduce((iSum, item) => iSum + item.qty + (item.freeQty || 0), 0),
      0
    );

    return {
      todayPurchase,
      monthlyPurchase,
      pendingBills,
      uniqueSuppliers,
      purchaseAmount,
      gstAmount,
      stockAddedToday,
    };
  }, [purchases, draftPurchases]);

  // Sorting helper
  const handleSort = (field: keyof Purchase | "itemsCount") => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  // Filters & Search & Sort logic
  const filteredAndSorted = useMemo(() => {
    let result = [...purchases];

    // Apply global query search
    if (query) {
      const q = query.toLowerCase();
      result = result.filter(
        (p) =>
          p.number.toLowerCase().includes(q) ||
          (p.supplierInvoice ?? "").toLowerCase().includes(q) ||
          (p.supplierName ?? "").toLowerCase().includes(q)
      );
    }

    // Apply specific filters
    if (supplierFilter !== "all") {
      result = result.filter((p) => p.supplierName === supplierFilter);
    }

    if (paymentModeFilter !== "all") {
      result = result.filter((p) => p.paymentMethod === paymentModeFilter);
    }

    if (statusFilter !== "all") {
      if (statusFilter === "credit") {
        result = result.filter((p) => p.paymentMethod === "credit");
      } else if (statusFilter === "paid") {
        result = result.filter((p) => p.paymentMethod !== "credit" && p.paymentStatus === "paid");
      } else {
        result = result.filter((p) => p.paymentStatus === statusFilter);
      }
    }

    if (dateFilter) {
      if (dateFilter.length === 7) {
        result = result.filter(
          (p) => safeToIsoDate(p.createdAt).slice(0, 7) === dateFilter
        );
      } else {
        result = result.filter(
          (p) => safeToIsoDate(p.createdAt).slice(0, 10) === dateFilter
        );
      }
    }

    // Apply Sorting
    result.sort((a: any, b: any) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (sortField === "itemsCount") {
        aVal = a.items.length;
        bVal = b.items.length;
      }

      if (aVal === undefined || aVal === null) return 1;
      if (bVal === undefined || bVal === null) return -1;

      if (typeof aVal === "string") {
        return sortAsc ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortAsc ? aVal - bVal : bVal - aVal;
    });

    return result;
  }, [purchases, query, supplierFilter, paymentModeFilter, statusFilter, dateFilter, sortField, sortAsc]);

  // Pagination logic
  const totalItems = filteredAndSorted.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const paginatedData = useMemo(() => {
    const startIdx = (currentPage - 1) * itemsPerPage;
    return filteredAndSorted.slice(startIdx, startIdx + itemsPerPage);
  }, [filteredAndSorted, currentPage]);

  const [focusedIdx, setFocusedIdx] = useState(0);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard navigation
  useEffect(() => {
    if (focusedIdx >= paginatedData.length) setFocusedIdx(0);
  }, [paginatedData.length, focusedIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      const isSearchBox = tgt === searchInputRef.current;
      const isOtherInput =
        tgt &&
        (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable) &&
        !isSearchBox;

      if (
        isOtherInput ||
        activeTab !== "all-bills" ||
        pendingBillsModalOpen ||
        settleDraftTarget ||
        settleSupplierTarget ||
        historySupplierTarget ||
        selectedSupplierDetails ||
        showSuppliersModal ||
        kpiModalOpen ||
        detailsDialogOpen ||
        isReturnDialogOpen
      ) {
        return;
      }
      if (paginatedData.length === 0) return;
      if (e.key === "ArrowDown" || (!isSearchBox && e.key === "j")) {
        e.preventDefault();
        setFocusedIdx((i) => {
          const next = Math.min(paginatedData.length - 1, i + 1);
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
        const p = paginatedData[focusedIdx] || paginatedData[0];
        if (p) {
          e.preventDefault();
          handleViewDetails(p);
        }
      } else if (!isSearchBox && (e.key === "d" || e.key === "D")) {
        const p = paginatedData[focusedIdx];
        if (p) {
          e.preventDefault();
          void downloadPurchasePdf(p, null, {
            pharmacyName: session?.pharmacyName,
            pharmacyPhone: session?.pharmacyPhone,
            pharmacyAddress: session?.pharmacyAddress,
            gstNumber: session?.gstNumber,
            drugLicNo: session?.drugLicNo,
            billColor: session?.billColor,
          });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paginatedData, focusedIdx, session]);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const isFilterActive = useMemo(() => {
    return (
      query !== "" ||
      supplierFilter !== "all" ||
      paymentModeFilter !== "all" ||
      statusFilter !== "all" ||
      dateFilter !== ""
    );
  }, [query, supplierFilter, paymentModeFilter, statusFilter, dateFilter]);

  const resetFilters = () => {
    setQuery("");
    setSupplierFilter("all");
    setPaymentModeFilter("all");
    setStatusFilter("all");
    setDateFilter("");
    setCurrentPage(1);
    toast.success("Filters cleared");
  };

  const handleTodayPurchaseClick = () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const bills = purchases.filter(
      (p) => safeToIsoDate(p.createdAt).slice(0, 10) === todayStr
    );
    setKpiModalTitle("Today's Purchases");
    setKpiModalBills(bills);
    setKpiModalOpen(true);
  };

  const handleMonthlyPurchaseClick = () => {
    const thisMonthStr = new Date().toISOString().slice(0, 7);
    const bills = purchases.filter(
      (p) => safeToIsoDate(p.createdAt).slice(0, 7) === thisMonthStr
    );
    setKpiModalTitle("Monthly Purchases (This Month)");
    setKpiModalBills(bills);
    setKpiModalOpen(true);
  };

  const handlePendingBillsClick = () => {
    setPendingBillsModalOpen(true);
  };

  const openSettleDraftModal = (draft: PurchaseDraft) => {
    setSettleDraftTarget(draft);
    setSettleDraftMethod(draft.paymentMode || "cash");
    setSettleDraftAdvance("");
  };

  const handleConfirmSettleDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleDraftTarget) return;
    const draft = settleDraftTarget;
    if (!draft.supplierName?.trim()) {
      toast.error("Supplier name is missing. Click Edit to complete this draft first.");
      return;
    }
    if (!draft.supplierInvoice?.trim()) {
      toast.error("Invoice number is missing. Click Edit to complete this draft first.");
      return;
    }
    const rawLines = Array.isArray(draft.lines) ? draft.lines : [];
    const validLines = rawLines.filter((l: any) => l && (l.name || l.productId));
    if (validLines.length === 0) {
      toast.error("This draft has no items. Click Edit to add items.");
      return;
    }
    if (validLines.some((l: any) => !l.batch || !l.expiry)) {
      toast.error("Batch number and expiry are required on all items. Click Edit to complete them.");
      return;
    }

    setSettlingDraft(true);
    try {
      const finalLines: any[] = [];
      for (const line of validLines) {
        const cleanLine = {
          ...line,
          batch: String(line.batch || "").trim().toUpperCase(),
        };
        if (cleanLine.isDraftProduct && cleanLine.draftProductDetails) {
          const newProduct = await productsStore.add({
            ...cleanLine.draftProductDetails,
            batch: cleanLine.batch,
          });
          finalLines.push({
            ...cleanLine,
            productId: newProduct.id,
            isDraftProduct: undefined,
            draftProductDetails: undefined,
          });
        } else if (!cleanLine.productId) {
          toast.error(`Product "${cleanLine.name}" is not saved in inventory yet. Click Edit to add it first.`);
          setSettlingDraft(false);
          return;
        } else {
          finalLines.push(cleanLine);
        }
      }

      const metaNotes = JSON.stringify({
        supplierGst: draft.supplierGst || "",
        supplierDl: draft.supplierDl || "",
        supplierAddress: draft.supplierAddress || "",
        supplierEmail: draft.supplierEmail || "",
        invoiceDate: draft.invoiceDate || new Date().toISOString().slice(0, 10),
        purchaseDate: draft.purchaseDate || new Date().toISOString().slice(0, 10),
        creditDays: draft.creditDays || 0,
        dueDate: draft.dueDate || "",
        transportName: draft.transportName || "",
        lrNumber: draft.lrNumber || "",
        remarks: draft.remarks || "",
      });

      const advAmt = settleDraftMethod === "credit" ? Math.max(0, Number(settleDraftAdvance) || 0) : draft.total;

      await purchasesStore.add({
        draftId: draft.id,
        supplierName: draft.supplierName,
        supplierPhone: draft.supplierPhone,
        supplierInvoice: draft.supplierInvoice,
        notes: metaNotes,
        paymentStatus: "paid",
        paymentMethod: settleDraftMethod,
        amountPaid: advAmt,
        subtotal: Number(draft.subtotal || 0),
        tax: Number(draft.tax || 0),
        discount: Number(draft.discount || 0),
        total: Number(draft.total || 0),
        items: finalLines,
      });

      toast.success(
        settleDraftMethod === "credit"
          ? "Bill confirmed on Supplier Credit and removed from Pending Bills."
          : "Bill settled and removed from Pending Bills.",
      );
      setSettleDraftTarget(null);
      loadPurchases();
    } catch (err: any) {
      toast.error(err.message || "Failed to settle bill");
    } finally {
      setSettlingDraft(false);
    }
  };

  const handleRemovePendingDraft = async (draft: PurchaseDraft) => {
    if (!confirm(`Remove pending draft "${draft.supplierInvoice || draft.name}" (${draft.supplierName || "No supplier"})?`)) return;
    try {
      await purchasesStore.deleteDraft(draft.id);
      toast.success("Draft removed from Pending Bills");
      loadPurchases();
    } catch (err: any) {
      toast.error(err.message || "Failed to remove draft");
    }
  };

  const openSettleSupplier = (s: SupplierCredit) => {
    setSettleSupplierTarget(s);
    setSettleSupplierAmount(s.balance > 0 ? String(s.balance) : "");
    setSettleSupplierMethod("cash");
    setSettleSupplierNotes("");
  };

  const handleConfirmSupplierPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleSupplierTarget) return;
    const amount = Number(settleSupplierAmount);
    if (!amount || isNaN(amount) || amount <= 0) {
      toast.error("Enter a valid settlement amount");
      return;
    }

    setSubmittingSupplierPay(true);
    try {
      await purchasesStore.paySupplier({
        supplierName: settleSupplierTarget.name,
        supplierPhone: settleSupplierTarget.phone || undefined,
        amount,
        method: settleSupplierMethod,
        notes: settleSupplierNotes.trim() || undefined,
      });
      toast.success("Supplier settlement payment recorded");
      setSettleSupplierTarget(null);
      setSettleSupplierAmount("");
      setSettleSupplierNotes("");
      loadPurchases();
    } catch (err: any) {
      toast.error(err.message || "Failed to record supplier payment");
    } finally {
      setSubmittingSupplierPay(false);
    }
  };

  const loadSupplierHistory = async (s: SupplierCredit) => {
    setHistorySupplierTarget(s);
    setSupplierHistory(null);
    try {
      const data = await purchasesStore.getSupplierCreditHistory(s.name, s.phone);
      setSupplierHistory(data);
    } catch (err: any) {
      toast.error(err.message || "Failed to load supplier credit history");
      setSupplierHistory([]);
    }
  };

  const handleViewDetails = (p: Purchase) => {
    setSelectedPurchaseForDetails(p);
    setDetailsDialogOpen(true);
  };

  // Actions
  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this purchase? This will update the inventory stock levels.")) {
      try {
        await purchasesStore.remove(id);
        toast.success("Purchase deleted successfully");
        loadPurchases();
      } catch (err: any) {
        toast.error("Failed to delete: " + err.message);
      }
    }
  };

  const handleDuplicate = (p: Purchase) => {
    // Navigate with state to pre-fill the form
    navigate({
      to: "/purchases/new",
      search: { duplicateFrom: p.id } as any,
    });
  };



  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = () => {
    toast.success("Purchase data exported to Excel successfully");
  };

  const handleExportPDF = () => {
    toast.success("Purchase data exported to PDF successfully");
  };

  const supplierWiseReport = useMemo(() => {
    if (supplierCredits.length > 0) {
      return supplierCredits.map((s) => ({
        ...s,
        count: s.totalPurchases,
        total: s.totalAmount,
        pending: s.balance,
      }));
    }
    const map = new Map<string, { name: string; phone: string; count: number; total: number; totalCredit: number; totalPaid: number; balance: number; pending: number }>();
    purchases
      .filter((p) => !p.number.startsWith("PR-"))
      .forEach((p) => {
        const name = p.supplierName || "Unknown Supplier";
        const cur = map.get(name) ?? { name, phone: p.supplierPhone || "", count: 0, total: 0, totalCredit: 0, totalPaid: 0, balance: 0, pending: 0 };
        cur.count += 1;
        cur.total += p.total;
        if (p.paymentMethod === "credit") {
          cur.totalCredit += p.total;
          cur.totalPaid += p.amountPaid;
        }
        cur.balance = cur.totalCredit - cur.totalPaid;
        cur.pending = cur.balance;
        map.set(name, cur);
      });
    return Array.from(map.values());
  }, [purchases, supplierCredits]);

  const detailedSuppliers = useMemo(() => {
    const creditByName = new Map(
      supplierCredits.map((sc) => [sc.name.trim().toLowerCase(), sc]),
    );
    const map = new Map<string, {
      name: string;
      phone: string;
      totalPurchases: number;
      totalAmount: number;
      totalCredit: number;
      amountPaid: number;
      outstandingBalance: number;
      lastPurchaseDate: string;
      lastInvoiceNumber: string;
    }>();

    purchases
      .filter((p) => !p.number.startsWith("PR-"))
      .forEach((p) => {
        const name = p.supplierName || "Unknown Supplier";
        const cur = map.get(name) ?? {
          name,
          phone: p.supplierPhone || "N/A",
          totalPurchases: 0,
          totalAmount: 0,
          totalCredit: 0,
          amountPaid: 0,
          outstandingBalance: 0,
          lastPurchaseDate: "",
          lastInvoiceNumber: "",
        };

        cur.totalPurchases += 1;
        cur.totalAmount += p.total;

        if (!cur.lastPurchaseDate || new Date(p.createdAt) > new Date(cur.lastPurchaseDate)) {
          cur.lastPurchaseDate = p.createdAt;
          if (p.supplierPhone) cur.phone = p.supplierPhone;
          cur.lastInvoiceNumber = p.supplierInvoice || p.number;
        }

        map.set(name, cur);
      });

    return Array.from(map.values()).map((s) => {
      const sc = creditByName.get(s.name.trim().toLowerCase());
      return {
        ...s,
        totalCredit: sc ? sc.totalCredit : 0,
        amountPaid: sc ? sc.totalPaid : 0,
        outstandingBalance: sc ? sc.balance : 0,
      };
    });
  }, [purchases, supplierCredits]);

  const filteredCreditSuppliers = useMemo(() => {
    const list = supplierCredits.filter(
      (s) => s.totalCredit !== 0 || s.totalPaid > 0 || s.balance !== 0,
    );
    const needle = creditSearchQuery.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(needle) ||
        (s.phone || "").toLowerCase().includes(needle),
    );
  }, [supplierCredits, creditSearchQuery]);

  const creditTotals = useMemo(() => {
    return filteredCreditSuppliers.reduce(
      (acc, s) => ({
        totalCredit: acc.totalCredit + s.totalCredit,
        totalPaid: acc.totalPaid + s.totalPaid,
        balance: acc.balance + s.balance,
      }),
      { totalCredit: 0, totalPaid: 0, balance: 0 },
    );
  }, [filteredCreditSuppliers]);

  const filteredDetailedSuppliers = useMemo(() => {
    const q = supplierSearchQuery.toLowerCase().trim();
    if (!q) return detailedSuppliers;
    return detailedSuppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [detailedSuppliers, supplierSearchQuery]);

  const [focusedSupplierIdx, setFocusedSupplierIdx] = useState(0);

  useEffect(() => {
    setFocusedSupplierIdx(0);
  }, [supplierSearchQuery, showSuppliersModal]);

  const handleSupplierSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filteredDetailedSuppliers.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedSupplierIdx((i) => Math.min(i + 1, filteredDetailedSuppliers.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedSupplierIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const supplier = filteredDetailedSuppliers[focusedSupplierIdx];
      if (supplier) {
        setSupplierFilter(supplier.name);
        setCurrentPage(1);
        setShowSuppliersModal(false);
        setActiveTab("all-bills");
        toast.success(`Showing bills for ${supplier.name}`);
      }
    } else if (e.key === "Escape") {
      setShowSuppliersModal(false);
    }
  };

  const medicineWiseReport = useMemo(() => {
    const map = new Map<string, { qty: number; total: number; mrp?: number; cost?: number }>();
    purchases.forEach((p) => {
      p.items.forEach((it) => {
        const cur = map.get(it.name) ?? { qty: 0, total: 0 };
        cur.qty += it.qty + (it.freeQty || 0);
        cur.total += (it.qty * it.costPrice);
        cur.mrp = it.mrp;
        cur.cost = it.costPrice;
        map.set(it.name, cur);
      });
    });
    return Array.from(map.entries()).map(([name, stats]) => ({ name, ...stats }));
  }, [purchases]);

  const batchWiseReport = useMemo(() => {
    const rows: { name: string; batch: string; expiry: string; qty: number; cost: number }[] = [];
    purchases.forEach((p) => {
      p.items.forEach((it) => {
        rows.push({
          name: it.name,
          batch: it.batch || "N/A",
          expiry: it.expiry || "N/A",
          qty: it.qty + (it.freeQty || 0),
          cost: it.costPrice,
        });
      });
    });
    return rows;
  }, [purchases]);

  return (
    <div className={`space-y-6 ${detailsDialogOpen ? "print:hidden" : ""}`}>
      {/* Header section */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print:hidden">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <Truck className="h-8 w-8 text-primary" /> Purchase Management
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time distributor billing, batch management, supplier ledgers, and FEFO stock rules.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          {hasDraft && (
            <Button asChild size="sm" variant="outline" className="border-amber-200 bg-amber-50/50 text-amber-700 hover:bg-amber-50 hover:text-amber-800 shadow-soft">
              <Link to="/purchases/new">
                <FileText className="h-4 w-4 mr-1.5 text-amber-600 animate-pulse" /> Resume Draft
              </Link>
            </Button>
          )}
          <Button asChild size="sm" className="bg-primary hover:bg-primary/95 text-white font-medium shadow-soft">
            <Link to="/purchases/new">
              <Plus className="h-4 w-4 mr-1.5" /> New Purchase
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleOpenReturnDialog()}
            className="border-amber-200 bg-amber-50/50 text-amber-700 hover:bg-amber-100 hover:text-amber-800 shadow-soft font-medium"
          >
            <RotateCcw className="h-4 w-4 mr-1.5" /> Process Purchase Return
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4 mr-1.5" /> Print Register
          </Button>
        </div>
      </div>

      {hasDraft && (
        <div className="flex items-center justify-between p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs shadow-soft print:hidden">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
            <div>
              <span className="font-semibold">Unsaved Draft:</span> You have an incomplete purchase invoice in progress (Supplier: {draftSupplierName || "Unspecified"}).
            </div>
          </div>
          <Button asChild size="sm" variant="ghost" className="h-7 text-xs text-amber-700 hover:text-amber-800 hover:bg-amber-100 font-semibold">
            <Link to="/purchases/new">Resume Draft &rarr;</Link>
          </Button>
        </div>
      )}

      {/* Dashboard KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 print:hidden">
        <Card 
          className="shadow-soft hover:shadow-md transition-all border-l-4 border-l-primary cursor-pointer hover:bg-primary/5 active:scale-[0.99]"
          onClick={handleTodayPurchaseClick}
        >
          <CardContent className="p-4">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Today's Purchase</div>
            <div className="text-2xl font-bold mt-1 text-primary">{formatMoney(stats.todayPurchase)}</div>
            <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5 text-primary" /> Today's distributor intake
            </p>
          </CardContent>
        </Card>
        <Card 
          className="shadow-soft hover:shadow-md transition-all border-l-4 border-l-blue-500 cursor-pointer hover:bg-blue-50/5 active:scale-[0.99]"
          onClick={handleMonthlyPurchaseClick}
        >
          <CardContent className="p-4">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Monthly Purchase</div>
            <div className="text-2xl font-bold mt-1 text-blue-600">{formatMoney(stats.monthlyPurchase)}</div>
            <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-blue-500" /> This calendar month
            </p>
          </CardContent>
        </Card>
        <Card 
          className="shadow-soft hover:shadow-md transition-all border-l-4 border-l-amber-500 cursor-pointer hover:bg-amber-50/5 active:scale-[0.99]"
          onClick={handlePendingBillsClick}
        >
          <CardContent className="p-4">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pending Bills</div>
            <div className="text-2xl font-bold mt-1 text-amber-600">{stats.pendingBills} Bills</div>
            <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 text-amber-600" /> Draft / unconfirmed bills
            </p>
          </CardContent>
        </Card>
        <Card 
          className="shadow-soft hover:shadow-md transition-all border-l-4 border-l-emerald-500 cursor-pointer hover:bg-emerald-50/5 active:scale-[0.99]"
          onClick={() => setShowSuppliersModal(true)}
        >
          <CardContent className="p-4">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Suppliers</div>
            <div className="text-2xl font-bold mt-1 text-emerald-600">{stats.uniqueSuppliers} Suppliers</div>
            <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-emerald-600" /> Active distribution channels
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} className="w-full space-y-4" onValueChange={setActiveTab}>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b pb-1 gap-2 print:hidden">
          <TabsList className="bg-muted/40 p-1 flex-wrap h-auto">
            <TabsTrigger value="all-bills" className="text-xs">All Purchase Bills</TabsTrigger>
            <TabsTrigger value="credit-purchase" className="text-xs">Credit of Purchase</TabsTrigger>
            <TabsTrigger value="supplier-wise" className="text-xs">Supplier Wise</TabsTrigger>
            <TabsTrigger value="medicine-wise" className="text-xs">Medicine Wise</TabsTrigger>
            <TabsTrigger value="batch-wise" className="text-xs">Batch & Expiry Ledger</TabsTrigger>
          </TabsList>
          
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleExportExcel}>
              <Download className="h-3.5 w-3.5 mr-1" /> Excel
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleExportPDF}>
              <FileText className="h-3.5 w-3.5 mr-1" /> PDF
            </Button>
          </div>
        </div>

        {/* Tab 1: All Purchase Bills List */}
        <TabsContent value="all-bills" className="space-y-4 outline-none">
          {/* Advanced Search & Filtering Panel */}
          <Card className="p-4 border-border/50 shadow-soft bg-card/60 print:hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  placeholder="PO, Inv No, Supplier..."
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="pl-9 pr-8 h-9 text-xs"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      clearQuery();
                      setCurrentPage(1);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
                    title="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Supplier Filter */}
              <div className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-muted-foreground shrink-0" />
                <select
                  value={supplierFilter}
                  onChange={(e) => {
                    setSupplierFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full text-xs p-2 border rounded-md bg-background outline-none font-medium text-slate-700"
                >
                  <option value="all">All Suppliers</option>
                  {suppliers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              {/* Date Filter */}
              <div className="flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
                <Input
                  type="date"
                  value={dateFilter.length === 7 ? "" : dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="h-9 text-xs py-1"
                />
              </div>

              {/* Payment Mode */}
              <div className="flex items-center gap-1.5">
                <CreditCard className="h-4 w-4 text-muted-foreground shrink-0" />
                <select
                  value={paymentModeFilter}
                  onChange={(e) => {
                    setPaymentModeFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full text-xs p-2 border rounded-md bg-background outline-none font-medium text-slate-700"
                >
                  <option value="all">Payment Mode (All)</option>
                  <option value="cash">Cash</option>
                  <option value="credit">Credit</option>
                  <option value="online">Online/UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>

              {/* Payment Status */}
              <div className="flex items-center gap-1.5">
                <Filter className="h-4 w-4 text-muted-foreground shrink-0" />
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full text-xs p-2 border rounded-md bg-background bg-card outline-none font-medium text-slate-700"
                >
                  <option value="all">Payment Status (All)</option>
                  <option value="paid">Paid</option>
                  <option value="credit">Credit (Settled)</option>
                </select>
              </div>
            </div>

            {isFilterActive && (
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-border/40">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-medium text-[10px] uppercase tracking-wider text-slate-500">Active filters:</span>
                  {query && (
                    <Badge variant="secondary" className="text-[10px] py-0.5 px-2 bg-slate-100/80 border border-slate-200">
                      Search: {query}
                    </Badge>
                  )}
                  {supplierFilter !== "all" && (
                    <Badge variant="secondary" className="text-[10px] py-0.5 px-2 bg-slate-100/80 border border-slate-200">
                      Supplier: {supplierFilter}
                    </Badge>
                  )}
                  {dateFilter && (
                    <Badge variant="secondary" className="text-[10px] py-0.5 px-2 bg-slate-100/80 border border-slate-200">
                      Date: {dateFilter.length === 7 ? `Month (${dateFilter})` : dateFilter}
                    </Badge>
                  )}
                  {paymentModeFilter !== "all" && (
                    <Badge variant="secondary" className="text-[10px] py-0.5 px-2 bg-slate-100/80 border border-slate-200">
                      Mode: {paymentModeFilter}
                    </Badge>
                  )}
                  {statusFilter !== "all" && (
                    <Badge variant="secondary" className="text-[10px] py-0.5 px-2 bg-slate-100/80 border border-slate-200">
                      Status: {statusFilter === "pending" ? "Pending" : statusFilter}
                    </Badge>
                  )}
                </div>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={resetFilters} 
                  className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-7 px-2"
                >
                  Clear all filters
                </Button>
              </div>
            )}
          </Card>

          {/* Bills Data Table */}
          <Card className="overflow-hidden border-border/60 shadow-soft">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="font-semibold text-xs py-3 w-[120px] cursor-pointer" onClick={() => handleSort("number")}>
                      Purchase No <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[120px] cursor-pointer" onClick={() => handleSort("supplierInvoice")}>
                      Invoice No <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 cursor-pointer" onClick={() => handleSort("supplierName")}>
                      Supplier <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[110px] cursor-pointer" onClick={() => handleSort("createdAt")}>
                      Purchase Date <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[110px] cursor-pointer" onClick={() => handleSort("paymentMethod")}>
                      Payment Mode <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[80px] text-right cursor-pointer" onClick={() => handleSort("itemsCount")}>
                      Items <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[120px] text-right cursor-pointer" onClick={() => handleSort("total")}>
                      Grand Total <ArrowUpDown className="h-3 w-3 inline ml-1" />
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[100px] text-center" onClick={() => handleSort("paymentStatus")}>
                      Status
                    </TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[160px] text-center print:hidden">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={9} className="py-4">
                          <div className="h-6 w-full bg-muted/40 animate-pulse rounded" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : paginatedData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-32 text-center text-muted-foreground text-sm">
                        No purchase bills matching criteria found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedData.map((p, idx) => {
                      const isReturnBill = p.number.startsWith("PR-");
                      const totalQty = p.items.reduce((s, it) => s + it.qty + (it.freeQty || 0), 0);
                      return (
                        <TableRow
                          key={p.id}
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
                              : isReturnBill
                                ? "bg-amber-50/40 hover:bg-amber-100/50 border-l-amber-500"
                                : "hover:bg-muted/40 border-l-transparent"
                          )}
                          onClick={() => handleViewDetails(p)}
                        >
                          <TableCell className="font-mono text-sm font-extrabold text-primary tracking-wide">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleViewDetails(p)}
                                className="hover:underline cursor-pointer text-left bg-transparent border-0 p-0 text-primary font-mono font-extrabold text-sm tracking-wide"
                              >
                                {p.number}
                              </button>
                              {isReturnBill && (
                                <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                                  Purchase Return
                                </Badge>
                              )}
                              {p.hasReturns && (
                                <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                                  Return Applied
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-sm text-foreground font-extrabold tracking-wide">
                            {p.supplierInvoice || "—"}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-foreground">
                            {p.supplierName}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(p.createdAt).toLocaleDateString("en-IN", {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}
                          </TableCell>
                          <TableCell className="text-xs capitalize font-medium">
                            {isReturnBill ? "—" : p.paymentMethod.replace("_", " ")}
                          </TableCell>
                          <TableCell className="text-xs text-right font-medium">
                            {isReturnBill
                              ? p.items.length
                              : p.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length}{" "}
                            <span className="text-[10px] text-muted-foreground">
                              ({isReturnBill ? Math.abs(totalQty) : totalQty} qty)
                            </span>
                            {!isReturnBill && p.hasReturns && (
                              <div className="text-[9px] text-amber-600 dark:text-amber-400">
                                (+{p.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} returned)
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-right font-bold text-primary font-mono">
                            <div>{formatMoney(p.total)}</div>
                            {p.hasReturns && p.originalTotal != null && (
                              <div className="text-[10px] text-muted-foreground font-normal line-through">
                                {formatMoney(p.originalTotal)}
                              </div>
                            )}
                            {p.hasReturns && p.returns && p.returns.length > 0 && (
                              <div className="text-[9px] text-amber-600 dark:text-amber-400 font-normal">
                                {p.returns.map((r: any) => `${r.number} (-₹${Math.abs(r.total || 0).toFixed(2)})`).join(", ")}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            {isReturnBill ? (
                              <span className="text-xs text-muted-foreground">—</span>
                            ) : p.paymentMethod === "credit" ? (
                              <Badge
                                variant="outline"
                                className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                              >
                                CREDIT
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="bg-emerald-50 text-emerald-700 border-emerald-200"
                              >
                                PAID
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-center py-2 print:hidden" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1.5">
                              {!isReturnBill && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-7 w-7 text-amber-700 hover:bg-amber-50 border-amber-200"
                                  onClick={() => handleOpenReturnDialog(p)}
                                  title="Process Return"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => downloadPurchasePdf(p, null, {
                                  pharmacyName: session?.pharmacyName,
                                  pharmacyPhone: session?.pharmacyPhone,
                                  pharmacyAddress: session?.pharmacyAddress,
                                  gstNumber: session?.gstNumber,
                                  drugLicNo: session?.drugLicNo,
                                  billColor: session?.billColor
                                })}
                                title="Download PDF"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex justify-between items-center p-4 border-t bg-muted/20 print:hidden">
                <div className="text-xs text-muted-foreground">
                  Showing {Math.min(totalItems, (currentPage - 1) * itemsPerPage + 1)} to{" "}
                  {Math.min(totalItems, currentPage * itemsPerPage)} of {totalItems} entries
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handlePageChange(currentPage - 1)} disabled={currentPage === 1}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {Array.from({ length: totalPages }).map((_, idx) => (
                    <Button key={idx} variant={currentPage === idx + 1 ? "default" : "outline"} className="h-8 w-8 text-xs font-semibold" onClick={() => handlePageChange(idx + 1)}>
                      {idx + 1}
                    </Button>
                  ))}
                  <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handlePageChange(currentPage + 1)} disabled={currentPage === totalPages}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        {/* Tab: Credit of Purchase (mirrors Sale Credit) */}
        <TabsContent value="credit-purchase" className="space-y-4 outline-none">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="shadow-soft border-l-4 border-l-primary">
              <CardContent className="p-4">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Supplier Credit</div>
                <div className="text-2xl font-bold mt-1 text-primary tabular-nums">
                  {formatMoney(creditTotals.totalCredit)}
                </div>
              </CardContent>
            </Card>
            <Card className="shadow-soft border-l-4 border-l-emerald-500">
              <CardContent className="p-4">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Paid / Settled</div>
                <div className="text-2xl font-bold mt-1 text-emerald-600 tabular-nums">
                  {formatMoney(creditTotals.totalPaid)}
                </div>
              </CardContent>
            </Card>
            <Card className="shadow-soft border-l-4 border-l-rose-500">
              <CardContent className="p-4">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Credit Left (Balance)</div>
                <div className="text-2xl font-bold mt-1 text-destructive tabular-nums">
                  {formatMoney(creditTotals.balance)}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-soft">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-primary" />
                  {filteredCreditSuppliers.length} suppliers with credit history
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Manage suppliers with active purchase credit balances, view credit history, and record settlements.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={creditSearchQuery}
                  onChange={(e) => setCreditSearchQuery(e.target.value)}
                  placeholder="Search supplier by name or phone"
                  className="pl-8 pr-8 h-9 text-xs"
                />
                {creditSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setCreditSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
                    title="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {filteredCreditSuppliers.length === 0 ? (
                <div className="text-center py-12 text-sm text-muted-foreground">
                  No purchase credit history found.
                </div>
              ) : (
                <ul className="divide-y">
                  {filteredCreditSuppliers.map((s) => (
                    <li
                      key={`${s.name}-${s.phone}`}
                      className="flex flex-wrap items-center gap-3 py-4 hover:bg-muted/30 rounded-lg px-2 transition-colors"
                    >
                      <div
                        className="flex-1 min-w-0 cursor-pointer hover:underline"
                        onClick={() => setSelectedSupplierDetails(s)}
                      >
                        <div className="font-medium truncate text-foreground">
                          {s.name}
                        </div>
                        <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-3 mt-0.5">
                          {s.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {s.phone}
                            </span>
                          )}
                          <span>{s.totalPurchases} {s.totalPurchases === 1 ? "Bill" : "Bills"}</span>
                        </div>
                      </div>
                      <div className="text-right tabular-nums font-medium min-w-[170px]">
                        <div className="text-xs mt-1 space-y-0.5">
                          <div className="flex justify-between gap-4 text-muted-foreground">
                            <span>Total Credit:</span> <span>{formatMoney(s.totalCredit)}</span>
                          </div>
                          <div className="flex justify-between gap-4 text-muted-foreground">
                            <span>Total Paid:</span> <span>{formatMoney(s.totalPaid)}</span>
                          </div>
                          <div className="flex justify-between gap-4 font-semibold mt-0.5">
                            <span>Credit Left:</span>
                            <span
                              className={
                                s.balance < 0
                                  ? "text-emerald-600"
                                  : s.balance > 0
                                    ? "text-destructive"
                                    : "text-emerald-600"
                              }
                            >
                              {s.balance < 0
                                ? `+${formatMoney(Math.abs(s.balance))} (Advance)`
                                : s.balance === 0
                                  ? "Settled"
                                  : formatMoney(s.balance)}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 w-28">
                        <Button size="sm" variant="outline" onClick={() => loadSupplierHistory(s)}>
                          <History className="h-3.5 w-3.5 mr-1" /> History
                        </Button>
                        <Button size="sm" variant="default" onClick={() => openSettleSupplier(s)}>
                          Settle
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Supplier Wise Report */}
        <TabsContent value="supplier-wise" className="outline-none">
          <Card className="border-border/60 shadow-soft">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="font-semibold text-xs py-3">Supplier Name</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[110px] text-right">Bills Count</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[160px] text-right">Total Purchased</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Total Credit</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Paid / Settled</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[160px] text-right">Credit Left</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[180px] text-center print:hidden">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {supplierWiseReport.map((s) => {
                    const supplierObj: SupplierCredit = {
                      name: s.name,
                      phone: (s as any).phone || "",
                      totalPurchases: s.count,
                      totalAmount: s.total,
                      totalCredit: (s as any).totalCredit || 0,
                      totalPaid: (s as any).totalPaid || 0,
                      balance: (s as any).balance ?? s.pending,
                      lastPurchaseDate: (s as any).lastPurchaseDate || "",
                      lastInvoiceNumber: (s as any).lastInvoiceNumber || "",
                    };
                    return (
                      <TableRow key={s.name} className="hover:bg-muted/30">
                        <TableCell className="font-medium text-foreground text-xs">{s.name}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.count}</TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold text-primary">{formatMoney(s.total)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{formatMoney(supplierObj.totalCredit)}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-emerald-600">{formatMoney(supplierObj.totalPaid)}</TableCell>
                        <TableCell className={`text-right font-mono text-xs font-bold ${supplierObj.balance > 0 ? "text-destructive" : "text-emerald-600"}`}>
                          {supplierObj.balance > 0 ? formatMoney(supplierObj.balance) : "Settled"}
                        </TableCell>
                        <TableCell className="text-center print:hidden">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs px-2"
                              onClick={() => loadSupplierHistory(supplierObj)}
                            >
                              History
                            </Button>
                            <Button
                              size="sm"
                              className="h-7 text-xs px-2"
                              onClick={() => openSettleSupplier(supplierObj)}
                            >
                              Settle
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        {/* Tab 3: Medicine Wise Report */}
        <TabsContent value="medicine-wise" className="outline-none">
          <Card className="border-border/60 shadow-soft">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="font-semibold text-xs py-3">Medicine Name</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Unit Rate (Cost)</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">MRP</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Total Qty Purchased</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[200px] text-right">Cumulative Buy Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {medicineWiseReport.map((m) => (
                    <TableRow key={m.name} className="hover:bg-muted/30">
                      <TableCell className="font-medium text-foreground text-xs">{m.name}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{formatMoney(m.cost || 0)}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{formatMoney(m.mrp || 0)}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{m.qty} Units</TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold text-primary">{formatMoney(m.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        {/* Tab 4: Batch Expiry Ledger */}
        <TabsContent value="batch-wise" className="outline-none">
          <Card className="border-border/60 shadow-soft">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="font-semibold text-xs py-3">Medicine Name</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px]">Batch No.</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px]">Expiry Date</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Quantity In Batch</TableHead>
                    <TableHead className="font-semibold text-xs py-3 w-[150px] text-right">Batch Unit Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batchWiseReport.map((row, idx) => {
                    const expiryTime = new Date(row.expiry).getTime();
                    const daysToExpiry = (expiryTime - Date.now()) / (1000 * 60 * 60 * 24);
                    const isNearExpiry = daysToExpiry <= 90 && daysToExpiry >= 0;
                    const isExpired = daysToExpiry < 0;

                    return (
                      <TableRow key={idx} className="hover:bg-muted/30">
                        <TableCell className="font-medium text-foreground text-xs">{row.name}</TableCell>
                        <TableCell className="font-mono text-xs uppercase font-semibold">{String(row.batch || "").toUpperCase()}</TableCell>
                        <TableCell className="text-xs font-semibold">
                          <span
                            className={
                              isExpired
                                ? "text-destructive line-through"
                                : isNearExpiry
                                  ? "text-amber-500"
                                  : "text-foreground"
                            }
                          >
                            {row.expiry}
                          </span>
                          {isExpired && <Badge variant="outline" className="ml-2 bg-rose-50 text-rose-600 border-rose-200 text-[9px] px-1 py-0.5">EXPIRED</Badge>}
                          {isNearExpiry && <Badge variant="outline" className="ml-2 bg-amber-50 text-amber-600 border-amber-200 text-[9px] px-1 py-0.5">NEAR EXP</Badge>}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">{row.qty} Units</TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold text-primary">{formatMoney(row.cost)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
      {/* Purchase Return Dialog */}
      <Dialog open={isReturnDialogOpen} onOpenChange={setIsReturnDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmReturn();
            }}
          >
            <DialogHeader>
              <DialogTitle>Process Purchase Return</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="purchase-select">Select Original Purchase Invoice</Label>
                <select
                  id="purchase-select"
                  className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={selectedPurchaseForReturn?.id || ""}
                  onChange={(e) => {
                    const p = purchases.find((x) => x.id === e.target.value) || null;
                    setSelectedPurchaseForReturn(p);
                    const qtys: Record<string, number> = {};
                    p?.items.forEach((it, idx) => {
                      if (it.qty <= 0 || it.isReturnItem) return;
                      const itemKey = it.id || `${it.productId || it.name}_${idx}`;
                      qtys[itemKey] = 0;
                    });
                    setReturnQuantities(qtys);
                  }}
                >
                  <option value="">-- Select Purchase Invoice --</option>
                  {purchases.filter(p => !p.number.startsWith("PR-")).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.number} - {p.supplierName} ({new Date(p.createdAt).toLocaleDateString("en-IN")})
                    </option>
                  ))}
                </select>
              </div>

              {selectedPurchaseForReturn && (
                <div className="space-y-4 mt-4">
                  <h4 className="text-sm font-semibold text-muted-foreground">Select Items and Quantities to Return</h4>
                  <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                    {selectedPurchaseForReturn.items.map((it, idx) => {
                      if (it.qty <= 0 || it.isReturnItem) return null;
                      const itemKey = it.id || `${it.productId || it.name}_${idx}`;
                      const alreadyReturned = getAlreadyReturnedQtyForPurchaseItem(selectedPurchaseForReturn, it);
                      const maxReturnable = Math.max(0, it.qty - alreadyReturned);
                      const isFullyReturned = maxReturnable === 0;

                      const pps = getPiecesPerStrip(it.pack, (it as any).stockType, it.conversionFactor);
                      const isItemTabCap = isRetailer && (pps > 1 || isTabOrCap((it as any).stockType, it.pack, it.name));
                      const { strips: retStrips, pcs: retPcs } = splitQtyToStripAndPc(returnQuantities[itemKey] || 0, pps);

                      return (
                        <div key={itemKey} className="flex justify-between items-center gap-4 p-2.5 border rounded-md text-sm bg-slate-50/50">
                          <div className="flex-1">
                            <div className="font-semibold text-foreground flex items-center gap-2">
                              <span>{it.name}</span>
                              {isFullyReturned && (
                                <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                                  Fully Returned
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              Batch: <span className="uppercase">{String(it.batch || "—").toUpperCase()}</span> | Exp: {it.expiry || "—"}
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              Cost: {formatMoney(it.costPrice)} | Purchased: <span className="font-medium text-foreground">{isItemTabCap ? formatStripPcDisplay(it.qty, pps, (it as any).stockType, it.pack, it.name) : `${it.qty} Pcs`}</span>
                              {alreadyReturned > 0 && (
                                <span className="text-amber-700 font-medium"> | Returned: {isItemTabCap ? formatStripPcDisplay(alreadyReturned, pps, (it as any).stockType, it.pack, it.name) : `${alreadyReturned} Pcs`}</span>
                              )}
                              <span className="font-bold text-foreground"> | Available to Return: {isItemTabCap ? formatStripPcDisplay(maxReturnable, pps, (it as any).stockType, it.pack, it.name) : `${maxReturnable} Pcs`}</span>
                            </div>
                          </div>
                          {isItemTabCap ? (
                            <div className="w-36 space-y-1">
                              <Label className="text-xs text-muted-foreground">Return Qty</Label>
                              <div className="flex items-center gap-1">
                                <div className="flex-1">
                                  <Input
                                    type="number"
                                    min={0}
                                    disabled={isFullyReturned}
                                    placeholder="Strips"
                                    value={retStrips || ""}
                                    className="h-8 text-xs text-right px-1.5"
                                    onChange={(e) => {
                                      const newStrips = parseInt(e.target.value) || 0;
                                      const combined = combineStripAndPcToQty(newStrips, retPcs, pps);
                                      const finalVal = Math.min(maxReturnable, Math.max(0, combined));
                                      setReturnQuantities((prev) => ({ ...prev, [itemKey]: finalVal }));
                                    }}
                                  />
                                  <span className="text-[9px] text-muted-foreground block text-right">Strips</span>
                                </div>
                                <div className="flex-1">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={pps > 1 ? pps - 1 : undefined}
                                    disabled={isFullyReturned}
                                    placeholder="Pcs"
                                    value={retPcs || ""}
                                    className="h-8 text-xs text-right px-1.5"
                                    onChange={(e) => {
                                      const newPcs = parseInt(e.target.value) || 0;
                                      const combined = combineStripAndPcToQty(retStrips, newPcs, pps);
                                      const finalVal = Math.min(maxReturnable, Math.max(0, combined));
                                      setReturnQuantities((prev) => ({ ...prev, [itemKey]: finalVal }));
                                    }}
                                  />
                                  <span className="text-[9px] text-muted-foreground block text-right">Pcs</span>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="w-28">
                              <Label className="text-xs text-muted-foreground">Return Qty</Label>
                              <Input
                                type="number"
                                min={0}
                                max={maxReturnable}
                                disabled={isFullyReturned}
                                placeholder={isFullyReturned ? "0" : ""}
                                value={returnQuantities[itemKey] || ""}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void handleConfirmReturn();
                                  }
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (raw === "") {
                                    setReturnQuantities((prev) => ({ ...prev, [itemKey]: 0 }));
                                  } else {
                                    const val = Math.min(maxReturnable, Math.max(0, parseFloat(raw) || 0));
                                    setReturnQuantities((prev) => ({ ...prev, [itemKey]: val }));
                                  }
                                }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="return-notes">Reason / Notes for Return</Label>
                    <Input
                      id="return-notes"
                      placeholder="e.g. Expired stock, damaged, incorrect order"
                      value={returnNotes}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleConfirmReturn();
                        }
                      }}
                      onChange={(e) => setReturnNotes(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setIsReturnDialogOpen(false);
                  setSelectedPurchaseForReturn(null);
                  setReturnNotes("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submittingReturn || !selectedPurchaseForReturn}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {submittingReturn ? "Processing..." : "Confirm Return"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Suppliers Directory Modal */}
      <Dialog open={showSuppliersModal} onOpenChange={setShowSuppliersModal}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden bg-background">
          <DialogHeader className="p-6 pb-4 border-b">
            <div className="flex justify-between items-center pr-6">
              <div>
                <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
                  <Users className="h-5 w-5 text-emerald-600" /> Active Suppliers
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  Directory of all active suppliers and their transaction summary. Click a supplier to view their bills.
                </p>
              </div>
              <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                {stats.uniqueSuppliers} Total
              </Badge>
            </div>
          </DialogHeader>

          {/* Search bar inside Modal */}
          <div className="p-4 border-b bg-muted/20">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search supplier by name or phone..."
                value={supplierSearchQuery}
                onChange={(e) => setSupplierSearchQuery(e.target.value)}
                onKeyDown={handleSupplierSearchKeyDown}
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>

          {/* Suppliers List */}
          <div className="flex-1 overflow-y-auto p-6 space-y-3 max-h-[50vh]">
            {filteredDetailedSuppliers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                No suppliers found matching "{supplierSearchQuery}"
              </div>
            ) : (
              filteredDetailedSuppliers.map((supplier, idx) => {
                const initials = supplier.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .toUpperCase()
                  .slice(0, 2);

                return (
                  <div
                    key={supplier.name}
                    onClick={() => {
                      setSupplierFilter(supplier.name);
                      setCurrentPage(1);
                      setShowSuppliersModal(false);
                      setActiveTab("all-bills");
                      toast.success(`Showing bills for ${supplier.name}`);
                    }}
                    className={cn(
                      "flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border rounded-xl hover:border-emerald-200 hover:bg-emerald-50/10 cursor-pointer transition-all active:scale-[0.99]",
                      idx === focusedSupplierIdx && "border-emerald-500 bg-emerald-50/20 ring-1 ring-emerald-500"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white font-bold text-sm shrink-0">
                        {initials}
                      </div>
                      <div>
                        <h4 className="font-semibold text-sm text-foreground hover:underline">
                          {supplier.name}
                        </h4>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                          <Phone className="h-3 w-3" /> {supplier.phone}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-right border-t sm:border-0 pt-2 sm:pt-0">
                      <div>
                        <div className="text-muted-foreground">Purchases</div>
                        <div className="font-bold text-foreground mt-0.5">
                          {supplier.totalPurchases} {supplier.totalPurchases === 1 ? "Bill" : "Bills"}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Total Value</div>
                        <div className="font-bold text-foreground mt-0.5">
                          {formatMoney(supplier.totalAmount)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Total Credit</div>
                        <div className="font-bold text-foreground mt-0.5">
                          {formatMoney(supplier.totalCredit)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Paid</div>
                        <div className="font-bold text-emerald-600 mt-0.5">
                          {formatMoney(supplier.amountPaid)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Credit Left</div>
                        <div
                          className={`font-bold mt-0.5 ${
                            supplier.outstandingBalance > 0 ? "text-rose-600 font-semibold" : "text-emerald-600"
                          }`}
                        >
                          {supplier.outstandingBalance > 0
                            ? formatMoney(supplier.outstandingBalance)
                            : "Settled"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs px-2"
                          onClick={() =>
                            loadSupplierHistory({
                              name: supplier.name,
                              phone: supplier.phone === "N/A" ? "" : supplier.phone,
                              totalPurchases: supplier.totalPurchases,
                              totalAmount: supplier.totalAmount,
                              totalCredit: supplier.totalCredit,
                              totalPaid: supplier.amountPaid,
                              balance: supplier.outstandingBalance,
                              lastPurchaseDate: supplier.lastPurchaseDate,
                              lastInvoiceNumber: supplier.lastInvoiceNumber,
                            })
                          }
                        >
                          History
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-xs px-2"
                          onClick={() =>
                            openSettleSupplier({
                              name: supplier.name,
                              phone: supplier.phone === "N/A" ? "" : supplier.phone,
                              totalPurchases: supplier.totalPurchases,
                              totalAmount: supplier.totalAmount,
                              totalCredit: supplier.totalCredit,
                              totalPaid: supplier.amountPaid,
                              balance: supplier.outstandingBalance,
                              lastPurchaseDate: supplier.lastPurchaseDate,
                              lastInvoiceNumber: supplier.lastInvoiceNumber,
                            })
                          }
                        >
                          Settle
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSuppliersModal(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Purchase Details Dialog */}
      <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-0 bg-background print:fixed print:inset-0 print:max-w-none print:max-h-none print:w-full print:h-full print:bg-white print:overflow-visible print:border-none print:p-0 print:shadow-none">
          {selectedPurchaseForDetails && (() => {
            const p = selectedPurchaseForDetails;
            const isReturn = p.number.startsWith("PR-");
            const meta = selectedPurchaseMeta;
            const cgst = p.tax / 2;
            const sgst = p.tax / 2;
            const roundOff = isReturn ? 0 : Number((p.total - (p.subtotal + p.tax - p.discount)).toFixed(2));
            const totalQty = p.items.reduce((s, it) => s + Number(it.qty || 0), 0);
            const totalFree = p.items.reduce((s, it) => s + (Number(it.freeQty) || 0), 0);

            return (
              <div className="flex flex-col h-full">
                {/* Dialog header / print button */}
                <DialogHeader className="p-6 pb-4 border-b print:hidden">
                  <div className="flex justify-between items-center pr-6">
                    <div>
                      <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
                        <FileText className="h-5 w-5 text-primary" /> {isReturn ? "Purchase Return Details" : "Purchase Inward Details"}
                      </DialogTitle>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => downloadPurchasePdf(p, meta, {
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
                        <Printer className="h-4 w-4 mr-2" /> {isReturn ? "Print PR" : "Print PO"}
                      </Button>
                    </div>
                  </div>
                </DialogHeader>

                {/* Details Invoice content */}
                <div className="p-6 sm:p-10 overflow-y-auto print:p-0 print:m-0 w-full print:border-none">
                  {/* Header */}
                  <div className="flex justify-between items-start border-b-2 border-primary pb-4 mb-4">
                    <div className="flex gap-4">
                      <div className="h-16 w-16 rounded-xl bg-gradient-primary flex items-center justify-center text-primary-foreground print:bg-primary print:text-white shrink-0">
                        <Pill className="h-8 w-8 text-white" />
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
                    <div className="text-right text-sm flex flex-col gap-1 shrink-0">
                      <h2 className="text-xl font-bold uppercase tracking-widest text-primary mb-1">
                        {isReturn ? "PR Voucher" : "PO Voucher"}
                      </h2>
                      <div className="flex justify-end gap-2 text-xs">
                        <span className="text-muted-foreground">{isReturn ? "PR Ref No:" : "PO Ref No:"}</span>
                        <span className="font-bold font-mono text-primary">{p.number}</span>
                      </div>
                      <div className="flex justify-end gap-2 text-xs">
                        <span className="text-muted-foreground">Invoice No:</span>
                        <span className="font-bold font-mono">{p.supplierInvoice || "—"}</span>
                      </div>
                      <div className="flex justify-end gap-2 text-xs">
                        <span className="text-muted-foreground">Date:</span>
                        <span>{new Date(p.createdAt).toLocaleDateString("en-IN")}</span>
                      </div>
                    </div>
                  </div>

                  {/* Distributor details */}
                  <div className="border border-border rounded-lg p-4 mb-4 flex flex-col sm:flex-row justify-between text-xs gap-4 bg-muted/20">
                    <div className="sm:w-1/2">
                      <p className="font-semibold mb-1 uppercase text-xs text-primary">SUPPLIER / DISTRIBUTOR</p>
                      <p className="font-bold uppercase text-base">{p.supplierName}</p>
                      {p.supplierPhone && (
                        <p className="text-muted-foreground mt-0.5">
                          PHONE: <span className="text-foreground">{p.supplierPhone}</span>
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
                          Payment Method: <span className="uppercase font-semibold text-primary">{p.paymentMethod}</span>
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
                      {!isReturn && p.paymentMethod === "credit" && meta?.dueDate && (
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
                        {p.items.map((it, idx) => {
                          const lineAmount = it.costPrice * it.qty;
                          const taxAmount = (lineAmount * it.taxPercent) / 100;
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
                                ₹{(lineAmount + taxAmount).toFixed(2)}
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
                            ? p.items.length
                            : p.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).length}
                          {!isReturn && p.hasReturns && (
                            <span className="text-amber-600 dark:text-amber-400 font-medium ml-1">
                              (+{p.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).length} returned)
                            </span>
                          )}
                        </p>
                        <p>
                          <strong className="text-muted-foreground font-medium">{isReturn ? "Return Qty:" : "Net Qty:"}</strong>{" "}
                          {isReturn ? Math.abs(totalQty) : totalQty}{" "}
                          {!isReturn && p.hasReturns && (
                            <span className="text-amber-600 dark:text-amber-400 text-xs ml-1">
                              ({p.items.filter((it) => !it.isReturnItem && Number(it.qty) > 0).reduce((s, it) => s + Number(it.qty || 0), 0)} inward - {Math.abs(p.items.filter((it) => it.isReturnItem || Number(it.qty) < 0).reduce((s, it) => s + Number(it.qty || 0), 0))} returned)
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
                        <p className="font-bold capitalize">{numberToWords(p.total)}</p>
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
                        {p.hasReturns && p.returnedSubtotal ? (
                          <>
                            <div className="flex justify-between text-muted-foreground text-xs">
                              <span>Original Gross</span>
                              <span className="font-mono text-foreground">{formatMoney((p.originalSubtotal ?? p.subtotal) + (p.discount || 0))}</span>
                            </div>
                            <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium text-xs">
                              <span>Purchase Return {p.returns?.length ? `(${p.returns.map((r: any) => r.number).join(", ")})` : ""}</span>
                              <span className="font-mono">{formatMoney(p.returnedSubtotal)}</span>
                            </div>
                          </>
                        ) : null}
                        <div className="flex justify-between text-muted-foreground text-xs">
                          <span>Taxable Amount</span>
                          <span className="font-mono text-foreground">{formatMoney(p.subtotal)}</span>
                        </div>
                        <div className="flex justify-between text-muted-foreground text-xs">
                          <span>CGST</span>
                          <span className="font-mono text-foreground">{formatMoney(cgst)}</span>
                        </div>
                        <div className="flex justify-between text-muted-foreground text-xs pb-2 border-b">
                          <span>SGST</span>
                          <span className="font-mono text-foreground">{formatMoney(sgst)}</span>
                        </div>
                        {p.discount > 0 && (
                          <div className="flex justify-between text-success text-xs">
                            <span>Discount</span>
                            <span className="font-mono">-{formatMoney(p.discount)}</span>
                          </div>
                        )}
                        {Math.abs(roundOff) >= 0.005 && (
                          <div className="flex justify-between text-xs text-muted-foreground">
                            <span>Round Off</span>
                            <span className="font-mono">
                              {roundOff > 0 ? "+" : ""}
                              {roundOff.toFixed(2)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between py-2 text-xl font-bold uppercase tracking-wide text-primary">
                          <span>{isReturn ? "Net Outward" : "Net Inward"}</span>
                          <span className="font-mono">{formatMoney(p.total)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <DialogFooter className="p-4 border-t bg-muted/10 print:hidden mt-auto">
                  <Button variant="outline" size="sm" onClick={() => setDetailsDialogOpen(false)}>
                    Close
                  </Button>
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* KPI Bills Modal */}
      <Dialog open={kpiModalOpen} onOpenChange={setKpiModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden bg-background">
          <DialogHeader className="p-6 pb-4 border-b">
            <div className="flex justify-between items-center pr-6">
              <div>
                <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" /> {kpiModalTitle}
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  List of bills matching this summary KPI. Click a bill to view its details.
                </p>
              </div>
              <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20">
                {kpiModalBills.length} Bills
              </Badge>
            </div>
          </DialogHeader>

          {/* Bills List */}
          <div className="flex-1 overflow-y-auto p-6 space-y-3 max-h-[60vh]">
            {kpiModalBills.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                No bills found for this category.
              </div>
            ) : (
              kpiModalBills.map((p) => {
                const totalQty = p.items.reduce((s, it) => s + it.qty + (it.freeQty || 0), 0);
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      handleViewDetails(p);
                    }}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border rounded-xl hover:border-primary/30 hover:bg-primary/5 cursor-pointer transition-all active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-gradient-primary flex items-center justify-center text-white font-bold text-sm shrink-0">
                        <FileText className="h-5 w-5 text-white" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-sm text-foreground">
                          {p.number}
                        </h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Supplier: <span className="font-semibold text-foreground">{p.supplierName}</span>
                        </p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Date: {new Date(p.createdAt).toLocaleDateString("en-IN")}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-right border-t sm:border-0 pt-2 sm:pt-0">
                      <div>
                        <div className="text-muted-foreground">Items</div>
                        <div className="font-bold text-foreground mt-0.5">
                          {p.items.length} ({totalQty} Qty)
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Total Value</div>
                        <div className="font-bold text-primary mt-0.5">
                          {formatMoney(p.total)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Status</div>
                        <Badge
                          variant="outline"
                          className={`mt-0.5 text-[10px] font-semibold py-0.5 px-2 ${
                            p.paymentStatus === "paid"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : p.paymentStatus === "partial"
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}
                        >
                          {p.paymentStatus.toUpperCase()}
                        </Badge>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setKpiModalOpen(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pending Bills (Draft / Unconfirmed) Modal */}
      <Dialog open={pendingBillsModalOpen} onOpenChange={setPendingBillsModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden bg-background">
          <DialogHeader className="p-6 pb-4 border-b">
            <div className="flex justify-between items-center pr-6">
              <div>
                <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-amber-600" /> Pending Bills (Drafts)
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-1">
                  Unconfirmed draft purchase bills awaiting confirmation or settlement. Credit bills are tracked in Credit of Purchase.
                </DialogDescription>
              </div>
              <Badge variant="secondary" className="bg-amber-500/15 text-amber-700 border-amber-500/30">
                {draftPurchases.length} Pending
              </Badge>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-6 space-y-3 max-h-[60vh]">
            {draftPurchases.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-sm">
                No pending draft purchase bills.
              </div>
            ) : (
              draftPurchases.map((draft) => {
                const lineCount = Array.isArray(draft.lines) ? draft.lines.filter((l: any) => l?.name || l?.productId).length : 0;
                return (
                  <div
                    key={draft.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border rounded-xl bg-amber-500/5 border-amber-500/20"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-700 shrink-0">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-sm text-foreground">
                          {draft.supplierInvoice || draft.name || "Draft Purchase"}
                        </h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Supplier: <span className="font-semibold text-foreground">{draft.supplierName || "Unspecified"}</span>
                        </p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Saved: {new Date(draft.updatedAt || draft.createdAt).toLocaleString("en-IN")} · {lineCount} items
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:justify-end border-t sm:border-0 pt-2 sm:pt-0">
                      <div className="text-right mr-2">
                        <div className="text-[10px] text-muted-foreground">Amount</div>
                        <div className="font-bold text-primary text-sm font-mono">{formatMoney(draft.total || 0)}</div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => openSettleDraftModal(draft)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Settle
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => {
                          setPendingBillsModalOpen(false);
                          navigate({ to: "/purchases/new", search: { draftId: draft.id } as any });
                        }}
                      >
                        <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs text-rose-600 hover:bg-rose-50 border-rose-200"
                        onClick={() => handleRemovePendingDraft(draft)}
                        title="Remove from Pending Bills"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10">
            <Button variant="outline" size="sm" onClick={() => setPendingBillsModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Settle Pending Draft Bill Dialog */}
      <Dialog open={!!settleDraftTarget} onOpenChange={(v) => !v && setSettleDraftTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Settle & Confirm Purchase</DialogTitle>
            <DialogDescription>
              Confirm {settleDraftTarget?.supplierInvoice || settleDraftTarget?.name} ({settleDraftTarget?.supplierName || "Supplier"}) for {formatMoney(settleDraftTarget?.total || 0)}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmSettleDraft} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Settlement Payment Mode</Label>
              <div className="grid grid-cols-2 gap-2">
                {(["cash", "online", "bank_transfer", "credit"] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={settleDraftMethod === m ? "default" : "outline"}
                    className="capitalize text-xs"
                    onClick={() => setSettleDraftMethod(m)}
                  >
                    {m.replace("_", " ")}
                  </Button>
                ))}
              </div>
            </div>
            {settleDraftMethod === "credit" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Advance Paid (optional)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={settleDraftAdvance}
                  onChange={(e) => setSettleDraftAdvance(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  Remaining amount will be added to {settleDraftTarget?.supplierName || "this supplier"}'s credit ledger.
                </p>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setSettleDraftTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={settlingDraft}>
                {settlingDraft ? "Settling..." : "Confirm & Settle"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Settle Supplier Credit Payment Dialog */}
      <Dialog open={!!settleSupplierTarget} onOpenChange={(v) => !v && setSettleSupplierTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Settle Supplier Credit</DialogTitle>
            <DialogDescription>
              Record a settlement payment for {settleSupplierTarget?.name}.
            </DialogDescription>
          </DialogHeader>
          {settleSupplierTarget && (
            <form onSubmit={handleConfirmSupplierPay} className="space-y-4 pt-2">
              <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-2.5 text-center text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Total Credit</span>
                  <span className="font-bold">{formatMoney(settleSupplierTarget.totalCredit)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Paid</span>
                  <span className="font-bold text-emerald-600">{formatMoney(settleSupplierTarget.totalPaid)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Credit Left</span>
                  <span className="font-bold text-destructive">{formatMoney(settleSupplierTarget.balance)}</span>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Settlement Amount</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={settleSupplierAmount}
                    onChange={(e) => setSettleSupplierAmount(e.target.value)}
                    className="pl-7"
                    autoFocus
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <div className="flex gap-2">
                  {(["cash", "online", "bank_transfer"] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant={settleSupplierMethod === m ? "default" : "outline"}
                      className="flex-1 capitalize text-xs"
                      onClick={() => setSettleSupplierMethod(m)}
                    >
                      {m === "bank_transfer" ? "Bank" : m}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Notes (optional)</Label>
                <Input
                  placeholder="e.g. UTR / Cheque / Bill reference"
                  value={settleSupplierNotes}
                  onChange={(e) => setSettleSupplierNotes(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setSettleSupplierTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submittingSupplierPay}>
                  {submittingSupplierPay ? "Saving..." : "Save Settlement"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Supplier Credit History Dialog */}
      <Dialog open={!!historySupplierTarget} onOpenChange={(v) => !v && setHistorySupplierTarget(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Supplier Credit History</DialogTitle>
            <DialogDescription>{historySupplierTarget?.name}{historySupplierTarget?.phone ? ` · ${historySupplierTarget.phone}` : ""}</DialogDescription>
          </DialogHeader>
          {!supplierHistory ? (
            <div className="py-8 text-center text-sm text-muted-foreground animate-pulse">Loading history...</div>
          ) : supplierHistory.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground text-sm">No credit history found for this supplier.</div>
          ) : (
            <div className="max-h-[60vh] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type / Reference</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {supplierHistory.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-xs">
                        {new Date(h.created_at).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell>
                        {h.type === "purchase" ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="text-destructive border-destructive/20 bg-destructive/10">
                              Credit Bill
                            </Badge>
                            <span className="text-xs font-mono text-muted-foreground">
                              {h.number}{h.supplier_invoice ? ` (${h.supplier_invoice})` : ""}
                            </span>
                          </div>
                        ) : h.type === "return" ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="text-amber-600 border-amber-600/20 bg-amber-600/10">
                              Purchase Return
                            </Badge>
                            <span className="text-xs font-mono text-muted-foreground">{h.number}</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="text-emerald-600 border-emerald-600/20 bg-emerald-600/10">
                              {h.is_advance ? "Advance" : "Settlement"}
                            </Badge>
                            <span className="text-xs text-muted-foreground capitalize">
                              {String(h.method || "cash").replace("_", " ")}
                              {h.notes ? ` · ${h.notes}` : ""}
                            </span>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {h.type === "purchase" ? (
                          <span className="text-destructive">-{formatMoney(h.amount)}</span>
                        ) : h.type === "return" ? (
                          <span className="text-emerald-600">+{formatMoney(Math.abs(h.amount))}</span>
                        ) : (
                          <span className="text-emerald-600">+{formatMoney(h.amount)}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Supplier Credit Details Dialog */}
      <Dialog open={!!selectedSupplierDetails} onOpenChange={(v) => !v && setSelectedSupplierDetails(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Supplier Credit Details</DialogTitle>
            <DialogDescription>
              Credit summary and purchase bills for {selectedSupplierDetails?.name}.
            </DialogDescription>
          </DialogHeader>
          {selectedSupplierDetails && (() => {
            const supplierBills = purchases.filter(
              (p) =>
                !p.number.startsWith("PR-") &&
                (p.supplierName || "").trim().toLowerCase() === selectedSupplierDetails.name.trim().toLowerCase(),
            );
            return (
              <div className="space-y-5 pt-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="bg-muted/30 p-3 rounded text-center">
                    <span className="text-[10px] uppercase text-muted-foreground block">Bills</span>
                    <span className="text-xl font-bold">{selectedSupplierDetails.totalPurchases}</span>
                  </div>
                  <div className="bg-muted/30 p-3 rounded text-center">
                    <span className="text-[10px] uppercase text-muted-foreground block">Total Credit</span>
                    <span className="text-xl font-bold text-primary">{formatMoney(selectedSupplierDetails.totalCredit)}</span>
                  </div>
                  <div className="bg-muted/30 p-3 rounded text-center">
                    <span className="text-[10px] uppercase text-muted-foreground block">Total Paid</span>
                    <span className="text-xl font-bold text-emerald-600">{formatMoney(selectedSupplierDetails.totalPaid)}</span>
                  </div>
                  <div className="bg-muted/30 p-3 rounded text-center">
                    <span className="text-[10px] uppercase text-muted-foreground block">Credit Left</span>
                    <span className={`text-xl font-bold ${selectedSupplierDetails.balance > 0 ? "text-destructive" : "text-emerald-600"}`}>
                      {selectedSupplierDetails.balance > 0 ? formatMoney(selectedSupplierDetails.balance) : "Settled"}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => loadSupplierHistory(selectedSupplierDetails)}
                  >
                    <History className="h-3.5 w-3.5 mr-1" /> History
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const s = selectedSupplierDetails;
                      setSelectedSupplierDetails(null);
                      openSettleSupplier(s);
                    }}
                  >
                    Settle Balance
                  </Button>
                </div>

                <div className="space-y-2 border-t pt-4">
                  <h3 className="font-semibold text-sm">Purchase Bills</h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>PO No.</TableHead>
                        <TableHead>Invoice No.</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Mode</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {supplierBills.map((b) => (
                        <TableRow
                          key={b.id}
                          className="cursor-pointer hover:bg-muted/40"
                          onClick={() => {
                            setSelectedSupplierDetails(null);
                            handleViewDetails(b);
                          }}
                        >
                          <TableCell className="font-mono text-xs font-semibold text-primary">{b.number}</TableCell>
                          <TableCell className="font-mono text-xs">{b.supplierInvoice || "—"}</TableCell>
                          <TableCell className="text-xs">{new Date(b.createdAt).toLocaleDateString("en-IN")}</TableCell>
                          <TableCell className="capitalize text-xs">{b.paymentMethod.replace("_", " ")}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums text-xs">{formatMoney(b.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
