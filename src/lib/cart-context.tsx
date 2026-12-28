import { createContext, useContext, useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { toast } from "sonner";
import { draftBillsStore, customersStore, type Bill, type PaymentMethod, type Product, type CustomerProductPrice } from "./storage";
import { useAuth } from "./auth-context";
import { resolveBusinessCategory } from "@/features";

export type CartItem = { product: Product; qty: number; freeQty?: number; customPrice?: number };

export type Customer = {
  name: string;
  phone: string;
  address?: string;
  drugLicNo?: string;
  gstin?: string;
  notes: string;
  prescriptionRef?: string;
  /** Data URL (image/*) of an uploaded prescription photo. */
  prescriptionPhoto?: string;
};

export type DraftBill = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  customer: Customer;
  items: CartItem[];
  paymentMethod: PaymentMethod;
  advanceAmount: number;
  advancePaymentMethod: "cash" | "online";
  discountValue: number;
  discountType: "percentage" | "flat";
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  _pendingUpload?: boolean;
};

const emptyCustomer: Customer = {
  name: "",
  phone: "",
  address: "",
  drugLicNo: "",
  gstin: "",
  notes: "",
  prescriptionRef: "",
  prescriptionPhoto: "",
};

const ACTIVE_CART_STORAGE_KEY = "medistock_active_cart";
const DRAFTS_STORAGE_KEY = "medistock_draft_bills";

export type EditingBillMeta = {
  id: string;
  number: string;
  editCount: number;
  isEdited: boolean;
  status: Bill["status"];
  createdAt: string;
  hasReturns?: boolean;
};

type CartCtx = {
  items: CartItem[];
  add: (product: Product, qty?: number) => { isFirst: boolean };
  remove: (productId: string) => void;
  setQty: (productId: string, qty: number) => void;
  setFreeQty: (productId: string, freeQty: number) => void;
  setCustomPrice: (productId: string, price: number, updateMemory?: boolean) => void;
  switchBatch: (oldProductId: string, newProduct: Product) => void;
  clear: (options?: { removeDraft?: boolean }) => void;
  grossTotal: number;
  subtotal: number;
  tax: number;
  roundOff: number;
  autoRoundOff: number;
  isCustomRoundOff: boolean;
  setCustomRoundOff: (r: number | null) => void;
  total: number;
  count: number;
  customer: Customer;
  setCustomer: (c: Customer) => void;
  customerSubmitted: boolean;
  setCustomerSubmitted: (v: boolean) => void;
  customerPrices: Record<string, CustomerProductPrice>;
  loadCustomerPrices: (name?: string, phone?: string) => Promise<void>;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (m: PaymentMethod) => void;
  advanceAmount: number;
  setAdvanceAmount: (a: number) => void;
  advancePaymentMethod: "cash" | "online";
  setAdvancePaymentMethod: (m: "cash" | "online") => void;
  discountValue: number;
  setDiscountValue: (d: number) => void;
  discountType: "percentage" | "flat";
  setDiscountType: (t: "percentage" | "flat") => void;
  discount: number;
  // Drafts Management
  drafts: DraftBill[];
  activeDraftId: string | null;
  activeDraftRestored: boolean;
  dismissRestoredBanner: () => void;
  saveAsDraft: (name?: string) => DraftBill;
  loadDraft: (draftId: string) => void;
  deleteDraft: (draftId: string) => void;
  clearDrafts: () => void;
  refreshDrafts: () => Promise<void>;
  // Edit Existing Bill Mode
  editingBill: EditingBillMeta | null;
  loadBillForEdit: (bill: Bill, catalogProducts: Product[]) => void;
  exitEditMode: () => void;
};

const Ctx = createContext<CartCtx | null>(null);

function loadSavedDrafts(): DraftBill[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mergeDrafts(local: DraftBill[], remote: DraftBill[]): { merged: DraftBill[]; unsyncedLocal: DraftBill[] } {
  const remoteMap = new Map<string, DraftBill>();
  for (const d of remote) {
    if (d && d.id) {
      remoteMap.set(d.id, d);
    }
  }

  const mergedMap = new Map<string, DraftBill>();
  const unsynced: DraftBill[] = [];

  // Start with remote as the authoritative truth across devices
  for (const d of remote) {
    mergedMap.set(d.id, { ...d, _pendingUpload: false });
  }

  // Handle local drafts:
  // ONLY keep a local draft that is missing from remote if it was created offline and is explicitly pending upload!
  // If it was already uploaded in the past (_pendingUpload is false/undefined), and is no longer on remote,
  // that means it was completed or deleted on another device. Drop it so it never resurrects!
  for (const d of local) {
    if (!d || !d.id) continue;
    const remoteDraft = remoteMap.get(d.id);
    if (!remoteDraft) {
      if (d._pendingUpload) {
        mergedMap.set(d.id, d);
        unsynced.push(d);
      }
    } else {
      if (d._pendingUpload) {
        const localTime = new Date(d.updatedAt || d.createdAt || 0).getTime();
        const remoteTime = new Date(remoteDraft.updatedAt || remoteDraft.createdAt || 0).getTime();
        if (localTime > remoteTime) {
          mergedMap.set(d.id, d);
          unsynced.push(d);
        }
      }
    }
  }

  const merged = Array.from(mergedMap.values()).sort((a, b) => {
    const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
    const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
    return timeB - timeA;
  });

  return { merged, unsyncedLocal: unsynced };
}

function getNextDraftSerial(draftList: DraftBill[]): number {
  let maxSerial = 0;
  for (const d of draftList) {
    const match = d.name?.match(/Draft #(\d+)/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSerial) {
        maxSerial = num;
      }
    }
  }
  return maxSerial + 1;
}

