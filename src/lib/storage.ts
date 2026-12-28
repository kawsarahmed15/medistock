import { apiRequest } from "./api-client";

export type PaymentMethod = "cash" | "online" | "credit";

export type Product = {
  id: string;
  name: string;
  category: string;
  price: number;
  costPrice?: number;
  stock: number;
  physicalStock?: number;
  lockedQty?: number;
  expiry: string; // ISO
  mrp?: number;
  pack?: string;
  batch?: string;
  manufacturer?: string;
  sku?: string;
  prescription?: boolean;
  taxPercent?: number;
  baseUnit?: string;
  packUnit?: string;
  conversionFactor?: number;
  packPrice?: number;
  packCostPrice?: number;
  createdAt: string;
  batches?: Product[];
};

export type BillItem = {
  productId: string;
  name: string;
  sku?: string;
  price: number;
  costPrice?: number;
  qty: number;
  taxPercent: number;
  mrp?: number;
  batch?: string;
  pack?: string;
  expiry?: string;
  freeQty?: number;
  conversionFactor?: number;
  isReturnItem?: boolean;
  returnBillNumber?: string;
  returnBillId?: string;
  returnDate?: string;
};

export type Bill = {
  id: string;
  number: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerDrugLicNo?: string;
  customerGstin?: string;
  customerNotes?: string;
  pharmacyName?: string;
  pharmacyPhone?: string;
  pharmacyAddress?: string;
  pharmacyGstNumber?: string;
  pharmacyDrugLicNo?: string;
  items: BillItem[];
  subtotal: number;
  tax: number;
  discount?: number;
  total: number;
  advanceAmount: number;
  advancePaymentMethod?: "cash" | "online";
  paymentMethod: PaymentMethod;
  status: "completed" | "pending" | "rejected" | "deleted";
  createdByRole?: "admin" | "employee";
  createdByName?: string;
  employeeId?: string;
  approvedAt?: string;
  approvedBy?: string;
  editCount?: number;
  isEdited?: boolean;
  lastEditedAt?: string;
  lastEditedBy?: string;
  createdAt: string;
  cashier?: string;
  originalSubtotal?: number;
  originalTax?: number;
  originalDiscount?: number;
  originalTotal?: number;
  returnedSubtotal?: number;
  returnedTax?: number;
  returnedDiscount?: number;
  returnedTotal?: number;
  hasReturns?: boolean;
  returns?: Array<{ id: string; number: string; discount?: number; total: number; date?: string; created_at?: string }>;
};

export type SaleChallanStatus = "draft" | "issued" | "partially_billed" | "billed" | "cancelled";

export type SaleChallanItem = {
  id?: string;
  productId?: string;
  batchId?: string;
  productName: string;
  batchNo?: string;
  expiryDate?: string;
  availableStock?: number;
  qty: number;
  freeQty: number;
  mrp?: number;
  rate: number;
  discountPercent: number;
  taxPercent: number;
  amount: number;
  billedQty?: number;
  billedFreeQty?: number;
  remainingQtyToBill?: number;
  pack?: string;
  sku?: string;
  conversionFactor?: number;
  reservation?: {
    id: string;
    reservedQty: number;
    billedQty: number;
    remainingQty: number;
    status: string;
  } | null;
};

export type SaleChallan = {
  id: string;
  challanNumber: string;
  challanDate: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerGstin?: string;
  notes?: string;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  status: SaleChallanStatus;
  createdByRole?: "admin" | "employee";
  createdByName?: string;
  employeeId?: string;
  createdAt: string;
  itemCount?: number;
  remainingReservedQty?: number;
  pharmacy?: {
    name: string;
    phone: string;
    address: string;
    gstin: string;
    drugLicNo: string;
    billColor: string;
    signature: string | null;
  };
  items: SaleChallanItem[];
  linkedInvoices?: Array<{
    billId: string;
    invoiceNumber: string;
    total?: number;
    status?: string;
    createdAt?: string;
  }>;
};

export type SaleChallanDashboardMetrics = {
  totalChallans: number;
  todayChallans: number;
  pendingChallans: number;
  partiallyBilledChallans: number;
  fullyBilledChallans: number;
  cancelledChallans: number;
  draftChallans: number;
  totalReservedStockValue: number;
};

