import { useEffect, useState } from "react";
import { History, X, Clock, AlertCircle, FileText } from "lucide-react";
import { billsStore, type BillVersion } from "@/lib/storage";
import { cn } from "@/lib/utils";

interface BillVersionHistoryModalProps {
  open: boolean;
  billId: string;
  billNumber: string;
  onClose: () => void;
}

function formatMoney(n: number) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(n);
}

export function BillVersionHistoryModal({
  open,
  billId,
  billNumber,
  onClose,
}: BillVersionHistoryModalProps) {
  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<BillVersion[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !billId) return;
    let active = true;
    setLoading(true);
    setError(null);

    billsStore
      .getVersions(billId)
      .then((res) => {
        if (!active) return;
        setVersions(Array.isArray(res?.versions) ? res.versions : []);
        setSelectedIdx(0);
        setLoading(false);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || "Failed to load version history");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, billId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(Math.max(0, versions.length - 1), i + 1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, versions.length, onClose]);

  if (!open) return null;

  const selected = versions[selectedIdx] || null;
  const snapshot = selected?.snapshot || null;
  const snapItems = snapshot?.items || [];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-4 select-none"
      onClick={onClose}
    >
      <div
        className="bg-card text-card-foreground rounded-xl shadow-2xl border border-border w-full max-w-4xl flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Version History for ${billNumber}`}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <History className="h-5 w-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-black tracking-wide flex flex-wrap items-center gap-2">
                <span>Sale Invoice Version History &amp; Audit Log</span>
                <span className="bg-amber-400 text-slate-950 px-2 py-0.5 rounded text-xs font-mono font-black">
                  #{billNumber}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Archived snapshots captured before each edit. Live stock &amp; totals reflect the latest bill.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1.5 rounded hover:bg-slate-800 transition cursor-pointer"
            title="Close (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-[260px]">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center p-12 text-muted-foreground">
              <Clock className="h-8 w-8 mb-2 animate-pulse text-amber-500" />
              <p className="text-xs font-semibold">Loading historical bill snapshots…</p>
            </div>
          ) : error ? (
            <div className="flex-1 p-8 text-center flex flex-col items-center justify-center text-destructive">
              <AlertCircle className="h-8 w-8 mb-2" />
              <p className="text-sm font-bold">Error loading versions</p>
              <p className="text-xs text-muted-foreground mt-1">{error}</p>
            </div>
          ) : versions.length === 0 ? (
            <div className="flex-1 p-12 text-center text-muted-foreground flex flex-col items-center justify-center">
              <FileText className="h-10 w-10 mb-2 opacity-50" />
              <h3 className="text-sm font-bold text-foreground">No Previous Edit History</h3>
              <p className="text-xs max-w-sm mt-1">
                This bill is still on its original version (v1) and has never been modified after creation.
              </p>
            </div>
          ) : (
            <>
              {/* Left Version List */}
              <div className="w-full md:w-72 bg-muted/30 border-b md:border-b-0 md:border-r border-border p-3 overflow-y-auto space-y-2 shrink-0 max-h-48 md:max-h-none">
                <div className="text-[10px] font-black uppercase text-muted-foreground tracking-wider px-1">
                  Archived Versions ({versions.length})
                </div>
                {versions.map((v, idx) => {
                  const isActive = idx === selectedIdx;
                  const dt = v.createdAt ? new Date(v.createdAt).toLocaleString("en-IN") : "Unknown date";
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={cn(
                        "w-full text-left p-2.5 rounded-lg border transition cursor-pointer text-xs",
                        isActive
                          ? "bg-primary text-primary-foreground border-primary shadow-sm"
                          : "bg-card text-foreground border-border hover:bg-muted"
                      )}
                    >
                      <div className="flex items-center justify-between font-bold mb-1">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "w-2 h-2 rounded-full",
                              isActive ? "bg-amber-300" : "bg-muted-foreground/50"
                            )}
                          />
                          Version {v.versionNumber}{" "}
                          {v.versionNumber === 1 ? "(Original)" : "(Edited)"}
                        </span>
                        <span className="font-mono text-[11px]">
                          {formatMoney(Number(v.snapshot?.total || 0))}
                        </span>
                      </div>
                      <div
                        className={cn(
                          "text-[10px] truncate",
                          isActive ? "text-primary-foreground/80" : "text-muted-foreground"
                        )}
                      >
                        {dt}
                      </div>
                      {v.editedBy && (
                        <div
                          className={cn(
                            "text-[10px] mt-0.5 truncate",
                            isActive ? "text-primary-foreground/90" : "text-muted-foreground"
                          )}
                        >
                          Saved before edit by: <strong>{v.editedBy}</strong>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right Snapshot Detail */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {selected && snapshot ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-border">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-extrabold text-sm text-primary">
                            {snapshot.number}
                          </span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700">
                            Snapshot v{selected.versionNumber}
                          </span>
                        </div>
                        {selected.editReason && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Reason: <span className="text-foreground font-medium">{selected.editReason}</span>
                          </p>
                        )}
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-muted-foreground">
                          Customer:{" "}
                          <strong className="text-foreground">
                            {snapshot.customerName || "Walk-in Customer"}
                          </strong>
                        </div>
                        <div className="text-muted-foreground uppercase">
                          Payment: <strong className="text-primary">{snapshot.paymentMethod}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="border border-border rounded-lg overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="bg-muted/50 text-muted-foreground uppercase text-[10px]">
                          <tr>
                            <th className="py-2 px-2 text-center w-8">#</th>
                            <th className="py-2 px-2 text-left">Medicine</th>
                            <th className="py-2 px-2 text-left">Batch</th>
                            <th className="py-2 px-2 text-right">Qty</th>
                            <th className="py-2 px-2 text-right">Free</th>
                            <th className="py-2 px-2 text-right">Rate</th>
                            <th className="py-2 px-2 text-right">GST%</th>
                            <th className="py-2 px-2 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {snapItems.map((it, i) => (
                            <tr key={i} className="hover:bg-muted/20">
                              <td className="py-2 px-2 text-center text-muted-foreground">{i + 1}</td>
                              <td className="py-2 px-2 font-medium">{it.name}</td>
                              <td className="py-2 px-2 font-mono uppercase text-[10px] text-muted-foreground">
                                {it.batch || "-"}
                              </td>
                              <td className="py-2 px-2 text-right font-mono">{Number(it.qty || 0)}</td>
                              <td className="py-2 px-2 text-right font-mono text-muted-foreground">
                                {Number(it.freeQty || 0)}
                              </td>
                              <td className="py-2 px-2 text-right font-mono">
                                {Number(it.price || 0).toFixed(2)}
                              </td>
                              <td className="py-2 px-2 text-right font-mono text-muted-foreground">
                                {Number(it.taxPercent || 0)}%
                              </td>
                              <td className="py-2 px-2 text-right font-mono font-semibold">
                                {(Number(it.price || 0) * Number(it.qty || 0)).toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex justify-end">
                      <div className="w-60 space-y-1 text-xs font-mono bg-muted/20 border border-border rounded-lg p-3">
                        <div className="flex justify-between text-muted-foreground">
                          <span>Subtotal:</span>
                          <span>{formatMoney(Number(snapshot.subtotal || 0))}</span>
                        </div>
                        <div className="flex justify-between text-muted-foreground">
                          <span>Tax:</span>
                          <span>{formatMoney(Number(snapshot.tax || 0))}</span>
                        </div>
                        {Number(snapshot.discount || 0) > 0 && (
                          <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                            <span>Discount:</span>
                            <span>-{formatMoney(Number(snapshot.discount || 0))}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-sm font-bold text-primary border-t border-border pt-1.5 mt-1">
                          <span>Total:</span>
                          <span>{formatMoney(Number(snapshot.total || 0))}</span>
                        </div>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
