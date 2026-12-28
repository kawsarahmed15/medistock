import { useEffect, useRef, useState } from "react";
import { Pencil, X, AlertCircle, ArrowRight, FileText } from "lucide-react";
import { billsStore, type Bill } from "@/lib/storage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ModifyBillModalProps {
  open: boolean;
  onClose: () => void;
  onSelectBill: (bill: Bill) => void;
  onOpenBillsList?: () => void;
  onOpenDrafts?: () => void;
}

export function ModifyBillModal({
  open,
  onClose,
  onSelectBill,
  onOpenBillsList,
  onOpenDrafts,
}: ModifyBillModalProps) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setError(null);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Please enter a bill or invoice number");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const allBills = await billsStore.list();
      const needle = trimmed.toLowerCase();
      const numericNeedle = trimmed.replace(/\D/g, "");

      const candidates = allBills.filter(
        (b) => !b.number.startsWith("SR-") && b.status !== "rejected" && b.status !== "deleted"
      );

      let match = candidates.find(
        (b) => b.number.toLowerCase() === needle || b.id === trimmed
      );

      if (!match && numericNeedle) {
        const padded = `inv-${numericNeedle.padStart(4, "0")}`;
        match = candidates.find(
          (b) =>
            b.number.toLowerCase() === padded ||
            b.number.toLowerCase().endsWith(numericNeedle)
        );
      }

      if (!match) {
        match = candidates.find(
          (b) =>
            b.number.toLowerCase().includes(needle) ||
            (b.customerName || "").toLowerCase().includes(needle)
        );
      }

      if (match) {
        setLoading(false);
        onSelectBill(match);
        onClose();
        return;
      }

      setError(
        `No editable bill found matching "${trimmed}". Check the invoice number or browse Sales & Bills.`
      );
    } catch (err: any) {
      setError(err?.message || "Failed to search bills. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-4 select-none"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className="bg-card text-card-foreground rounded-xl shadow-2xl border border-border w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Modify Sale Bill"
      >
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-amber-400" />
            <h3 className="font-bold text-sm">Modify Sale Bill [F3]</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white text-xs font-bold px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>[Esc]</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Enter the <strong className="text-foreground">Bill Number</strong> (e.g.{" "}
            <code className="bg-muted px-1 py-0.5 rounded text-primary font-mono">INV-0042</code>{" "}
            or <code className="bg-muted px-1 py-0.5 rounded text-primary font-mono">42</code>) to
            load it into Edit Mode:
          </p>

          <div>
            <Input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. INV-0042 or 0042"
              className="border-2 border-primary font-mono font-bold uppercase tracking-wider"
              disabled={loading}
            />
            {error && (
              <p className="text-destructive text-xs font-medium mt-1.5 flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{error}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <div className="flex items-center gap-3">
              {onOpenBillsList && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBillsList();
                  }}
                  className="text-xs text-primary hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Browse Sales</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              {onOpenDrafts && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDrafts();
                  }}
                  className="text-xs text-amber-700 dark:text-amber-400 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="h-3 w-3" />
                  <span>Drafts</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={loading}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
                disabled={loading}
              >
                {loading ? "Searching…" : "Load Bill"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