type ProductRow = {
  id: string;
  name: string;
  category: string;
  price?: number | string;
  cost_price?: number | string | null;
  stock?: number;
  expiry?: string;
  mrp?: number | string | null;
  pack: string | null;
  batch?: string | null;
  manufacturer: string | null;
  sku: string | null;
  prescription: boolean | number;
  tax_percent: number | string;
  conversion_factor?: number | string;
  created_at: string;
  batches?: any[];
};

const num = (v: number | string | null | undefined) =>
  v == null ? undefined : typeof v === "string" ? Number(v) : v;

function rowToProduct(r: ProductRow): Product {
  const batchesList = Array.isArray(r.batches) ? r.batches : [];

  // FEFO sorting for active batch (nearest expiry with stock > 0, fallback to nearest expiry overall)
  const activeBatch = (() => {
    if (batchesList.length === 0) return null;
    const stockBatches = batchesList.filter((b) => (Number(b.available_qty) || 0) > 0);
    const list = stockBatches.length > 0 ? stockBatches : batchesList;
    return [...list].sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime())[0];
  })();

  const totalStock = batchesList.reduce((sum, b) => sum + (Number(b.available_qty) || 0), 0);
  const totalPhysical = batchesList.reduce((sum, b) => sum + (Number((b as any).physical_qty ?? b.available_qty) || 0), 0);
  const totalLocked = Number((r as any).locked_qty || 0);

  const baseConv = Number(r.conversion_factor) || 1;
  const activeConv = activeBatch ? (Number((activeBatch as any).conversion_factor || (activeBatch as any).conversionFactor) || baseConv) : baseConv;

  return {
    id: r.id,
    name: r.name,
    category: r.category,
    price: activeBatch ? Number(activeBatch.selling_price) : (Number(r.price) || 0),
    costPrice: activeBatch ? Number(activeBatch.purchase_price) : (r.cost_price != null ? Number(r.cost_price) : undefined),
    stock: activeBatch ? totalStock : (Number(r.stock) || 0),
    physicalStock: totalPhysical > 0 ? totalPhysical : (Number((r as any).total_stock ?? r.stock) || 0),
    lockedQty: totalLocked,
    expiry: activeBatch ? activeBatch.expiry_date : (r.expiry || "2030-12-31"),
    mrp: activeBatch ? Number(activeBatch.mrp) : (r.mrp != null ? Number(r.mrp) : undefined),
    pack: r.pack ?? undefined,
    batch: activeBatch ? activeBatch.batch_no : (r.batch ?? undefined),
    manufacturer: r.manufacturer ?? undefined,
    sku: r.sku ?? undefined,
    prescription: Boolean(r.prescription),
    taxPercent: Number(r.tax_percent) || 0,
    conversionFactor: activeConv,
    createdAt: r.created_at,
    batches: batchesList.map((b) => ({
      id: b.id,
      name: r.name,
      category: r.category,
      price: Number(b.selling_price) || 0,
      costPrice: Number(b.purchase_price) || 0,
      stock: Number(b.available_qty) || 0,
      physicalStock: Number((b as any).physical_qty ?? b.available_qty) || 0,
      lockedQty: Number((b as any).locked_qty || 0),
      expiry: b.expiry_date,
      mrp: Number(b.mrp) || 0,
      pack: r.pack ?? undefined,
      batch: b.batch_no,
      manufacturer: r.manufacturer ?? undefined,
      sku: (b.sku && b.sku !== "null" ? b.sku : r.sku) ?? undefined,
      prescription: Boolean(r.prescription),
      taxPercent: Number(r.tax_percent) || 0,
      conversionFactor: Number((b as any).conversion_factor || (b as any).conversionFactor) || baseConv,
      createdAt: b.created_at,
    })),
  };
}