function saveDraftsToStorage(drafts: DraftBill[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch (err) {
    console.warn("Failed to persist drafts to localStorage:", err);
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const isRetailer = resolveBusinessCategory(session?.role) === "retailer";

  // Try restoring initial active cart state from localStorage
  const initialDataRef = useRef<{
    items: CartItem[];
    customer: Customer;
    customerSubmitted: boolean;
    paymentMethod: PaymentMethod;
    advanceAmount: number;
    advancePaymentMethod: "cash" | "online";
    discountValue: number;
    discountType: "percentage" | "flat";
    activeDraftId: string | null;
    wasRestored: boolean;
  }>(() => {
    if (typeof window === "undefined") {
      return {
        items: [],
        customer: emptyCustomer,
        customerSubmitted: false,
        paymentMethod: "cash",
        advanceAmount: 0,
        advancePaymentMethod: "cash",
        discountValue: 0,
        discountType: "percentage",
        activeDraftId: null,
        wasRestored: false,
      };
    }
    try {
      const raw = window.localStorage.getItem(ACTIVE_CART_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p.items) && p.items.length > 0) {
          return {
            items: p.items,
            customer: p.customer ? { ...emptyCustomer, ...p.customer } : emptyCustomer,
            customerSubmitted: Boolean(p.customerSubmitted),
            paymentMethod: p.paymentMethod || "cash",
            advanceAmount: Number(p.advanceAmount) || 0,
            advancePaymentMethod: p.advancePaymentMethod === "online" ? "online" : "cash",
            discountValue: Number(p.discountValue) || 0,
            discountType: p.discountType === "flat" ? "flat" : "percentage",
            activeDraftId: p.activeDraftId || null,
            wasRestored: true,
          };
        }
      }
    } catch (e) {
      console.warn("Error parsing cached cart:", e);
    }
    return {
      items: [],
      customer: emptyCustomer,
      customerSubmitted: false,
      paymentMethod: "cash",
      advanceAmount: 0,
      advancePaymentMethod: "cash",
      discountValue: 0,
      discountType: "percentage",
      activeDraftId: null,
      wasRestored: false,
    };
  });

  const [items, setItems] = useState<CartItem[]>(initialDataRef.current().items);
  const [customer, setCustomer] = useState<Customer>(initialDataRef.current().customer);
  const [customerSubmitted, setCustomerSubmitted] = useState(initialDataRef.current().customerSubmitted);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialDataRef.current().paymentMethod);
  const [advanceAmount, setAdvanceAmount] = useState(initialDataRef.current().advanceAmount);
  const [advancePaymentMethod, setAdvancePaymentMethod] = useState<"cash" | "online">(initialDataRef.current().advancePaymentMethod);
  const [discountValue, setDiscountValue] = useState(initialDataRef.current().discountValue);
  const [discountType, setDiscountType] = useState<"percentage" | "flat">(initialDataRef.current().discountType);
  const [customRoundOff, setCustomRoundOff] = useState<number | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(initialDataRef.current().activeDraftId);
  const [activeDraftRestored, setActiveDraftRestored] = useState<boolean>(initialDataRef.current().wasRestored);
  const [drafts, setDrafts] = useState<DraftBill[]>(loadSavedDrafts);
  const [customerPrices, setCustomerPrices] = useState<Record<string, CustomerProductPrice>>({});
  const [editingBill, setEditingBill] = useState<EditingBillMeta | null>(null);
  const editingBillRef = useRef<EditingBillMeta | null>(null);
  useEffect(() => {
    editingBillRef.current = editingBill;
  }, [editingBill]);

  const loadCustomerPrices = useCallback(async (name?: string, phone?: string) => {
    const custName = (name ?? customer.name ?? "").trim();
    const custPhone = (phone ?? customer.phone ?? "").trim();
    if (!custName && !custPhone) {
      setCustomerPrices({});
      return;
    }
    if (custName.toLowerCase() === "walk-in" || custName.toLowerCase() === "walk-in customer") {
      setCustomerPrices({});
      return;
    }
    try {
      const prices = await customersStore.getProductPrices(custName, custPhone);
      setCustomerPrices(prices || {});
    } catch {
      setCustomerPrices({});
    }
  }, [customer.name, customer.phone]);

  useEffect(() => {
    if (customer.name || customer.phone) {
      void loadCustomerPrices(customer.name, customer.phone);
    } else {
      setCustomerPrices({});
    }
  }, [customer.name, customer.phone, loadCustomerPrices]);

  // When customer prices change, auto-apply to items in cart that have not had a custom price manually altered (Option A)
  useEffect(() => {
    if (editingBill) return;
    if (Object.keys(customerPrices).length === 0) return;
    setItems((prev) =>
      prev.map((item) => {
        if (item.customPrice !== undefined) return item;
        const normName = item.product.name ? item.product.name.trim().toLowerCase() : "";
        const cp = customerPrices[normName] || (item.product.id ? customerPrices[item.product.id] : undefined);
        if (cp && cp.price > 0 && Math.abs(cp.price - item.product.price) > 0.001) {
          return { ...item, customPrice: cp.price };
        }
        return item;
      })
    );
  }, [customerPrices, editingBill]);

  const broadcastDraftsUpdated = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("medistock-drafts-updated"));
      if ("BroadcastChannel" in window) {
        try {
          const ch = new BroadcastChannel("medistock_draft_bills_sync");
          ch.postMessage("drafts-updated");
          ch.close();
        } catch {}
      }
    }
  }, []);

  const syncDraftsFromRemote = useCallback(async () => {
    if (!session) return;
    try {
      const remote = await draftBillsStore.list();
      const local = loadSavedDrafts();
      const { merged, unsyncedLocal } = mergeDrafts(local, remote);

      setDrafts(merged);
      saveDraftsToStorage(merged);

      // If active draft was completed or deleted elsewhere, clear active draft from cart
      if (!editingBillRef.current && activeDraftId && !merged.some((d) => d.id === activeDraftId)) {
        setActiveDraftId(null);
        setActiveDraftRestored(false);
        setItems([]);
        setCustomer(emptyCustomer);
        setCustomerSubmitted(false);
        if (typeof window !== "undefined") {
          window.localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
        }
        toast.info("A draft bill being processed was completed or removed on another device.", {
          id: "draft-completed-remote",
        });
      }

      if (unsyncedLocal.length > 0) {
        for (const d of unsyncedLocal) {
          draftBillsStore
            .save(d)
            .then(() => {
              setDrafts((prev) => {
                const next = prev.map((item) => (item.id === d.id ? { ...item, _pendingUpload: false } : item));
                saveDraftsToStorage(next);
                return next;
              });
            })
            .catch((err) => {
              console.warn("Background draft sync upload error:", err);
            });
        }
      }
    } catch (err) {
      console.warn("Failed to sync drafts from server:", err);
    }
  }, [session, activeDraftId]);

  const refreshDrafts = useCallback(async () => {
    await syncDraftsFromRemote();
  }, [syncDraftsFromRemote]);

  // Sync drafts across all devices linked to this account
  useEffect(() => {
    if (!session) return;
    syncDraftsFromRemote();

    const handleFocus = () => {
      syncDraftsFromRemote();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncDraftsFromRemote();
      }
    };

    const handleCustomUpdate = () => {
      syncDraftsFromRemote();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("medistock-drafts-updated", handleCustomUpdate);

    let channel: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel("medistock_draft_bills_sync");
        channel.onmessage = (event) => {
          if (event.data === "drafts-updated") {
            syncDraftsFromRemote();
          }
        };
      } catch {}
    }

    // Background interval to keep drafts in sync in case a draft is saved on another device
    const interval = setInterval(() => {
      syncDraftsFromRemote();
    }, 5000);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("medistock-drafts-updated", handleCustomUpdate);
      if (channel) channel.close();
      clearInterval(interval);
    };
  }, [session, syncDraftsFromRemote]);

  // Sync active cart to localStorage whenever it changes (skip when editing an existing bill)
  useEffect(() => {
    if (typeof window === "undefined" || editingBill) return;
    if (items.length > 0) {
      const payload = {
        items,
        customer,
        customerSubmitted,
        paymentMethod,
        advanceAmount,
        advancePaymentMethod,
        discountValue,
        discountType,
        activeDraftId,
        updatedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(ACTIVE_CART_STORAGE_KEY, JSON.stringify(payload));
    } else {
      window.localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
    }
  }, [
    items,
    customer,
    customerSubmitted,
    paymentMethod,
    advanceAmount,
    advancePaymentMethod,
    discountValue,
    discountType,
    activeDraftId,
    editingBill,
  ]);

  // Keep fresh ref of state for event listeners (beforeunload, logout)
  const stateRef = useRef({
    items,
    customer,
    customerSubmitted,
    paymentMethod,
    advanceAmount,
    advancePaymentMethod,
    discountValue,
    discountType,
    activeDraftId,
    drafts,
  });

  useEffect(() => {
    stateRef.current = {
      items,
      customer,
      customerSubmitted,
      paymentMethod,
      advanceAmount,
      advancePaymentMethod,
      discountValue,
      discountType,
      activeDraftId,
      drafts,
    };
  });

  // Warn on accidental refresh/close when bill is being created, and ensure draft is saved
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (editingBillRef.current) return;
      const current = stateRef.current;
      if (current.items.length > 0) {
        // Save current cart active state
        const payload = {
          items: current.items,
          customer: current.customer,
          customerSubmitted: current.customerSubmitted,
          paymentMethod: current.paymentMethod,
          advanceAmount: current.advanceAmount,
          advancePaymentMethod: current.advancePaymentMethod,
          discountValue: current.discountValue,
          discountType: current.discountType,
          activeDraftId: current.activeDraftId,
          updatedAt: new Date().toISOString(),
        };
        try {
          window.localStorage.setItem(ACTIVE_CART_STORAGE_KEY, JSON.stringify(payload));
        } catch {
          // ignore
        }

        e.preventDefault();
        e.returnValue = "You have an unsaved bill in progress. It will be saved as a draft.";
        return e.returnValue;
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Listen to logout / save-draft event
  useEffect(() => {
    const handleSaveOnLogout = () => {
      if (editingBillRef.current) return;
      const current = stateRef.current;
      if (current.items.length > 0) {
        const existingDrafts = loadSavedDrafts();
        const existingDraft = current.activeDraftId
          ? existingDrafts.find((d) => d.id === current.activeDraftId)
          : null;

        // Save into drafts list
        const sub = Number(current.items.reduce((s, i) => s + (i.qty - (i.freeQty || 0)) * (i.customPrice ?? i.product.price), 0).toFixed(2));
        const tx = Number(current.items.reduce((s, i) => s + ((i.qty - (i.freeQty || 0)) * (i.customPrice ?? i.product.price) * (i.product.taxPercent ?? 0)) / 100, 0).toFixed(2));
        const disc = Number((current.discountType === "percentage" ? ((sub + tx) * current.discountValue) / 100 : current.discountValue).toFixed(2));
        const tot = Number(Math.max(0, sub + tx - disc).toFixed(2));

        const now = new Date();
        const formattedDate = now.toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        const isWalkIn = !current.customer.name || current.customer.name.toLowerCase() === "walk-in customer";

        let draftTitle = "";
        if (existingDraft?.name) {
          draftTitle = existingDraft.name;
        } else if (!isWalkIn && current.customer.name) {
          draftTitle = `Draft - ${current.customer.name} (Saved on Logout)`;
        } else {
          const nextSerial = getNextDraftSerial(existingDrafts);
          draftTitle = `Draft #${nextSerial} (${formattedDate} - Logout)`;
        }

        const draftObj: DraftBill = {
          id: current.activeDraftId || `draft_${Date.now()}`,
          name: draftTitle,
          createdAt: existingDraft?.createdAt || now.toISOString(),
          updatedAt: now.toISOString(),
          customer: current.customer,
          items: current.items,
          paymentMethod: current.paymentMethod,
          advanceAmount: current.advanceAmount,
          advancePaymentMethod: current.advancePaymentMethod,
          discountValue: current.discountValue,
          discountType: current.discountType,
          subtotal: sub,
          tax: tx,
          discount: disc,
          total: tot,
        };

        const updatedDrafts = [draftObj, ...existingDrafts.filter((d) => d.id !== draftObj.id)];
        saveDraftsToStorage(updatedDrafts);
      }
    };

    window.addEventListener("medistock-save-cart-draft", handleSaveOnLogout);
    return () => window.removeEventListener("medistock-save-cart-draft", handleSaveOnLogout);
  }, []);

  const add: CartCtx["add"] = (product, qty = 1) => {
    const isFirst = items.length === 0;
    const normName = product.name ? product.name.trim().toLowerCase() : "";
    const cp = customerPrices[normName] || (product.id ? customerPrices[product.id] : undefined);
    const initialCustomPrice = cp && cp.price > 0 && Math.abs(cp.price - product.price) > 0.001 ? cp.price : undefined;

    setItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      const existingQty = existing ? existing.qty : 0;
      const physicalLimit = product.physicalStock != null ? product.physicalStock : product.stock;
      const maxAllowed = Math.min(physicalLimit, (product.stock || 0) + existingQty);

      if (maxAllowed <= 0) {
        toast.warning(`Cannot add ${product.name}: stock is currently reserved in draft bills.`);
        return prev;
      }

      const targetQty = existingQty + qty;
      const finalQty = Math.min(maxAllowed, targetQty);

      if (targetQty > maxAllowed) {
        toast.warning(
          `Limited to ${finalQty} units (${product.stock} available${product.lockedQty ? `, ${product.lockedQty} locked in draft` : ""}).`
        );
      }

      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, qty: finalQty, customPrice: i.customPrice !== undefined ? i.customPrice : initialCustomPrice }
            : i,
        );
      }
      return [...prev, { product, qty: finalQty, customPrice: initialCustomPrice }];
    });
    return { isFirst };
  };

  const remove: CartCtx["remove"] = (id) =>
    setItems((prev) => prev.filter((i) => i.product.id !== id));

  const setQty: CartCtx["setQty"] = (id, qty) =>
    setItems((prev) =>
      prev.map((i) => {
        if (i.product.id !== id) return i;
        const physicalLimit = i.product.physicalStock != null ? i.product.physicalStock : i.product.stock;
        const maxAllowed = Math.min(physicalLimit, (i.product.stock || 0) + i.qty);
        const parsedQty = Math.max(0, Number(Number(qty || 0).toFixed(4)));
        const finalQty = Math.min(maxAllowed, parsedQty);

        if (parsedQty > maxAllowed) {
          toast.warning(
            `Cannot exceed available stock (${i.product.stock} available${i.product.lockedQty ? `, ${i.product.lockedQty} locked in draft` : ""}).`
          );
        }

        return { ...i, qty: finalQty, freeQty: Math.min(i.freeQty || 0, finalQty) };
      }),
    );

  const setFreeQty: CartCtx["setFreeQty"] = (id, freeQty) =>
    setItems((prev) =>
      prev.map((i) =>
        i.product.id === id ? { ...i, freeQty: Math.max(0, Math.min(i.qty, freeQty)) } : i,
      ),
    );

  const setCustomPrice: CartCtx["setCustomPrice"] = (id, price, updateMemory = false) => {
    let targetItem = items.find((i) => i.product.id === id);
    setItems((prev) =>
      prev.map((i) => {
        if (i.product.id === id) {
          targetItem = i;
          return { ...i, customPrice: price };
        }
        return i;
      }),
    );

    if (updateMemory && price > 0) {
      setCustomerPrices((prevCp) => {
        const prodName = targetItem?.product.name;
        const normName = prodName ? prodName.trim().toLowerCase() : "";
        const next = { ...prevCp };
        const updatedRecord: CustomerProductPrice = {
          productId: id,
          productName: prodName || "",
          price: price,
          billNumber: prevCp[normName]?.billNumber || prevCp[id]?.billNumber || "Current Bill",
          updatedAt: new Date().toISOString(),
        };
        if (normName) next[normName] = updatedRecord;
        next[id] = updatedRecord;
        return next;
      });
    }
  };

  const switchBatch: CartCtx["switchBatch"] = (oldId, newProduct) => {
    setItems((prev) => {
      const oldItem = prev.find((item) => item.product.id === oldId);
      if (!oldItem) return prev;

      const existingNewItem = prev.find((item) => item.product.id === newProduct.id);
      if (existingNewItem) {
        return prev
          .map((item) => {
            if (item.product.id === newProduct.id) {
              return {
                ...item,
                qty: Math.min(newProduct.stock, item.qty + oldItem.qty),
                freeQty: (item.freeQty || 0) + (oldItem.freeQty || 0),
              };
            }
            return item;
          })
          .filter((item) => item.product.id !== oldId);
      }

      return prev.map((item) =>
        item.product.id === oldId
          ? {
              ...item,
              product: newProduct,
              qty: Math.min(newProduct.stock, item.qty),
              freeQty: Math.min(newProduct.stock, item.freeQty || 0),
            }
          : item
      );
    });
  };

  const clear = (options?: { removeDraft?: boolean }) => {
    if (options?.removeDraft && activeDraftId) {
      deleteDraft(activeDraftId);
    }
    setItems([]);
    setCustomer(emptyCustomer);
    setCustomerPrices({});
    setCustomerSubmitted(false);
    setPaymentMethod("cash");
    setAdvanceAmount(0);
    setAdvancePaymentMethod("cash");
    setDiscountValue(0);
    setDiscountType("percentage");
    setCustomRoundOff(null);
    setActiveDraftId(null);
    setActiveDraftRestored(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
    }
  };

  let grossTotal = 0;
  let subtotal = 0;
  let tax = 0;
  let discount = 0;
  let total = 0;

  if (isRetailer) {
    const lineItems = items.map((i) => {
      const billedQty = Math.max(0, i.qty - (i.freeQty || 0));
      const rate = i.customPrice ?? i.product.price;
      const lineGrossIncl = Number((billedQty * rate).toFixed(2));
      const taxRate = i.product.taxPercent != null ? i.product.taxPercent : 5;
      return { lineGrossIncl, taxRate };
    });

    grossTotal = Number(lineItems.reduce((s, l) => s + l.lineGrossIncl, 0).toFixed(2));
    const rawDiscount = discountType === "percentage" ? (grossTotal * discountValue) / 100 : discountValue;
    discount = Number(Math.min(grossTotal, Math.max(0, rawDiscount)).toFixed(2));

    let allocatedDisc = 0;
    lineItems.forEach((l, idx) => {
      let itemDisc = 0;
      if (discount > 0 && grossTotal > 0 && l.lineGrossIncl > 0) {
        if (idx === lineItems.length - 1) {
          itemDisc = Number(Math.max(0, discount - allocatedDisc).toFixed(2));
        } else {
          itemDisc = Number(((discount * l.lineGrossIncl) / grossTotal).toFixed(2));
          allocatedDisc = Number((allocatedDisc + itemDisc).toFixed(2));
        }
      }
      const lineAfterDiscIncl = Number(Math.max(0, l.lineGrossIncl - itemDisc).toFixed(2));
      const taxable = l.taxRate > 0 ? Number((lineAfterDiscIncl / (1 + l.taxRate / 100)).toFixed(2)) : lineAfterDiscIncl;
      const taxAmount = Number((lineAfterDiscIncl - taxable).toFixed(2));
      subtotal += taxable;
      tax += taxAmount;
    });

    subtotal = Number(subtotal.toFixed(2));
    tax = Number(tax.toFixed(2));
    total = Number(Math.max(0, grossTotal - discount).toFixed(2));
  } else {
    // Wholesaler / GST-exclusive pricing:
    // Bill discount is given from Gross Total (before GST) and allocated proportionally
    // across items; GST is calculated on each item's discounted taxable value.
    const lineItems = items.map((i) => {
      const billedQty = Math.max(0, i.qty - (i.freeQty || 0));
      const rate = i.customPrice ?? i.product.price;
      const lineGross = Number((billedQty * rate).toFixed(2));
      const taxRate = Number(i.product.taxPercent ?? 0);
      return { lineGross, taxRate };
    });

    grossTotal = Number(lineItems.reduce((s, l) => s + l.lineGross, 0).toFixed(2));
    const rawDiscount = discountType === "percentage" ? (grossTotal * discountValue) / 100 : discountValue;
    discount = Number(Math.min(grossTotal, Math.max(0, rawDiscount)).toFixed(2));

    let allocatedDisc = 0;
    lineItems.forEach((l, idx) => {
      let itemDisc = 0;
      if (discount > 0 && grossTotal > 0 && l.lineGross > 0) {
        if (idx === lineItems.length - 1) {
          itemDisc = Number(Math.max(0, discount - allocatedDisc).toFixed(2));
        } else {
          itemDisc = Number(((discount * l.lineGross) / grossTotal).toFixed(2));
          allocatedDisc = Number((allocatedDisc + itemDisc).toFixed(2));
        }
      }
      const taxable = Number(Math.max(0, l.lineGross - itemDisc).toFixed(2));
      const taxAmount = Number(((taxable * l.taxRate) / 100).toFixed(2));
      subtotal += taxable;
      tax += taxAmount;
    });

    subtotal = Number(subtotal.toFixed(2));
    tax = Number(tax.toFixed(2));
    total = Number(Math.max(0, subtotal + tax).toFixed(2));
  }

  const baseTotalBeforeRound = total;
  const autoRoundOff =
    items.length > 0 ? Number((Math.round(baseTotalBeforeRound) - baseTotalBeforeRound).toFixed(2)) : 0;
  const roundOff = items.length > 0 ? (customRoundOff !== null ? customRoundOff : autoRoundOff) : 0;
  total = items.length > 0 ? Number(Math.max(0, baseTotalBeforeRound + roundOff).toFixed(2)) : 0;

  const count = items.reduce((s, i) => s + i.qty, 0);

  // ── Draft Methods ──────────────────────────────────────────────────────────
  const saveAsDraft = (customTitle?: string): DraftBill => {
    const existingDraft = activeDraftId ? drafts.find((d) => d.id === activeDraftId) : null;
    const draftId = activeDraftId || `draft_${Date.now()}`;
    const now = new Date();
    const formattedTime = now.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

    const isWalkIn = !customer.name || customer.name.toLowerCase() === "walk-in customer";
    let title = customTitle;
    if (!title) {
      if (existingDraft?.name) {
        // Name remains constant for the same draft (e.g. Draft #1 stays Draft #1)
        title = existingDraft.name;
      } else if (!isWalkIn && customer.name) {
        title = `Draft - ${customer.name} (₹${total})`;
      } else {
        const nextSerial = getNextDraftSerial(drafts);
        title = `Draft #${nextSerial} (${formattedTime})`;
      }
    }

    const createdAt = existingDraft?.createdAt || now.toISOString();

    const newDraft: DraftBill = {
      id: draftId,
      name: title,
      createdAt,
      updatedAt: now.toISOString(),
      customer: { ...customer },
      items: [...items],
      paymentMethod,
      advanceAmount,
      advancePaymentMethod,
      discountValue,
      discountType,
      subtotal,
      tax,
      discount,
      total,
      _pendingUpload: true,
    };

    setDrafts((prev) => {
      const filtered = prev.filter((d) => d.id !== draftId);
      const updated = [newDraft, ...filtered];
      saveDraftsToStorage(updated);
      return updated;
    });

    if (session) {
      draftBillsStore
        .save(newDraft)
        .then(() => {
          setDrafts((prev) => {
            const next = prev.map((item) => (item.id === draftId ? { ...item, _pendingUpload: false } : item));
            saveDraftsToStorage(next);
            return next;
          });
        })
        .catch((err) => {
          console.error("Failed to sync new draft to server:", err);
        });
      broadcastDraftsUpdated();
    }

    // Reset active cart so it doesn't show this draft bill anymore and is ready for a fresh bill
    setItems([]);
    setCustomer(emptyCustomer);
    setCustomerPrices({});
    setCustomerSubmitted(false);
    setPaymentMethod("cash");
    setAdvanceAmount(0);
    setAdvancePaymentMethod("cash");
    setDiscountValue(0);
    setDiscountType("percentage");
    setActiveDraftId(null);
    setActiveDraftRestored(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
    }

    return newDraft;
  };

  const loadDraft = (draftId: string) => {
    const target = drafts.find((d) => d.id === draftId);
    if (!target) return;

    setItems(target.items);
    setCustomer(target.customer || emptyCustomer);
    setCustomerSubmitted(Boolean(target.customer?.name));
    setPaymentMethod(target.paymentMethod || "cash");
    setAdvanceAmount(target.advanceAmount || 0);
    setAdvancePaymentMethod(target.advancePaymentMethod || "cash");
    setDiscountValue(target.discountValue || 0);
    setDiscountType(target.discountType || "percentage");
    setActiveDraftId(target.id);
    setActiveDraftRestored(true);

    // Persist as active cart
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        ACTIVE_CART_STORAGE_KEY,
        JSON.stringify({
          items: target.items,
          customer: target.customer,
          customerSubmitted: Boolean(target.customer?.name),
          paymentMethod: target.paymentMethod,
          advanceAmount: target.advanceAmount,
          advancePaymentMethod: target.advancePaymentMethod,
          discountValue: target.discountValue,
          discountType: target.discountType,
          activeDraftId: target.id,
          updatedAt: new Date().toISOString(),
        })
      );
    }
  };

  const deleteDraft = (draftId: string) => {
    setDrafts((prev) => {
      const updated = prev.filter((d) => d.id !== draftId);
      saveDraftsToStorage(updated);
      return updated;
    });
    if (activeDraftId === draftId) {
      setActiveDraftId(null);
    }
    if (session) {
      draftBillsStore.delete(draftId).catch((err) => {
        console.error("Failed to delete draft on server:", err);
      });
      broadcastDraftsUpdated();
    }
  };

  const clearDrafts = () => {
    setDrafts([]);
    saveDraftsToStorage([]);
    setActiveDraftId(null);
    if (session) {
      draftBillsStore.clear().catch((err) => {
        console.error("Failed to clear drafts on server:", err);
      });
      broadcastDraftsUpdated();
    }
  };

  const dismissRestoredBanner = () => {
    setActiveDraftRestored(false);
  };

  const loadBillForEdit = useCallback((bill: Bill, catalogProducts: Product[]) => {
    const editableItems = (bill.items || []).filter(
      (it) => !it.isReturnItem && Number(it.qty || 0) >= 0
    );

    const mappedItems: CartItem[] = editableItems.map((it, idx) => {
      const billedQty = Number(it.qty || 0);
      const freeQty = Number(it.freeQty || 0);
      const origTotalQty = Number((billedQty + freeQty).toFixed(4));
      const normName = (it.name || "").trim().toLowerCase();
      const normBatch = (it.batch || "").trim().toUpperCase();

      let matchedProduct: Product | undefined;
      let matchedBatch: Product | undefined;

      // Match by product/batch ID first, then exact name
      for (const p of catalogProducts) {
        if (it.productId && p.id === it.productId) {
          matchedProduct = p;
          break;
        }
        const bMatch = p.batches?.find((b) => it.productId && b.id === it.productId);
        if (bMatch) {
          matchedProduct = p;
          matchedBatch = bMatch;
          break;
        }
      }
      if (!matchedProduct && normName) {
        matchedProduct = catalogProducts.find((p) => p.name.trim().toLowerCase() === normName);
      }
      if (matchedProduct && !matchedBatch && normBatch) {
        matchedBatch = matchedProduct.batches?.find(
          (b) => (b.batch || "").trim().toUpperCase() === normBatch
        );
      }

      const liveStock = matchedBatch
        ? Number(matchedBatch.stock || 0)
        : matchedProduct
          ? Number(matchedProduct.stock || 0)
          : 0;
      const livePhysical = matchedBatch
        ? Number(matchedBatch.physicalStock ?? matchedBatch.stock ?? 0)
        : matchedProduct
          ? Number(matchedProduct.physicalStock ?? matchedProduct.stock ?? 0)
          : 0;
      const allowExtra = bill.status === "pending" ? 0 : origTotalQty;
      const resolvedId =
        matchedBatch?.id ||
        it.productId ||
        matchedProduct?.id ||
        `edit_item_${bill.id}_${idx}`;

      const prodObj: Product & { productId?: string } = {
        id: resolvedId,
        productId: matchedProduct?.id,
        name: it.name,
        category: matchedProduct?.category || "General",
        price: Number(it.price || 0),
        costPrice: it.costPrice ?? matchedBatch?.costPrice ?? matchedProduct?.costPrice,
        stock: Number((liveStock + allowExtra).toFixed(4)),
        physicalStock: Number((livePhysical + allowExtra).toFixed(4)),
        lockedQty: matchedBatch?.lockedQty ?? matchedProduct?.lockedQty ?? 0,
        expiry: it.expiry || matchedBatch?.expiry || matchedProduct?.expiry || "2030-12-31",
        mrp: it.mrp ?? matchedBatch?.mrp ?? matchedProduct?.mrp,
        pack: it.pack || matchedBatch?.pack || matchedProduct?.pack,
        batch: it.batch || matchedBatch?.batch || matchedProduct?.batch,
        manufacturer: matchedProduct?.manufacturer,
        sku: it.sku || matchedBatch?.sku || matchedProduct?.sku,
        prescription: matchedProduct?.prescription ?? false,
        taxPercent: Number(it.taxPercent ?? matchedProduct?.taxPercent ?? 0),
        conversionFactor:
          it.conversionFactor ||
          matchedBatch?.conversionFactor ||
          matchedProduct?.conversionFactor ||
          1,
        createdAt: matchedProduct?.createdAt || bill.createdAt,
        batches: matchedProduct?.batches,
      };

      return {
        product: prodObj,
        qty: origTotalQty,
        freeQty,
        customPrice: Number(it.price || 0),
      };
    });

    setEditingBill({
      id: bill.id,
      number: bill.number,
      editCount: bill.editCount || 0,
      isEdited: Boolean(bill.isEdited),
      status: bill.status,
      createdAt: bill.createdAt,
      hasReturns: bill.hasReturns,
    });
    setActiveDraftId(null);
    setActiveDraftRestored(false);
    setItems(mappedItems);
    setCustomer({
      name: bill.customerName || "",
      phone: bill.customerPhone || "",
      address: bill.customerAddress || "",
      drugLicNo: bill.customerDrugLicNo || "",
      gstin: bill.customerGstin || "",
      notes: bill.customerNotes || "",
      prescriptionRef: "",
      prescriptionPhoto: "",
    });
    setCustomerSubmitted(Boolean(bill.customerName));
    setPaymentMethod(bill.paymentMethod || "cash");
    setAdvanceAmount(Number(bill.advanceAmount || 0));
    setAdvancePaymentMethod(bill.advancePaymentMethod === "online" ? "online" : "cash");
    setDiscountType("flat");
    setDiscountValue(Number(bill.discount || 0));
    const discNum = Number(bill.discount || 0);
    const subNum = Number(bill.subtotal || 0);
    const taxNum = Number(bill.tax || 0);
    const totNum = Number(bill.total || 0);
    const isPostDisc =
      discNum > 0
        ? Math.abs(totNum - (subNum + taxNum)) <= Math.abs(totNum - (subNum + taxNum - discNum))
        : true;
    const origBase = isPostDisc ? subNum + taxNum : subNum + taxNum - discNum;
    const existingRoundOff = Number((totNum - origBase).toFixed(2));
    const origAutoRoundOff = Number((Math.round(origBase) - origBase).toFixed(2));
    setCustomRoundOff(Math.abs(existingRoundOff - origAutoRoundOff) >= 0.005 ? existingRoundOff : null);
  }, []);

  const exitEditMode = useCallback(() => {
    setEditingBill(null);
    setItems([]);
    setCustomer(emptyCustomer);
    setCustomerPrices({});
    setCustomerSubmitted(false);
    setPaymentMethod("cash");
    setAdvanceAmount(0);
    setAdvancePaymentMethod("cash");
    setDiscountValue(0);
    setDiscountType("percentage");
    setCustomRoundOff(null);
    setActiveDraftId(null);
    setActiveDraftRestored(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
    }
  }, []);

  return (
    <Ctx.Provider
      value={{
        items,
        add,
        remove,
        setQty,
        setFreeQty,
        setCustomPrice,
        switchBatch,
        clear,
        grossTotal,
        subtotal,
        tax,
        roundOff,
        autoRoundOff,
        isCustomRoundOff: customRoundOff !== null,
        setCustomRoundOff,
        total,
        count,
        customer,
        setCustomer,
        customerSubmitted,
        setCustomerSubmitted,
        customerPrices,
        loadCustomerPrices,
        paymentMethod,
        setPaymentMethod,
        advanceAmount,
        setAdvanceAmount,
        advancePaymentMethod,
        setAdvancePaymentMethod,
        discountValue,
        setDiscountValue,
        discountType,
        setDiscountType,
        discount,
        drafts,
        activeDraftId,
        activeDraftRestored,
        dismissRestoredBanner,
        saveAsDraft,
        loadDraft,
        deleteDraft,
        clearDrafts,
        refreshDrafts,
        editingBill,
        loadBillForEdit,
        exitEditMode,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useCart() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}

