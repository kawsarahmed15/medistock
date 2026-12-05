import { createFileRoute, Link, useParams, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";
import {
  ArrowLeft,
  Package,
  History,
  ShoppingCart,
  IndianRupee,
  Trash2,
  Pencil,
  Plus,
  Edit,
  FileText,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { resolveBusinessCategory } from "@/features";
import {
  isTabOrCap,
  getPiecesPerStrip,
  formatStripPcDisplay,
  getPerPcPrice,
} from "@/lib/pack-utils";

function parsePack(packStr?: string) {
  if (!packStr) return { stockType: "other", stockPacks: "" };

  if (packStr.toUpperCase().endsWith("ML") && !packStr.includes("x") && !packStr.includes("X")) {
    const val = packStr.substring(0, packStr.length - 2).trim();
    return { stockType: "syp", stockPacks: val };
  }

  if (packStr.toUpperCase().endsWith("MG")) {
    const val = packStr.substring(0, packStr.length - 2).trim();
    return { stockType: "inj", stockPacks: val, stockUnits: "MG" };
  }

  if (packStr.toUpperCase().endsWith(" ML DROP")) {
    const val = packStr.substring(0, packStr.length - 8).trim();
    return { stockType: "drop", stockPacks: val };
  }

  if (packStr.toUpperCase().endsWith(" GM")) {
    const val = packStr.substring(0, packStr.length - 3).trim();
    return { stockType: "cream", stockPacks: val };
  }

  if (packStr.toUpperCase().endsWith("GM")) {
    const val = packStr.substring(0, packStr.length - 2).trim();
    return { stockType: "inj", stockPacks: val, stockUnits: "GM" };
  }

  if (
    packStr.includes("x") ||
    packStr.includes("X") ||
    packStr.includes("*") ||
    packStr.toUpperCase() === "CAP"
  ) {
    return { stockType: "tab", stockPacks: packStr };
  }

  return { stockType: "other", stockPacks: packStr };
}

export const Route = createFileRoute("/_app/inventory_/$id")({
  component: ProductDetails,
});

function ProductDetails() {
  const navigate = useNavigate();
  const { id } = useParams({ from: "/_app/inventory_/$id" });
  const { session } = useAuth();
  const isEmployee = Boolean(session?.isEmployee);
  const [product, setProduct] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Edit product dialog state (medicine general details only)
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<any>({
    name: "",
    category: "",
    stockType: "other",
    stockPacks: "",
    stockUnits: "",
    manufacturer: "",
    sku: "",
    taxPercent: "12",
    prescription: false,
    baseUnit: "Unit",
    packUnit: "Pack",
    conversionFactor: "1",
    packPrice: "",
    packCostPrice: "",
  });

  // Batch dialog state
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<any>(null); // null means creating
  const [confirmingBatchChange, setConfirmingBatchChange] = useState(false);
  const [batchForm, setBatchForm] = useState<any>({
    batchNo: "",
    expiryDate: "",
    purchasePrice: "",
    mrp: "",
    sellingPrice: "",
    availableQty: "",
    sku: "",
  });

  async function loadData() {
    try {
      const pRes = await apiRequest(`/products/${id}`, { auth: true });
      setProduct(pRes);

      try {
        const hRes = await apiRequest(`/products/${id}/history`, { auth: true });
        setHistory(Array.isArray(hRes) ? hRes : []);
      } catch (hErr) {
        console.warn("Could not load product history:", hErr);
        setHistory([]);
      }
    } catch (err: any) {
      console.error("Failed to load product details:", err);
      toast.error(err?.message || "Failed to load product details");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [id]);

  useEffect(() => {
    if (!batchDialogOpen || !confirmingBatchChange) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setConfirmingBatchChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [batchDialogOpen, confirmingBatchChange]);

  const startEdit = () => {
    setEditForm({
      name: product.name,
      category: product.category,
      ...parsePack(product.pack),
      manufacturer: product.manufacturer ?? "",
      sku: product.sku ?? "",
      taxPercent: String(product.tax_percent ?? 0),
      prescription: !!product.prescription,
      baseUnit: product.base_unit ?? "Unit",
      packUnit: product.pack_unit ?? "Pack",
      conversionFactor: String(product.conversion_factor ?? 1),
      packPrice: product.pack_price != null ? String(product.pack_price) : "",
      packCostPrice: product.pack_cost_price != null ? String(product.pack_cost_price) : "",
    });
    setEditOpen(true);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let packValue: string | undefined = undefined;
    if (editForm.stockType === "tab" || editForm.stockType === "cap" || editForm.stockType === "other") {
      if (editForm.stockPacks) {
        packValue = editForm.stockPacks;
      }
    } else if (editForm.stockType === "syp") {
      if (editForm.stockPacks) {
        packValue = `${editForm.stockPacks}ML`;
      }
    } else if (editForm.stockType === "inj") {
      if (editForm.stockPacks) {
        packValue = `${editForm.stockPacks}${editForm.stockUnits || "ML"}`;
      }
    } else if (editForm.stockType === "cream") {
      if (editForm.stockPacks) {
        packValue = `${editForm.stockPacks} GM`;
      }
    } else if (editForm.stockType === "drop") {
      if (editForm.stockPacks) {
        packValue = `${editForm.stockPacks} ML Drop`;
      }
    }

    const payload = {
      name: editForm.name.trim().toUpperCase(),
      category: editForm.category.trim().toUpperCase() || "GENERAL",
      pack: packValue || null,
      manufacturer: editForm.manufacturer.trim() ? editForm.manufacturer.trim().toUpperCase() : null,
      sku: editForm.sku.trim() || null,
      taxPercent: Number(editForm.taxPercent) || 0,
      prescription: editForm.prescription ? 1 : 0,
      baseUnit: editForm.baseUnit.trim() || "Unit",
      packUnit: editForm.packUnit.trim() || "Pack",
      conversionFactor: Number(editForm.conversionFactor) || 1,
      packPrice: editForm.packPrice === "" ? null : Number(editForm.packPrice),
      packCostPrice: editForm.packCostPrice === "" ? null : Number(editForm.packCostPrice),
    };

    setSubmitting(true);
    try {
      await apiRequest(`/products/${id}`, {
        method: "PATCH",
        body: payload,
        auth: true,
      });
      toast.success("Product updated successfully");
      setEditOpen(false);
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update product");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    const totalStock = product?.batches && product.batches.length > 0
      ? product.batches.reduce((sum: number, b: any) => sum + (Number(b.available_qty || b.stock) || 0), 0)
      : (Number(product?.stock) || 0);

    if (totalStock > 0) {
      toast.error("Cannot delete product with active stock. Stock must be 0 to delete.");
      return;
    }

    if (!confirm(`Are you sure you want to delete ${product?.name}? This action cannot be undone.`)) return;
    try {
      await apiRequest(`/products/${id}`, { method: "DELETE", auth: true });
      toast.success("Product deleted successfully");
      navigate({ to: "/inventory" });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete product");
    }
  };

  // Batch operations
  const openAddBatch = () => {
    setEditingBatch(null);
    setConfirmingBatchChange(false);
    setBatchForm({
      batchNo: "",
      expiryDate: "",
      purchasePrice: "",
      mrp: "",
      sellingPrice: "",
      availableQty: "",
      sku: "",
    });
    setBatchDialogOpen(true);
  };

  const openEditBatch = (batch: any) => {
    setEditingBatch(batch);
    setConfirmingBatchChange(false);
    if (product) {
      setEditForm({
        name: product.name || "",
        category: product.category || "",
        ...parsePack(product.pack),
        manufacturer: product.manufacturer ?? "",
        sku: product.sku ?? "",
        taxPercent: String(product.tax_percent ?? 0),
        prescription: !!product.prescription,
        baseUnit: product.base_unit ?? "Unit",
        packUnit: product.pack_unit ?? "Pack",
        conversionFactor: String(product.conversion_factor ?? 1),
        packPrice: product.pack_price != null ? String(product.pack_price) : "",
        packCostPrice: product.pack_cost_price != null ? String(product.pack_cost_price) : "",
      });
    }
    setBatchForm({
      batchNo: batch.batch_no || "",
      expiryDate: (() => {
        if (!batch.expiry_date) return "";
        const dateObj = new Date(batch.expiry_date);
        const mm = String(dateObj.getMonth() + 1).padStart(2, "0");
        const yy = String(dateObj.getFullYear()).substring(2);
        return `${mm}/${yy}`;
      })(),
      purchasePrice: String(batch.purchase_price || 0),
      mrp: String(batch.mrp || 0),
      sellingPrice: String(batch.selling_price || 0),
      availableQty: String(batch.available_qty || 0),
      sku: batch.sku || "",
    });
    setBatchDialogOpen(true);
  };

  const executeSaveBatch = async () => {
    // Expiry conversion helper (from MM/YY or YYYY-MM-DD to YYYY-MM-DD)
    const formattedExpiry = (() => {
      const exp = batchForm.expiryDate.trim();
      if (exp.includes("/")) {
        const parts = exp.split("/");
        if (parts.length === 2) {
          const month = parseInt(parts[0], 10);
          const year = 2000 + parseInt(parts[1], 10);
          const lastDay = new Date(year, month, 0).getDate();
          return `${year}-${month.toString().padStart(2, "0")}-${lastDay.toString().padStart(2, "0")}`;
        }
      }
      return exp;
    })();

    const payload = {
      batchNo: batchForm.batchNo.trim().toUpperCase(),
      expiryDate: formattedExpiry,
      purchasePrice: Number(batchForm.purchasePrice) || 0,
      mrp: Number(batchForm.mrp) || 0,
      sellingPrice: Number(batchForm.sellingPrice) || 0,
      availableQty: Number(batchForm.availableQty) || 0,
      sku: batchForm.sku ? batchForm.sku.trim().toUpperCase() : null,
    };

    setSubmitting(true);
    try {
      if (editingBatch) {
        if (!editForm.name.trim()) {
          toast.error("Product name is required");
          setSubmitting(false);
          return;
        }
        let packValue: string | undefined = undefined;
        if (editForm.stockType === "tab" || editForm.stockType === "cap" || editForm.stockType === "other") {
          if (editForm.stockPacks) packValue = editForm.stockPacks;
        } else if (editForm.stockType === "syp") {
          if (editForm.stockPacks) packValue = `${editForm.stockPacks}ML`;
        } else if (editForm.stockType === "inj") {
          if (editForm.stockPacks) packValue = `${editForm.stockPacks}${editForm.stockUnits || "ML"}`;
        } else if (editForm.stockType === "cream") {
          if (editForm.stockPacks) packValue = `${editForm.stockPacks} GM`;
        } else if (editForm.stockType === "drop") {
          if (editForm.stockPacks) packValue = `${editForm.stockPacks} ML Drop`;
        }

        const productPayload = {
          name: editForm.name.trim().toUpperCase(),
          category: editForm.category.trim().toUpperCase() || "GENERAL",
          pack: packValue || null,
          manufacturer: editForm.manufacturer.trim() ? editForm.manufacturer.trim().toUpperCase() : null,
          taxPercent: Number(editForm.taxPercent) || 0,
          prescription: editForm.prescription ? 1 : 0,
          baseUnit: editForm.baseUnit.trim() || "Unit",
          packUnit: editForm.packUnit.trim() || "Pack",
          conversionFactor: Number(editForm.conversionFactor) || 1,
        };

        await apiRequest(`/products/${id}`, {
          method: "PATCH",
          body: productPayload,
          auth: true,
        });

        await apiRequest(`/products/batches/${editingBatch.id}`, {
          method: "PATCH",
          body: payload,
          auth: true,
        });
        toast.success("Product & batch updated successfully");
      } else {
        // Add new batch
        await apiRequest(`/products/${id}/batches`, {
          method: "POST",
          body: payload,
          auth: true,
        });
        toast.success("Batch created successfully");
      }
      setConfirmingBatchChange(false);
      setBatchDialogOpen(false);
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to save product details");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchForm.batchNo.trim()) return toast.error("Batch number is required");
    if (!batchForm.expiryDate.trim()) return toast.error("Expiry date is required");

    const batchNoChanged =
      editingBatch &&
      batchForm.batchNo.trim().toUpperCase() !== (editingBatch.batch_no || "").trim().toUpperCase();

    if (batchNoChanged) {
      setConfirmingBatchChange(true);
      return;
    }

    await executeSaveBatch();
  };

  const handleDeleteBatch = async (batchId: string, batchNo: string) => {
    if (!confirm(`Are you sure you want to delete batch ${batchNo}?`)) return;
    try {
      await apiRequest(`/products/batches/${batchId}`, {
        method: "DELETE",
        auth: true,
      });
      toast.success("Batch deleted successfully");
      loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete batch");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="text-center mt-12">
        <h2 className="text-2xl font-bold">Product not found</h2>
        <Link to="/inventory" className="text-primary hover:underline mt-4 inline-block">
          Return to Inventory
        </Link>
      </div>
    );
  }

  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";
  const pps = getPiecesPerStrip(product.pack, undefined, product.conversionFactor);
  const isProductTabOrCap = isRetailer && (pps > 1 || isTabOrCap(product.pack, undefined, product.name));

  const totalStock = product.batches
    ? product.batches.reduce((sum: number, b: any) => sum + (Number(b.available_qty) || 0), 0)
    : 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header Panel */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-background p-4 rounded-lg border shadow-soft">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-full"
            title="Back (Esc)"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.state?.__TSR_index > 0) {
                window.history.back();
              } else {
                navigate({ to: "/inventory" });
              }
            }}
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{product.name}</h1>
            <p className="text-sm text-muted-foreground">{product.category}</p>
          </div>
        </div>
        {!isEmployee && (
          <div className="flex gap-2">
            <Button
              variant="destructive"
              onClick={handleDelete}
              className="gap-2 shadow-soft hover:bg-destructive/90"
            >
              <Trash2 className="w-4 h-4" /> Delete Product
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left column details */}
        <div className="md:col-span-1 space-y-6">
          <Card className="shadow-soft">
            <CardHeader className="py-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Package className="w-4 h-4 text-primary" />
                Product Stock Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="text-3xl font-bold">
                {isRetailer && isProductTabOrCap ? (
                  formatStripPcDisplay(totalStock, pps)
                ) : (
                  <>
                    {totalStock}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {product.base_unit || "Unit"}s total
                    </span>
                  </>
                )}
              </div>
              {product.conversion_factor > 1 && !isRetailer && (
                <div className="text-xs text-muted-foreground border-t pt-2">
                  Packs Equivalent: <span className="font-semibold text-foreground">{Math.floor(totalStock / product.conversion_factor)} {product.pack_unit || "Pack"}s</span>, and {totalStock % product.conversion_factor} {product.base_unit || "Unit"}s
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardHeader className="py-4">
              <CardTitle className="text-sm font-semibold">Medicine Specifications</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Manufacturer</span>
                <span className="font-semibold">{product.manufacturer ?? "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tax rate (GST)</span>
                <span className="font-semibold">{Number(product.tax_percent || 0).toFixed(1)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Packing unit</span>
                <span className="font-semibold">{product.pack ?? "Unit"}</span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right column batches table */}
        <div className="md:col-span-2 space-y-6">
          <Card className="shadow-soft">
            <CardHeader className="py-4 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold">Product Batches</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(!product.batches || product.batches.length === 0) ? (
                <div className="text-center text-muted-foreground py-10 text-xs font-medium">
                  No active batches for this medicine.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Batch No</TableHead>
                      <TableHead className="text-xs">HSN Code</TableHead>
                      <TableHead className="text-xs">Expiry</TableHead>
                      <TableHead className="text-right text-xs">Stock</TableHead>
                      {!isEmployee && <TableHead className="text-right text-xs">Purchase Price</TableHead>}
                      <TableHead className="text-right text-xs">Selling Price</TableHead>
                      <TableHead className="text-right text-xs">MRP</TableHead>
                      {!isEmployee && <TableHead className="text-right text-xs">Actions</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {product.batches.map((b: any) => {
                      const expDate = new Date(b.expiry_date);
                      const isExpired = expDate.getTime() < Date.now();
                      return (
                        <TableRow key={b.id}>
                          <TableCell className="font-semibold text-xs uppercase">
                            {Number(b.available_qty || 0) <= 0 || !b.batch_no || b.batch_no === "DEFAULT" ? "—" : String(b.batch_no).toUpperCase()}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {Number(b.available_qty || 0) <= 0 ? "—" : (b.sku || "—")}
                          </TableCell>
                           <TableCell className="text-xs">
                            <span className={isExpired ? "text-red-500 font-semibold" : ""}>
                              {(() => {
                                const mm = String(expDate.getMonth() + 1).padStart(2, "0");
                                const yy = String(expDate.getFullYear()).substring(2);
                                return `${mm}/${yy}`;
                              })()}
                              {isExpired ? " (Expired)" : ""}
                            </span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-xs font-medium">
                            {isRetailer && isProductTabOrCap ? (
                              formatStripPcDisplay(b.available_qty, pps)
                            ) : (
                              b.available_qty
                            )}
                          </TableCell>
                          {!isEmployee && (
                            <TableCell className="text-right tabular-nums text-xs">
                              {Number(b.purchase_price) > 0 ? (
                                <>
                                  ₹{(Math.round((Number(b.purchase_price) / (1 + Number(product.tax_percent) / 100)) * 100) / 100).toFixed(2)}
                                  {Number(product.tax_percent) > 0 ? (
                                    <span className="text-[10px] text-muted-foreground"> +{Number(product.tax_percent)}% GST</span>
                                  ) : null}
                                  {isRetailer && isProductTabOrCap && (
                                    <span className="text-[10px] text-muted-foreground block">
                                      ≈ ₹{getPerPcPrice(Number(b.purchase_price), pps).toFixed(2)}/pc
                                    </span>
                                  )}
                                </>
                              ) : "—"}
                            </TableCell>
                          )}
                          <TableCell className="text-right tabular-nums text-xs">
                            ₹{Number(b.selling_price).toFixed(2)}
                            {Number(product.tax_percent) > 0 ? (
                              <span className="text-[10px] text-muted-foreground"> +{Number(product.tax_percent)}% GST</span>
                            ) : null}
                            {isRetailer && isProductTabOrCap && (
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block font-medium">
                                ≈ ₹{getPerPcPrice(Number(b.selling_price), pps).toFixed(2)}/pc
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-xs">
                            ₹{Number(b.mrp).toFixed(2)}
                            {isRetailer && isProductTabOrCap && (
                              <span className="text-[10px] text-muted-foreground block">
                                ≈ ₹{getPerPcPrice(Number(b.mrp), pps).toFixed(2)}/pc
                              </span>
                            )}
                          </TableCell>
                          {!isEmployee && (
                            <TableCell className="text-right flex items-center justify-end gap-1.5 py-2">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-primary hover:text-primary"
                                onClick={() => openEditBatch(b)}
                                title="Edit batch"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={() => handleDeleteBatch(b.id, b.batch_no)}
                                title="Delete batch"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* Timeline audit log history */}
          <Card className="shadow-soft">
            <CardHeader className="py-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <History className="w-4 h-4 text-primary" />
                Audit Logs
              </CardTitle>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <div className="text-center text-muted-foreground py-8 text-xs">
                  No stock logs recorded yet.
                </div>
              ) : (
                <div className="max-h-[300px] overflow-y-auto pr-2 scrollbar-thin">
                  <div className="relative border-l border-border ml-3 space-y-6 pb-4 pt-1">
                    {history.map((record: any) => {
                      const isDeduction = record.action === "sale" || record.action === "stock_out";
                      const qtyVal = Math.abs(Number(record.quantity || 0));
                      const displayQtyStr = isDeduction ? `-${qtyVal}` : `+${qtyVal}`;

                      const isRestored =
                        (record.action === "stock_in" || record.action === "adjustment") &&
                        (record.notes?.toLowerCase().includes("restored") ||
                          record.notes?.toLowerCase().includes("deleted") ||
                          record.notes?.toLowerCase().includes("cancel"));

                      const actionLabel = isRestored
                        ? "Stock Restored"
                        : record.action === "sale"
                        ? "Sale"
                        : record.action === "return"
                        ? "Sale Return"
                        : record.action === "purchase"
                        ? "Purchase"
                        : record.action === "stock_out"
                        ? "Stock Out"
                        : record.action === "stock_in"
                        ? "Stock In"
                        : record.action.replace("_", " ");

                      // Extract invoice / PO / reference / bill number
                      const invNo =
                        record.invoice_no ||
                        record.invoiceNo ||
                        record.notes?.match(/(?:INV|SR|PO|PR|INIT|ADJ|BATCH|REF|IN|OUT)-[A-Za-z0-9-]+/i)?.[0] ||
                        null;

                      return (
                        <div key={record.id} className="relative pl-6">
                          <div
                            className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-background ${
                              isDeduction
                                ? "bg-rose-500"
                                : isRestored
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`}
                          />
                          <div className="flex justify-between items-start mb-1 text-xs">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold capitalize">
                                {actionLabel}
                              </span>
                              <span
                                className={`font-bold ${
                                  isDeduction
                                    ? "text-rose-500"
                                    : isRestored
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-emerald-500"
                                }`}
                              >
                                {displayQtyStr}
                              </span>
                              {invNo ? (
                                isRestored ? (
                                  <span
                                    className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30 font-bold transition-colors shadow-xs"
                                    title={`Stock restored back to inventory from deleted invoice ${invNo}`}
                                  >
                                    <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    Restored from {invNo} (Deleted Bill)
                                  </span>
                                ) : invNo.startsWith("INV-") ? (
                                  record.bill_id ? (
                                    <Link
                                      to="/bills/$id"
                                      params={{ id: record.bill_id }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to open this sales bill"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Bill #: {invNo}
                                    </Link>
                                  ) : (
                                    <Link
                                      to="/bills"
                                      search={{ status: "completed", q: invNo }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to view sales bill"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Bill #: {invNo}
                                    </Link>
                                  )
                                ) : invNo.startsWith("SR-") ? (
                                  record.bill_id ? (
                                    <Link
                                      to="/bills/$id"
                                      params={{ id: record.bill_id }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to open this sale return bill"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Return Bill #: {invNo}
                                    </Link>
                                  ) : (
                                    <Link
                                      to="/bills"
                                      search={{ status: "returns", q: invNo }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to view sale return bill"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Return Bill #: {invNo}
                                    </Link>
                                  )
                                ) : invNo.startsWith("PO-") ? (
                                  record.purchase_id ? (
                                    <Link
                                      to="/purchases/$id"
                                      params={{ id: record.purchase_id }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-800 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to open this purchase bill"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Purchase Bill #: {invNo}
                                    </Link>
                                  ) : (
                                    <Link
                                      to="/purchases"
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-800 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to view purchase order"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Purchase Bill #: {invNo}
                                    </Link>
                                  )
                                ) : invNo.startsWith("PR-") ? (
                                  record.purchase_id ? (
                                    <Link
                                      to="/purchases/$id"
                                      params={{ id: record.purchase_id }}
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-800 dark:text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to open this purchase return"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Purchase Return #: {invNo}
                                    </Link>
                                  ) : (
                                    <Link
                                      to="/purchases"
                                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-800 dark:text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 font-bold transition-colors shadow-xs"
                                      title="Click to view purchase return"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Purchase Return #: {invNo}
                                    </Link>
                                  )
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-muted text-foreground border border-border/80 font-bold">
                                    <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                                    Bill / Ref #: {invNo}
                                  </span>
                                )
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground">
                                  Ref: Manual / ERP
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(record.created_at).toLocaleString()}
                            </span>
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            Balance total stock: <span className="font-semibold text-foreground">{record.balance}</span>
                            {record.action === "sale" ? (
                              <p className="mt-1 text-foreground font-medium">
                                Customer:{" "}
                                <span className="font-semibold">
                                  {record.customer_name ||
                                    (record.notes?.startsWith("Sale to ")
                                      ? record.notes.replace(/^Sale to\s+/i, "").replace(/\s*\([^)]*\)\s*$/, "")
                                      : null) ||
                                    "Walk-in Customer"}
                                </span>
                              </p>
                            ) : (
                              <>
                                {record.customer_name && (
                                  <p className="mt-1 text-foreground font-medium">
                                    Customer: <span className="font-semibold">{record.customer_name}</span>
                                  </p>
                                )}
                                {record.supplier_name && (
                                  <p className="mt-1 text-foreground font-medium">
                                    Supplier: <span className="font-semibold">{record.supplier_name}</span>
                                  </p>
                                )}
                                {record.notes && (
                                  <p className="mt-1 text-foreground italic">"{record.notes}"</p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Add / Edit Batch Modal */}
      <Dialog
        open={batchDialogOpen}
        onOpenChange={(open) => {
          setBatchDialogOpen(open);
          if (!open) {
            setConfirmingBatchChange(false);
          }
        }}
      >
        <DialogContent className={editingBatch ? "sm:max-w-xl max-h-[90vh] overflow-y-auto" : "sm:max-w-md max-w-sm"}>
          <DialogHeader>
            <DialogTitle className="text-base">
              {confirmingBatchChange
                ? "Confirm Batch Number Change"
                : editingBatch
                ? "Product Edit Master"
                : "Add New Batch"}
            </DialogTitle>
            {confirmingBatchChange && (
              <DialogDescription className="text-xs text-muted-foreground">
                Please review and confirm before making changes to the batch number.
              </DialogDescription>
            )}
          </DialogHeader>

          {confirmingBatchChange ? (
            <div className="space-y-4 py-1">
              <div className="rounded-lg border border-amber-300/80 bg-amber-500/10 p-3.5 text-foreground">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-amber-900 dark:text-amber-300">
                      Batch Number Modification Confirmation
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      You are changing the batch number for <strong className="text-foreground">{product?.name}</strong>.
                      Please verify the updated batch details below before applying the changes.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border bg-muted/40 p-3.5 space-y-2.5 text-xs">
                <div className="flex justify-between items-center py-1 border-b border-border/50">
                  <span className="text-muted-foreground font-medium">Medicine</span>
                  <span className="font-semibold text-right max-w-[200px] truncate">{product?.name}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-border/50">
                  <span className="text-muted-foreground font-medium">Current Batch Number</span>
                  <span className="font-mono font-medium line-through text-destructive bg-destructive/10 px-2 py-0.5 rounded">
                    {editingBatch?.batch_no || "—"}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-border/50">
                  <span className="text-muted-foreground font-medium">New Batch Number</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded">
                    {batchForm.batchNo.trim().toUpperCase()}
                  </span>
                </div>
                {batchForm.sellingPrice !== "" && Number(batchForm.sellingPrice) !== Number(editingBatch?.selling_price) && (
                  <div className="flex justify-between items-center py-1 border-b border-border/50">
                    <span className="text-muted-foreground font-medium">Selling Price Change</span>
                    <span className="font-medium">
                      ₹{Number(editingBatch?.selling_price || 0).toFixed(2)} → <strong className="text-foreground font-semibold">₹{Number(batchForm.sellingPrice).toFixed(2)}</strong>
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center py-1">
                  <span className="text-muted-foreground font-medium">Available Stock</span>
                  <span className="font-medium font-mono">{editingBatch?.available_qty || 0}</span>
                </div>
              </div>

              <div className="text-[11px] text-muted-foreground bg-muted/20 p-2 rounded">
                Note: This will update the batch identification for this product in your inventory records.
              </div>

              <DialogFooter className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmingBatchChange(false)}
                  disabled={submitting}
                >
                  Back to Edit
                </Button>
                <Button
                  type="button"
                  onClick={executeSaveBatch}
                  disabled={submitting}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-medium"
                >
                  {submitting ? "Saving Changes..." : "Confirm & Save Changes"}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleBatchSubmit} className="space-y-4">
              {editingBatch && (
                <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                  <div className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Product Information
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Product Name</Label>
                    <Input
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value.toUpperCase() })}
                      placeholder="Product Name"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Category</Label>
                      <Input
                        value={editForm.category}
                        onChange={(e) => setEditForm({ ...editForm, category: e.target.value.toUpperCase() })}
                        placeholder="e.g. GENERAL"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Manufacturer</Label>
                      <Input
                        value={editForm.manufacturer}
                        onChange={(e) => setEditForm({ ...editForm, manufacturer: e.target.value.toUpperCase() })}
                        placeholder="Manufacturer"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Stock Type</Label>
                      <select
                        className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        value={editForm.stockType}
                        onChange={(e) => {
                          const type = e.target.value;
                          setEditForm({
                            ...editForm,
                            stockType: type,
                            stockPacks: "",
                            stockUnits: type === "inj" ? "ML" : "",
                          });
                        }}
                      >
                        <option value="other">General / Other</option>
                        <option value="tab">Tablet (Tab)</option>
                        <option value="cap">Capsule (Cap)</option>
                        <option value="syp">Syrup (Syp)</option>
                        <option value="inj">Injection (Inj)</option>
                        <option value="cream">Cream</option>
                        <option value="drop">Drop</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">
                        {editForm.stockType === "inj" ? "Pack Measure" : "Packing Unit / Pack"}
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={editForm.stockPacks}
                          onChange={(e) => setEditForm({ ...editForm, stockPacks: e.target.value })}
                          placeholder="e.g. 10X10, 100"
                        />
                        {editForm.stockType === "inj" && (
                          <select
                            className="flex h-9 w-20 items-center justify-between rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm"
                            value={editForm.stockUnits || "ML"}
                            onChange={(e) => setEditForm({ ...editForm, stockUnits: e.target.value })}
                          >
                            <option value="ML">ML</option>
                            <option value="MG">MG</option>
                            <option value="GM">GM</option>
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">GST %</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editForm.taxPercent}
                        onChange={(e) => setEditForm({ ...editForm, taxPercent: e.target.value })}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Base Unit</Label>
                      <Input
                        value={editForm.baseUnit}
                        onChange={(e) => setEditForm({ ...editForm, baseUnit: e.target.value })}
                        placeholder="Unit"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Conv. Factor</Label>
                      <Input
                        type="number"
                        min="1"
                        value={editForm.conversionFactor}
                        onChange={(e) => setEditForm({ ...editForm, conversionFactor: e.target.value })}
                        placeholder="1"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-md border bg-background px-3 py-2">
                    <span className="text-xs font-medium">Prescription Required (Rx)</span>
                    <Switch
                      checked={Boolean(editForm.prescription)}
                      onCheckedChange={(v) => setEditForm({ ...editForm, prescription: v })}
                    />
                  </div>
                </div>
              )}

              {editingBatch && (
                <div className="text-xs font-semibold text-primary uppercase tracking-wider">
                  Batch & Pricing Details
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Batch Number</Label>
                  {editingBatch && (
                    <span className="text-[10px] text-muted-foreground font-normal">
                      (Editable)
                    </span>
                  )}
                </div>
                <Input
                  value={batchForm.batchNo}
                  onChange={(e) => setBatchForm({ ...batchForm, batchNo: e.target.value.toUpperCase() })}
                  placeholder="e.g. ABC123XYZ"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Expiry Date (MM/YY or YYYY-MM-DD)</Label>
                <Input
                  value={batchForm.expiryDate}
                  onChange={(e) => {
                    let val = e.target.value.replace(/[^\d/-]/g, "");
                    if (val.length === 2 && !val.includes("/") && !val.includes("-")) {
                      val = val + "/";
                    }
                    setBatchForm({ ...batchForm, expiryDate: val });
                  }}
                  placeholder="e.g. 10/28 or 2028-10-31"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">HSN Code</Label>
                <Input
                  value={batchForm.sku}
                  onChange={(e) => setBatchForm({ ...batchForm, sku: e.target.value.toUpperCase() })}
                  placeholder="e.g. 3004"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {editingBatch ? "Purchase Price (Landed incl. GST)" : "Purchase Price (PTR)"}
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={batchForm.purchasePrice}
                    onChange={(e) => setBatchForm({ ...batchForm, purchasePrice: e.target.value })}
                    placeholder="₹0.00"
                  />
                  {editingBatch && Number(batchForm.purchasePrice) > 0 && (
                    <span className="text-[10px] text-muted-foreground block">
                      Base PTR (excl. GST): ₹
                      {(
                        Math.round(
                          (Number(batchForm.purchasePrice) / (1 + (Number(editForm.taxPercent) || 0) / 100)) * 100,
                        ) / 100
                      ).toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Selling Price</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={batchForm.sellingPrice}
                    onChange={(e) => setBatchForm({ ...batchForm, sellingPrice: e.target.value })}
                    placeholder="₹0.00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">MRP</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={batchForm.mrp}
                    onChange={(e) => setBatchForm({ ...batchForm, mrp: e.target.value })}
                    placeholder="₹0.00"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Available Stock Qty</Label>
                  <Input
                    type="number"
                    min="0"
                    value={batchForm.availableQty}
                    onChange={(e) => setBatchForm({ ...batchForm, availableQty: e.target.value })}
                    placeholder="e.g. 100"
                    required
                  />
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="ghost" onClick={() => setBatchDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Saving..." : editingBatch ? "Save Changes" : "Save Batch"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