export const productsStore = {
  async list(): Promise<Product[]> {
    const data = await apiRequest<ProductRow[]>("/products", { auth: true });
    return data.map(rowToProduct);
  },
  async listBatches(): Promise<Product[]> {
    const data = await apiRequest<any[]>("/products/batches", { auth: true });
    return data.map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category || "General",
      price: Number(b.selling_price) || 0,
      costPrice: Number(b.purchase_price) || 0,
      stock: Number(b.available_qty) || 0,
      physicalStock: Number(b.physical_qty ?? b.available_qty) || 0,
      lockedQty: Number(b.locked_qty || 0),
      expiry: b.expiry_date,
      mrp: Number(b.mrp) || 0,
      pack: b.pack ?? undefined,
      batch: b.batch_no,
      manufacturer: b.manufacturer ?? undefined,
      sku: b.sku ?? undefined,
      prescription: false,
      taxPercent: Number(b.tax_percent) || 0,
      createdAt: b.created_at,
      productId: b.product_id,
    }));
  },
  async add(p: Omit<Product, "id" | "createdAt">): Promise<Product> {
    const data = await apiRequest<ProductRow>("/products", { method: "POST", body: p, auth: true });
    return rowToProduct(data);
  },
  async update(id: string, patch: Partial<Product>): Promise<void> {
    await apiRequest(`/products/${id}`, { method: "PATCH", body: patch, auth: true });
  },
  async remove(id: string): Promise<void> {
    await apiRequest(`/products/${id}`, { method: "DELETE", auth: true });
  },
  async decrementStock(id: string, qty: number): Promise<void> {
    await apiRequest(`/products/${id}/decrement`, { method: "POST", body: { qty }, auth: true });
  },
  async addBatch(productId: string, batch: any): Promise<void> {
    await apiRequest(`/products/${productId}/batches`, { method: "POST", body: batch, auth: true });
  },
  async updateBatch(batchId: string, patch: any): Promise<void> {
    await apiRequest(`/products/batches/${batchId}`, { method: "PATCH", body: patch, auth: true });
  },
  async removeBatch(batchId: string): Promise<void> {
    await apiRequest(`/products/batches/${batchId}`, { method: "DELETE", auth: true });
  },
};

type BillRow = {
  id: string;
  number: string;
  customer_name: string | null;
  customer_phone: string | null;
  customer_address?: string | null;
  customer_drug_lic_no?: string | null;
  customer_gstin?: string | null;
  customer_notes: string | null;
  cashier: string | null;
  payment_method: PaymentMethod;
  advance_amount: number | string;
  advance_payment_method?: string | null;
  subtotal: number | string;
  tax: number | string;
  discount?: number | string;
  total: number | string;
  status?: "completed" | "pending" | "rejected" | "deleted";
  created_by_role?: "admin" | "employee";
  created_by_name?: string | null;
  employee_id?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  edit_count?: number | string | null;
  is_edited?: boolean | number | null;
  last_edited_at?: string | null;
  last_edited_by?: string | null;
  created_at: string;
  pharmacy_name?: string | null;
  pharmacy_phone?: string | null;
  pharmacy_address?: string | null;
  pharmacy_gst_number?: string | null;
  pharmacy_drug_lic_no?: string | null;
  original_subtotal?: number | string | null;
  original_tax?: number | string | null;
  original_discount?: number | string | null;
  original_total?: number | string | null;
  returned_subtotal?: number | string | null;
  returned_tax?: number | string | null;
  returned_discount?: number | string | null;
  returned_total?: number | string | null;
  has_returns?: boolean;
  returns?: any[];
};
type BillItemRow = {
  bill_id: string;
  product_id: string | null;
  name: string;
  sku: string | null;
  price: number | string;
  cost_price: number | string | null;
  qty: number;
  tax_percent: number | string;
  mrp: number | string | null;
  batch: string | null;
  pack: string | null;
  expiry: string | null;
  free_qty: number;
  conversion_factor?: number | string | null;
  is_return_item?: boolean;
  return_bill_number?: string | null;
  return_bill_id?: string | null;
  return_date?: string | null;
};

