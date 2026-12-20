import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { billsStore, type Bill } from "@/lib/storage";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { BillDetailSkeleton } from "@/components/loading-skeleton";
import { SaleVoucherView } from "@/components/sale-voucher-view";

export const Route = createFileRoute("/_app/bills/$id")({
  component: BillDetailPage,
});

function BillDetailPage() {
  const { id } = useParams({ from: "/_app/bills/$id" });
  const navigate = useNavigate();
  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(true);
  const { session } = useAuth();
  const isEmployee = Boolean(session?.isEmployee);

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.state?.__TSR_index > 0) {
      window.history.back();
    } else {
      void navigate({ to: isEmployee ? "/new-sale" : "/bills" });
    }
  };

  // Backspace → go back one page (Escape is handled globally by AppShell)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Backspace") return;
      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement)?.isContentEditable;
      if (isTyping) return;
      const hasOpenDialog = Boolean(
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-radix-portal] [data-state="open"]',
        ),
      );
      if (hasOpenDialog) return;

      e.preventDefault();
      handleBack();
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

  return (
    <SaleVoucherView
      bill={bill}
      mode="page"
      onClose={handleBack}
      onBillUpdated={(updated) => {
        if (updated) {
          setBill(updated);
        } else {
          loadBill();
        }
      }}
    />
  );
}