function rowToBill(b: BillRow, items: BillItemRow[]): Bill {
  return {
    id: b.id,
    number: b.number,
    customerName: b.customer_name ?? undefined,
    customerPhone: b.customer_phone ?? undefined,
    customerAddress: b.customer_address ?? undefined,
    customerDrugLicNo: b.customer_drug_lic_no ?? undefined,
    customerGstin: b.customer_gstin ?? undefined,
    customerNotes: b.customer_notes ?? undefined,
    cashier: b.cashier ?? undefined,
    paymentMethod: b.payment_method,
    advanceAmount: Number(b.advance_amount) || 0,
    advancePaymentMethod: (b.advance_payment_method as any) || undefined,
    subtotal: Number(b.subtotal) || 0,
    tax: Number(b.tax) || 0,
    discount: Number(b.discount) || 0,
    total: Number(b.total) || 0,
    status: b.status || "completed",
    createdByRole: b.created_by_role || "admin",
    createdByName: b.created_by_name ?? undefined,
    employeeId: b.employee_id ?? undefined,
    approvedAt: b.approved_at ?? undefined,
    approvedBy: b.approved_by ?? undefined,
    editCount: b.edit_count != null ? Number(b.edit_count) : 0,
    isEdited: Boolean(b.is_edited),
    lastEditedAt: b.last_edited_at ?? undefined,
    lastEditedBy: b.last_edited_by ?? undefined,
    createdAt: b.created_at,
    pharmacyName: b.pharmacy_name ?? undefined,
    pharmacyPhone: b.pharmacy_phone ?? undefined,
    pharmacyAddress: b.pharmacy_address ?? undefined,
    pharmacyGstNumber: b.pharmacy_gst_number ?? undefined,
    pharmacyDrugLicNo: b.pharmacy_drug_lic_no ?? undefined,
    originalSubtotal: num(b.original_subtotal),
    originalTax: num(b.original_tax),
    originalDiscount: num(b.original_discount),
    originalTotal: num(b.original_total),
    returnedSubtotal: num(b.returned_subtotal),
    returnedTax: num(b.returned_tax),
    returnedDiscount: num(b.returned_discount),
    returnedTotal: num(b.returned_total),
    hasReturns: Boolean(b.has_returns),
    returns: b.returns || [],
    items: items.map((it) => ({
      productId: it.product_id ?? "",
      name: it.name,
      sku: it.sku ?? undefined,
      price: Number(it.price) || 0,
      costPrice: num(it.cost_price),
      qty: Number(it.qty) || 0,
      taxPercent: Number(it.tax_percent) || 0,
      mrp: num(it.mrp),
      batch: it.batch ?? undefined,
      pack: it.pack ?? undefined,
      expiry: it.expiry ? it.expiry.substring(0, 10) : undefined,
      freeQty: Number(it.free_qty) || 0,
      conversionFactor: it.conversion_factor != null ? Number(it.conversion_factor) : undefined,
      isReturnItem: Boolean(it.is_return_item),
      returnBillNumber: it.return_bill_number ?? undefined,
      returnBillId: it.return_bill_id ?? undefined,
      returnDate: it.return_date ?? undefined,
    })),
  };
}

type BillResponse = BillRow & { items: BillItemRow[] };

export type BillVersion = {
  id: string;
  versionNumber: number;
  editReason?: string | null;
  editedBy?: string | null;
  createdAt: string;
  snapshot: {
    id: string;
    number: string;
    customerName?: string | null;
    customerPhone?: string | null;
    customerAddress?: string | null;
    customerDrugLicNo?: string | null;
    customerGstin?: string | null;
    customerNotes?: string | null;
    cashier?: string | null;
    paymentMethod: PaymentMethod;
    advanceAmount: number;
    advancePaymentMethod?: "cash" | "online";
    subtotal: number;
    tax: number;
    discount: number;
    total: number;
    status?: string;
    createdAt?: string;
    items: BillItem[];
  } | null;
};

export const billsStore = {
  async list(status?: "all" | "completed" | "pending" | "rejected" | "deleted", employeeId?: string): Promise<Bill[]> {
    const params = new URLSearchParams();
    if (status && status !== "all") params.append("status", status);
    if (employeeId) params.append("employeeId", employeeId);
    const qs = params.toString() ? `?${params.toString()}` : "";
    const data = await apiRequest<BillResponse[]>(`/bills${qs}`, { auth: true });
    return data.map((b) => rowToBill(b, b.items || []));
  },
  async getPendingCount(): Promise<number> {
    try {
      const data = await apiRequest<{ count: number }>("/bills/pending-count", { auth: true });
      return data.count || 0;
    } catch {
      return 0;
    }
  },
  async get(id: string): Promise<Bill | null> {
    const data = await apiRequest<BillResponse>(`/bills/${id}`, { auth: true });
    return data ? rowToBill(data, data.items || []) : null;
  },
  async add(b: Omit<Bill, "id" | "number" | "createdAt" | "status" | "approvedAt" | "approvedBy"> & { status?: string; draftId?: string; originalBillId?: string }): Promise<Bill> {
    const data = await apiRequest<BillResponse>("/bills", { method: "POST", body: b, auth: true });
    return rowToBill(data, data.items || []);
  },
  async update(
    id: string,
    b: {
      customerName?: string;
      customerPhone?: string;
      customerAddress?: string;
      customerDrugLicNo?: string;
      customerGstin?: string;
      customerNotes?: string;
      paymentMethod: PaymentMethod;
      advanceAmount?: number;
      advancePaymentMethod?: "cash" | "online";
      discount?: number;
      subtotal: number;
      tax: number;
      total: number;
      editReason?: string;
      items: BillItem[];
    }
  ): Promise<Bill> {
    const data = await apiRequest<BillResponse>(`/bills/${id}`, { method: "PUT", body: b, auth: true });
    return rowToBill(data, data.items || []);
  },
  async getVersions(id: string): Promise<{ billId: string; invoiceNo: string; editCount: number; isEdited: boolean; versions: BillVersion[] }> {
    return await apiRequest(`/bills/${id}/versions`, { auth: true });
  },
  async approve(id: string): Promise<void> {
    await apiRequest(`/bills/${id}/approve`, { method: "POST", auth: true });
  },
  async reject(id: string): Promise<void> {
    await apiRequest(`/bills/${id}/reject`, { method: "POST", auth: true });
  },
  async delete(id: string): Promise<{ message: string; bill?: { id: string; number: string; status: string } }> {
    return await apiRequest(`/bills/${id}`, { method: "DELETE", auth: true });
  },
  async updateCustomer(
    id: string,
    data: {
      customerName?: string;
      customerPhone?: string;
      customerAddress?: string;
      customerDrugLicNo?: string;
      customerGstin?: string;
      customerNotes?: string;
    }
  ): Promise<void> {
    await apiRequest(`/bills/${id}/customer`, { method: "PATCH", body: data, auth: true });
  },
};

export const draftBillsStore = {
  async list(): Promise<any[]> {
    try {
      const data = await apiRequest<any[]>("/bills/drafts", { auth: true });
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },
  async save(draft: any): Promise<any> {
    const res = await apiRequest<{ success: boolean; draft: any }>("/bills/drafts", {
      method: "POST",
      body: draft,
      auth: true,
    });
    return res?.draft || draft;
  },
  async delete(id: string): Promise<void> {
    await apiRequest(`/bills/drafts/${encodeURIComponent(id)}`, { method: "DELETE", auth: true });
  },
  async clear(): Promise<void> {
    await apiRequest("/bills/drafts", { method: "DELETE", auth: true });
  },
};

export const challansStore = {
  async list(filters?: {
    status?: string;
    from?: string;
    to?: string;
    customer?: string;
    q?: string;
  }): Promise<SaleChallan[]> {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== "all") params.append("status", filters.status);
    if (filters?.from) params.append("from", filters.from);
    if (filters?.to) params.append("to", filters.to);
    if (filters?.customer) params.append("customer", filters.customer);
    if (filters?.q) params.append("q", filters.q);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return await apiRequest<SaleChallan[]>(`/challans${qs}`, { auth: true });
  },

  async get(id: string): Promise<SaleChallan> {
    return await apiRequest<SaleChallan>(`/challans/${id}`, { auth: true });
  },

  async getNextNumber(): Promise<string> {
    const res = await apiRequest<{ nextNumber: string }>("/challans/next-number", { auth: true });
    return res.nextNumber;
  },

  async getDashboardMetrics(): Promise<SaleChallanDashboardMetrics> {
    return await apiRequest<SaleChallanDashboardMetrics>("/challans/dashboard-metrics", { auth: true });
  },

  async create(challan: Partial<SaleChallan>): Promise<{ success: boolean; challan: SaleChallan }> {
    return await apiRequest<{ success: boolean; challan: SaleChallan }>("/challans", {
      method: "POST",
      body: challan,
      auth: true,
    });
  },

  async update(id: string, challan: Partial<SaleChallan>): Promise<{ success: boolean; challan: SaleChallan }> {
    return await apiRequest<{ success: boolean; challan: SaleChallan }>(`/challans/${id}`, {
      method: "PUT",
      body: challan,
      auth: true,
    });
  },

  async cancel(id: string): Promise<{ success: boolean; message: string }> {
    return await apiRequest<{ success: boolean; message: string }>(`/challans/${id}/cancel`, {
      method: "POST",
      auth: true,
    });
  },

  async generateBill(
    id: string,
    options?: {
      paymentMethod?: string;
      advanceAmount?: number;
      notes?: string;
      items?: Array<{ challanItemId: string; qty: number; freeQty?: number }>;
    }
  ): Promise<{ success: boolean; billId: string; invoiceNumber: string; challanStatus: string; total: number }> {
    return await apiRequest<{ success: boolean; billId: string; invoiceNumber: string; challanStatus: string; total: number }>(
      `/challans/${id}/generate-bill`,
      {
        method: "POST",
        body: options || {},
        auth: true,
      }
    );
  },
};

export type Customer = {
  phone: string;
  name: string;
  address?: string;
  drugLicNo?: string;
  gstin?: string;
  notes?: string;
  visits: number;
  totalSpent: number;
  totalCredit: number;
  totalPaid: number;
  balance: number;
  lastVisit: string; // ISO
};

export type CustomerProductPrice = {
  price: number;
  billNumber?: string;
  updatedAt?: string;
  productName?: string;
  productId?: string;
};

export const customersStore = {
  async getProductPrices(name?: string, phone?: string): Promise<Record<string, CustomerProductPrice>> {
    if (!name && !phone) return {};
    const params = new URLSearchParams();
    if (name) params.set("name", name);
    if (phone) params.set("phone", phone);
    try {
      const data = await apiRequest<Record<string, CustomerProductPrice>>(`/customers/product-prices?${params.toString()}`, { auth: true });
      return data || {};
    } catch {
      return {};
    }
  },
  async list(from?: string, to?: string): Promise<Customer[]> {
    const params = new URLSearchParams();
    if (from) params.append("from", from);
    if (to) params.append("to", to);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return await apiRequest<Customer[]>(`/customers${qs}`, { auth: true });
  },
  async addPayment(data: {
    phone: string;
    name: string;
    amount: number;
    method: PaymentMethod;
    notes?: string;
  }): Promise<{ success: boolean; id: string }> {
    return await apiRequest<{ success: boolean; id: string }>("/customers/pay", {
      method: "POST",
      body: data,
      auth: true,
    });
  },
  async getCreditHistory(phone: string, name?: string): Promise<any[]> {
    const params = new URLSearchParams();
    if (name) params.append("name", name);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return await apiRequest<any[]>(`/customers/${encodeURIComponent(phone || "none")}/credit-history${qs}`, {
      auth: true,
    });
  },
  async getAllPayments(
    from?: string,
    to?: string,
  ): Promise<{ id: string; amount: number; method: string; created_at: string; customer_name?: string; customer_phone?: string }[]> {
    const params = new URLSearchParams();
    if (from) params.append("from", from);
    if (to) params.append("to", to);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return await apiRequest<any[]>(`/customers/payments/all${qs}`, { auth: true });
  },
  async update(
    phone: string,
    data: { name?: string; phone?: string; address?: string; drugLicNo?: string; gstin?: string; notes?: string; oldName?: string },
  ): Promise<{ success: boolean }> {
    return await apiRequest<{ success: boolean }>(`/customers/${encodeURIComponent(phone || "none")}`, {
      method: "PUT",
      body: data,
      auth: true,
    });
  },
};

const THEME_KEY = "pharma.theme";
export const themeStore = {
  get: (): "light" | "dark" => {
    if (typeof window === "undefined") return "light";
    return (window.localStorage.getItem(THEME_KEY) as "light" | "dark") ?? "light";
  },
  set: (t: "light" | "dark") => {
    if (typeof window !== "undefined") window.localStorage.setItem(THEME_KEY, t);
  },
};

export function setStorageUser(_userId: string | null) {}

export type PurchaseItem = {
  id: string;
  purchaseId: string;
  productId: string;
  name: string;
  sku?: string;
  hsn?: string;
  qty: number;
  freeQty: number;
  costPrice: number;
  mrp?: number;
  taxPercent: number;
  batch?: string;
  expiry?: string;
  pack?: string;
  saleRate?: number;
  conversionFactor?: number;
  isReturnItem?: boolean;
  returnPurchaseNumber?: string;
  returnBillNumber?: string;
  returnPurchaseId?: string;
  returnDate?: string;
};

export type Purchase = {
  id: string;
  number: string;
  supplierName?: string;
  supplierPhone?: string;
  supplierInvoice?: string;
  notes?: string;
  paymentStatus: "paid" | "unpaid" | "partial";
  paymentMethod: "cash" | "online" | "credit" | "cheque" | "bank_transfer";
  amountPaid: number;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  createdAt: string;
  createdBy?: string;
  originalSubtotal?: number;
  originalTax?: number;
  originalDiscount?: number;
  originalTotal?: number;
  returnedSubtotal?: number;
  returnedTax?: number;
  returnedDiscount?: number;
  returnedTotal?: number;
  hasReturns?: boolean;
  returns?: Array<{ id: string; number: string; discount?: number; total: number; date?: string; created_at?: string }>;
  items: PurchaseItem[];
};

function rowToPurchase(p: any, items: any[]): Purchase {
  return {
    id: p.id,
    number: p.number,
    supplierName: p.supplier_name ?? undefined,
    supplierPhone: p.supplier_phone ?? undefined,
    supplierInvoice: p.supplier_invoice ?? undefined,
    notes: p.notes ?? undefined,
    paymentStatus: p.payment_status,
    paymentMethod: p.payment_method,
    amountPaid: Number(p.amount_paid) || 0,
    subtotal: Number(p.subtotal) || 0,
    tax: Number(p.tax) || 0,
    discount: Number(p.discount) || 0,
    total: Number(p.total) || 0,
    createdAt: p.created_at,
    createdBy: p.created_by ?? undefined,
    originalSubtotal: num(p.original_subtotal),
    originalTax: num(p.original_tax),
    originalTotal: num(p.original_total),
    returnedSubtotal: num(p.returned_subtotal),
    returnedTax: num(p.returned_tax),
    returnedTotal: num(p.returned_total),
    hasReturns: Boolean(p.has_returns),
    returns: p.returns || [],
    items: items.map((it: any) => ({
      id: it.id,
      purchaseId: it.purchase_id,
      productId: it.product_id,
      name: it.name,
      sku: it.sku ?? undefined,
      hsn: it.sku ?? undefined,
      qty: Number(it.qty) || 0,
      freeQty: Number(it.free_qty) || 0,
      costPrice: Number(it.cost_price) || 0,
      taxPercent: Number(it.tax_percent) || 0,
      mrp: it.mrp ? Number(it.mrp) : undefined,
      batch: it.batch ?? undefined,
      pack: it.pack ?? undefined,
      expiry: it.expiry ? it.expiry.substring(0, 10) : undefined,
      saleRate: it.sale_rate ? Number(it.sale_rate) : undefined,
      conversionFactor: it.conversion_factor != null ? Number(it.conversion_factor) : (it.conversionFactor ? Number(it.conversionFactor) : undefined),
      isReturnItem: Boolean(it.is_return_item),
      returnPurchaseNumber: it.return_purchase_number ?? undefined,
      returnBillNumber: it.return_purchase_number ?? it.return_bill_number ?? undefined,
      returnPurchaseId: it.return_purchase_id ?? undefined,
      returnDate: it.return_date ?? undefined,
    }))
  };
}

export type PurchaseDraft = {
  id: string;
  name: string;
  supplierName: string;
  supplierPhone?: string;
  supplierInvoice?: string;
  supplierGst?: string;
  supplierDl?: string;
  supplierAddress?: string;
  supplierEmail?: string;
  invoiceDate?: string;
  purchaseDate?: string;
  paymentMode?: "cash" | "online" | "credit" | "bank_transfer";
  creditDays?: number;
  dueDate?: string;
  transportName?: string;
  lrNumber?: string;
  remarks?: string;
  discount?: number;
  subtotal?: number;
  tax?: number;
  total: number;
  lines: any[];
  createdAt: string;
  updatedAt: string;
};

export type SupplierCredit = {
  name: string;
  phone: string;
  totalPurchases: number;
  totalAmount: number;
  totalCredit: number;
  totalPaid: number;
  balance: number;
  lastPurchaseDate: string;
  lastInvoiceNumber: string;
};

export type SupplierCreditHistoryItem = {
  id: string;
  type: "purchase" | "return" | "payment";
  number?: string;
  supplier_invoice?: string | null;
  amount: number;
  method?: string;
  is_advance?: boolean;
  notes?: string | null;
  created_at: string;
};

export const purchasesStore = {
  async list(): Promise<Purchase[]> {
    const data = await apiRequest<any[]>("/purchases", { auth: true });
    return data.map((p) => rowToPurchase(p, p.items || []));
  },
  async get(id: string): Promise<Purchase> {
    const data = await apiRequest<any>(`/purchases/${id}`, { auth: true });
    return rowToPurchase(data, data.items || []);
  },
  async add(
    purchase: Omit<Purchase, "id" | "number" | "createdAt" | "items"> & {
      items: (Omit<PurchaseItem, "id" | "purchaseId" | "productId"> & { productId?: string })[];
      draftId?: string;
    },
  ): Promise<Purchase> {
    const data = await apiRequest<any>("/purchases", {
      method: "POST",
      body: purchase,
      auth: true,
    });
    return rowToPurchase(data, data.items || []);
  },
  async remove(id: string): Promise<void> {
    await apiRequest<void>(`/purchases/${id}`, {
      method: "DELETE",
      auth: true,
    });
  },
  async settle(
    id: string,
    payload: { paymentMethod?: string; amountPaid?: number },
  ): Promise<void> {
    await apiRequest(`/purchases/${id}/settle`, {
      method: "PATCH",
      body: payload,
      auth: true,
    });
  },
  async listDrafts(): Promise<PurchaseDraft[]> {
    return apiRequest<PurchaseDraft[]>("/purchases/drafts", { auth: true });
  },
  async saveDraft(draft: Partial<PurchaseDraft> & { lines: any[] }): Promise<{ success: boolean; draft: PurchaseDraft }> {
    return apiRequest<{ success: boolean; draft: PurchaseDraft }>("/purchases/drafts", {
      method: "POST",
      body: draft,
      auth: true,
    });
  },
  async deleteDraft(id: string): Promise<void> {
    await apiRequest(`/purchases/drafts/${id}`, {
      method: "DELETE",
      auth: true,
    });
  },
  async getSupplierCredits(): Promise<SupplierCredit[]> {
    return apiRequest<SupplierCredit[]>("/purchases/suppliers/credit", { auth: true });
  },
  async paySupplier(payload: {
    supplierName: string;
    supplierPhone?: string;
    purchaseId?: string;
    amount: number;
    method: "cash" | "online" | "bank_transfer";
    notes?: string;
  }): Promise<{ success: boolean; id: string }> {
    return apiRequest<{ success: boolean; id: string }>("/purchases/suppliers/pay", {
      method: "POST",
      body: payload,
      auth: true,
    });
  },
  async getSupplierCreditHistory(name: string, phone?: string): Promise<SupplierCreditHistoryItem[]> {
    const params = new URLSearchParams();
    if (name) params.set("name", name);
    if (phone) params.set("phone", phone);
    return apiRequest<SupplierCreditHistoryItem[]>(
      `/purchases/suppliers/credit-history?${params.toString()}`,
      { auth: true },
    );
  },
};

export interface Employee {
  id: string;
  userId: string;
  name: string;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  status: "active" | "disabled";
  createdAt: string;
  updatedAt: string;
}

export const employeesStore = {
  async list(): Promise<Employee[]> {
    const data = await apiRequest<{ employees: any[] }>("/employees", { auth: true });
    return (data.employees || []).map((e) => ({
      id: e.id,
      userId: e.user_id,
      name: e.name,
      username: e.username ?? null,
      email: e.email ?? null,
      phone: e.phone ?? null,
      status: e.status || "active",
      createdAt: e.created_at,
      updatedAt: e.updated_at,
    }));
  },
  async create(payload: { name: string; username: string; email?: string | null; phone?: string | null; password: string; status?: "active" | "disabled" }): Promise<Employee> {
    const data = await apiRequest<{ message: string; employee: any }>("/employees", {
      method: "POST",
      body: payload,
      auth: true,
    });
    const e = data.employee;
    return {
      id: e.id,
      userId: e.user_id,
      name: e.name,
      username: e.username ?? null,
      email: e.email ?? null,
      phone: e.phone ?? null,
      status: e.status || "active",
      createdAt: e.created_at,
      updatedAt: e.updated_at,
    };
  },
  async update(id: string, payload: { name?: string; username?: string; email?: string | null; phone?: string | null; status?: "active" | "disabled" }): Promise<Employee> {
    const data = await apiRequest<{ message: string; employee: any }>(`/employees/${id}`, {
      method: "PATCH",
      body: payload,
      auth: true,
    });
    const e = data.employee;
    return {
      id: e.id,
      userId: e.user_id,
      name: e.name,
      username: e.username ?? null,
      email: e.email ?? null,
      phone: e.phone ?? null,
      status: e.status || "active",
      createdAt: e.created_at,
      updatedAt: e.updated_at,
    };
  },
  async updatePassword(id: string, password: string): Promise<void> {
    await apiRequest(`/employees/${id}/password`, {
      method: "PATCH",
      body: { password },
      auth: true,
    });
  },
  async toggleStatus(id: string, status: "active" | "disabled"): Promise<void> {
    await apiRequest(`/employees/${id}/status`, {
      method: "PATCH",
      body: { status },
      auth: true,
    });
  },
  async delete(id: string): Promise<void> {
    await apiRequest(`/employees/${id}`, {
      method: "DELETE",
      auth: true,
    });
  },
};
