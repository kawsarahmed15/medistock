import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { buildApiError, generateId } from "../utils.js";
import { requireAuth, requireAdminOnly } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/pending-count", async (req, res, next) => {
  try {
    let query = `SELECT COUNT(*) AS count FROM bills WHERE user_id = ? AND status = 'pending'`;
    const params = [req.auth.userId];

    if (req.auth.isEmployee) {
      const empName = req.auth.employeeName || req.auth.name;
      if (req.auth.employeeId) {
        query += ` AND (employee_id = ? OR created_by_name = ? OR cashier = ?)`;
        params.push(req.auth.employeeId, empName, empName);
      } else {
        query += ` AND (created_by_name = ? OR cashier = ?)`;
        params.push(empName, empName);
      }
    }

    const [rows] = await pool.query(query, params);
    res.json({ count: Number(rows[0]?.count || 0) });
  } catch (error) {
    next(error);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const statusParam = req.query.status ? String(req.query.status).trim().toLowerCase() : null;
    let query = `SELECT b.id, b.number, b.customer_name, b.customer_phone, b.customer_address, b.customer_drug_lic_no, b.customer_gstin, b.customer_notes, b.cashier, b.payment_method, b.advance_amount, b.advance_payment_method, b.subtotal, b.tax, b.discount, b.total, b.status, b.created_by_role, b.created_by_name, b.employee_id, b.challan_id, b.challan_number, b.approved_at, b.approved_by, b.edit_count, b.is_edited, b.last_edited_at, b.last_edited_by, b.created_at,
              u.pharmacy_name, u.pharmacy_phone, u.pharmacy_address, u.gst_number AS pharmacy_gst_number, u.drug_lic_no AS pharmacy_drug_lic_no
       FROM bills b
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.user_id = ?`;
    const params = [req.auth.userId];

    if (req.auth.isEmployee) {
      const empName = req.auth.employeeName || req.auth.name;
      if (req.auth.employeeId) {
        query += ` AND (b.employee_id = ? OR b.created_by_name = ? OR b.cashier = ?)`;
        params.push(req.auth.employeeId, empName, empName);
      } else {
        query += ` AND (b.created_by_name = ? OR b.cashier = ?)`;
        params.push(empName, empName);
      }
    } else {
      const employeeIdParam = req.query.employeeId ? String(req.query.employeeId).trim() : null;
      if (employeeIdParam) {
        query += ` AND (b.employee_id = ? OR b.created_by_name = ?)`;
        params.push(employeeIdParam, employeeIdParam);
      }
    }

    if (statusParam === "pending") {
      query += ` AND b.status = 'pending'`;
    } else if (statusParam === "completed") {
      query += ` AND (b.status = 'completed' OR b.status IS NULL)`;
    } else if (statusParam === "rejected") {
      query += ` AND b.status = 'rejected'`;
    } else if (statusParam === "deleted") {
      query += ` AND b.status = 'deleted'`;
    }

    query += ` ORDER BY b.created_at DESC LIMIT 500`;

    const [bills] = await pool.query(query, params);

    if (bills.length === 0) {
      res.json([]);
      return;
    }

    const ids = bills.map((bill) => bill.id);
    const placeholders = ids.map(() => "?").join(",");
    const [items] = await pool.query(
      `SELECT bill_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor
       FROM bill_items
       WHERE user_id = ? AND bill_id IN (${placeholders})`,
      [req.auth.userId, ...ids],
    );

    const map = new Map();
    for (const item of items) {
      item.qty = Number(item.qty || 0);
      item.price = Number(item.price || 0);
      item.free_qty = Number(item.free_qty || 0);
      item.tax_percent = Number(item.tax_percent || 0);
      const arr = map.get(item.bill_id) || [];
      arr.push(item);
      map.set(item.bill_id, arr);
    }

    const data = bills.map((bill) => ({
      ...bill,
      items: map.get(bill.id) || [],
    }));

    await attachReturnsToBills(pool, req.auth.userId, data);

    res.json(data);
  } catch (error) {
    next(error);
  }
});

async function syncDraftItems(conn, userId, draftId, items) {
  await conn.query("DELETE FROM draft_bill_items WHERE draft_id = ? AND user_id = ?", [draftId, userId]);

  if (!Array.isArray(items) || items.length === 0) return;

  for (const item of items) {
    if (!item) continue;
    const rawId = (item.productId && String(item.productId).trim()) ||
                  (item.product_id && String(item.product_id).trim()) ||
                  (item.product?.id && String(item.product.id).trim()) || null;
    const rawName = (item.name && String(item.name).trim()) ||
                    (item.product?.name && String(item.product.name).trim()) || "Unknown Product";
    const rawBatch = (item.batch && String(item.batch).trim()) ||
                     (item.product?.batch && String(item.product.batch).trim()) || null;
    const itemQty = Math.abs(Number(item.qty || 0)) + Math.abs(Number(item.freeQty || item.free_qty || 0));

    if (itemQty <= 0) continue;

    let targetProductId = null;
    let targetBatchId = null;
    let targetBatchNo = rawBatch;

    if (rawId) {
      const [pCheck] = await conn.query("SELECT id FROM products WHERE user_id = ? AND id = ? LIMIT 1", [userId, rawId]);
      if (pCheck.length > 0) {
        targetProductId = pCheck[0].id;
      } else {
        const [bCheck] = await conn.query(
          "SELECT b.id, b.product_id, b.batch_no FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND b.id = ? LIMIT 1",
          [userId, rawId]
        );
        if (bCheck.length > 0) {
          targetBatchId = bCheck[0].id;
          targetProductId = bCheck[0].product_id;
          if (!targetBatchNo) targetBatchNo = bCheck[0].batch_no;
        }
      }
    }

    if (!targetProductId && rawName) {
      const [pMatch] = await conn.query(
        "SELECT id FROM products WHERE user_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
        [userId, rawName]
      );
      if (pMatch.length > 0) {
        targetProductId = pMatch[0].id;
      }
    }

    if (targetProductId && targetBatchNo && !targetBatchId) {
      const [bMatch] = await conn.query(
        "SELECT id, batch_no FROM product_batches WHERE product_id = ? AND LOWER(TRIM(batch_no)) = LOWER(TRIM(?)) LIMIT 1",
        [targetProductId, targetBatchNo]
      );
      if (bMatch.length > 0) {
        targetBatchId = bMatch[0].id;
        targetBatchNo = bMatch[0].batch_no;
      }
    }

    const itemId = `dbi_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await conn.query(
      `INSERT INTO draft_bill_items (id, draft_id, user_id, product_id, batch_id, batch_no, product_name, qty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [itemId, draftId, userId, targetProductId, targetBatchId, targetBatchNo, rawName, itemQty]
    );
  }
}

router.get("/drafts", async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, customer_name, customer_phone, total, created_by_name, data, created_at, updated_at
       FROM draft_bills
       WHERE user_id = ? AND (draft_type IS NULL OR draft_type = 'sale')
       ORDER BY updated_at DESC`,
      [req.auth.userId]
    );

    const drafts = rows.map((r) => {
      let parsed = {};
      try {
        parsed = typeof r.data === "string" ? JSON.parse(r.data) : (r.data || {});
      } catch {
        parsed = {};
      }
      return {
        ...parsed,
        id: r.id,
        name: r.name || parsed.name || "Draft Bill",
        createdAt: parsed.createdAt || (r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString()),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : (parsed.updatedAt || new Date().toISOString()),
      };
    });

    res.json(drafts);
  } catch (error) {
    next(error);
  }
});

router.post("/drafts", async (req, res, next) => {
  try {
    const draft = req.body;
    if (!draft || typeof draft !== "object") {
      throw buildApiError(400, "Draft body is required");
    }

    const id = String(draft.id || "").trim() || `draft_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const name = String(draft.name || "Draft Bill").trim();
    const customerName = draft.customer?.name ? String(draft.customer.name).trim() : null;
    const customerPhone = draft.customer?.phone ? String(draft.customer.phone).trim() : null;
    const total = Number(draft.total) || 0;
    const createdByName = req.auth.isEmployee ? req.auth.employeeName : req.auth.name;
    const cleanDraft = {
      ...draft,
      id,
      name,
    };
    const dataStr = JSON.stringify(cleanDraft);

    await withTransaction(async (conn) => {
      await conn.query(
        `INSERT INTO draft_bills (id, user_id, name, customer_name, customer_phone, total, draft_type, created_by_name, data, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'sale', ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           customer_name = VALUES(customer_name),
           customer_phone = VALUES(customer_phone),
           total = VALUES(total),
           draft_type = 'sale',
           created_by_name = VALUES(created_by_name),
           data = VALUES(data),
           updated_at = NOW()`,
        [id, req.auth.userId, name, customerName, customerPhone, total, createdByName, dataStr]
      );

      await syncDraftItems(conn, req.auth.userId, id, draft.items || []);
    });

    res.status(200).json({ success: true, draft: cleanDraft });
  } catch (error) {
    next(error);
  }
});

router.delete("/drafts/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    await withTransaction(async (conn) => {
      await conn.query(`DELETE FROM draft_bill_items WHERE user_id = ? AND draft_id = ?`, [req.auth.userId, id]);
      await conn.query(`DELETE FROM draft_bills WHERE user_id = ? AND id = ?`, [req.auth.userId, id]);
    });
    res.json({ success: true, id });
  } catch (error) {
    next(error);
  }
});

router.delete("/drafts", async (req, res, next) => {
  try {
    await withTransaction(async (conn) => {
      await conn.query(
        `DELETE FROM draft_bill_items
         WHERE user_id = ? AND draft_id IN (
           SELECT id FROM draft_bills WHERE user_id = ? AND (draft_type IS NULL OR draft_type = 'sale')
         )`,
        [req.auth.userId, req.auth.userId]
      );
      await conn.query(
        `DELETE FROM draft_bills WHERE user_id = ? AND (draft_type IS NULL OR draft_type = 'sale')`,
        [req.auth.userId]
      );
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    let query = `SELECT b.id, b.number, b.customer_name, b.customer_phone, b.customer_address, b.customer_drug_lic_no, b.customer_gstin, b.customer_notes, b.cashier, b.payment_method, b.advance_amount, b.advance_payment_method,
              b.subtotal, b.tax, b.discount, b.total, b.status, b.created_by_role, b.created_by_name, b.employee_id, b.challan_id, b.challan_number, b.approved_at, b.approved_by, b.edit_count, b.is_edited, b.last_edited_at, b.last_edited_by, b.created_at,
              u.pharmacy_name, u.pharmacy_phone, u.pharmacy_address, u.gst_number AS pharmacy_gst_number, u.drug_lic_no AS pharmacy_drug_lic_no
       FROM bills b
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.user_id = ? AND b.id = ?`;
    const params = [req.auth.userId, req.params.id];

    if (req.auth.isEmployee) {
      const empName = req.auth.employeeName || req.auth.name;
      if (req.auth.employeeId) {
        query += ` AND (b.employee_id = ? OR b.created_by_name = ? OR b.cashier = ?)`;
        params.push(req.auth.employeeId, empName, empName);
      } else {
        query += ` AND (b.created_by_name = ? OR b.cashier = ?)`;
        params.push(empName, empName);
      }
    }

    query += ` LIMIT 1`;

    const [rows] = await pool.query(query, params);
    const bill = rows[0];
    if (!bill) {
      throw buildApiError(404, "Bill not found");
    }

    const [items] = await pool.query(
      `SELECT bill_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor
       FROM bill_items
       WHERE user_id = ? AND bill_id = ?`,
      [req.auth.userId, req.params.id],
    );

    for (const item of items) {
      item.qty = Number(item.qty || 0);
      item.price = Number(item.price || 0);
      item.free_qty = Number(item.free_qty || 0);
      item.tax_percent = Number(item.tax_percent || 0);
    }

    const billData = { ...bill, items };
    await attachReturnsToBills(pool, req.auth.userId, [billData]);

    res.json(billData);
  } catch (error) {
    next(error);
  }
});

async function attachReturnsToBills(connOrPool, userId, bills) {
  if (!bills || bills.length === 0) return;

  const regularBills = bills.filter((b) => b.number && !String(b.number).startsWith("SR-"));
  if (regularBills.length === 0) return;

  const [returnBills] = await connOrPool.query(
    `SELECT id, number, customer_notes, subtotal, tax, discount, total, created_at
     FROM bills
     WHERE user_id = ? AND number LIKE 'SR-%' AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))`,
    [userId]
  );

  if (returnBills.length === 0) return;

  const returnBillIds = returnBills.map((rb) => rb.id);
  const placeholders = returnBillIds.map(() => "?").join(",");
  const [returnItems] = await connOrPool.query(
    `SELECT bill_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor
     FROM bill_items
     WHERE user_id = ? AND bill_id IN (${placeholders})`,
    [userId, ...returnBillIds]
  );

  const returnItemsMap = new Map();
  for (const item of returnItems) {
    const arr = returnItemsMap.get(item.bill_id) || [];
    arr.push(item);
    returnItemsMap.set(item.bill_id, arr);
  }

  for (const rb of returnBills) {
    rb.items = returnItemsMap.get(rb.id) || [];
  }

  for (const bill of regularBills) {
    const billNum = String(bill.number).trim();
    const billId = String(bill.id).trim();

    const matchingReturns = returnBills.filter((rb) => {
      const notes = String(rb.customer_notes || "").trim();
      return notes.includes(billNum) || (billId && notes.includes(billId));
    });

    if (matchingReturns.length > 0) {
      let returnedSubtotal = 0;
      let returnedTax = 0;
      let returnedDiscount = 0;
      let returnedTotal = 0;
      const attachedReturnItems = [];

      for (const rb of matchingReturns) {
        returnedSubtotal += Number(rb.subtotal || 0);
        returnedTax += Number(rb.tax || 0);
        returnedDiscount += Number(rb.discount || 0);
        returnedTotal += Number(rb.total || 0);

        for (const it of rb.items) {
          attachedReturnItems.push({
            bill_id: bill.id,
            product_id: it.product_id,
            name: it.name,
            sku: it.sku,
            price: Number(it.price || 0),
            cost_price: it.cost_price != null ? Number(it.cost_price) : null,
            qty: Number(it.qty || 0),
            tax_percent: Number(it.tax_percent || 0),
            mrp: it.mrp != null ? Number(it.mrp) : null,
            batch: it.batch,
            pack: it.pack,
            expiry: it.expiry,
            free_qty: Number(it.free_qty || 0),
            conversion_factor: it.conversion_factor,
            is_return_item: true,
            return_bill_number: rb.number,
            return_bill_id: rb.id,
            return_date: rb.created_at,
          });
        }
      }

      bill.original_subtotal = Number(bill.subtotal || 0);
      bill.original_tax = Number(bill.tax || 0);
      bill.original_discount = Number(bill.discount || 0);
      bill.original_total = Number(bill.total || 0);
      bill.returned_subtotal = Number(returnedSubtotal.toFixed(2));
      bill.returned_tax = Number(returnedTax.toFixed(2));
      bill.returned_discount = Number(returnedDiscount.toFixed(2));
      bill.returned_total = Number(returnedTotal.toFixed(2));

      bill.subtotal = Number((Number(bill.subtotal || 0) + returnedSubtotal).toFixed(2));
      bill.tax = Number((Number(bill.tax || 0) + returnedTax).toFixed(2));
      bill.discount = Number((Number(bill.discount || 0) + returnedDiscount).toFixed(2));
      bill.total = Number((Number(bill.total || 0) + returnedTotal).toFixed(2));

      bill.items = [...(bill.items || []), ...attachedReturnItems];
      bill.has_returns = true;
      bill.returns = matchingReturns.map((rb) => ({
        id: rb.id,
        number: rb.number,
        discount: Number(rb.discount || 0),
        total: Number(rb.total || 0),
        created_at: rb.created_at,
      }));
    }
  }
}

async function applyStockDeduction(conn, userId, items, invoiceNo, customerName) {
  if (!items || items.length === 0) return;

  // Idempotency check: prevent duplicate stock deduction for the same invoice
  if (invoiceNo) {
    const [existing] = await conn.query(
      `SELECT id FROM product_history WHERE user_id = ? AND invoice_no = ? AND action = 'sale' LIMIT 1`,
      [userId, invoiceNo]
    );
    if (existing.length > 0) {
      console.warn(`[Stock] Stock deduction already applied for invoice ${invoiceNo}. Skipping duplicate deduction.`);
      return;
    }
  }

  for (const item of items) {
    let rawId = (item.productId && String(item.productId).trim()) || (item.product_id && String(item.product_id).trim()) || null;
    let targetProductId = null;

    if (rawId && rawId !== "") {
      // 1. Check if rawId matches a product in products table
      const [pCheck] = await conn.query(
        "SELECT id FROM products WHERE user_id = ? AND id = ? LIMIT 1",
        [userId, rawId]
      );
      if (pCheck.length > 0) {
        targetProductId = pCheck[0].id;
      } else {
        // 2. Check if rawId matches a batch ID in product_batches table
        const [bCheck] = await conn.query(
          "SELECT b.product_id FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND b.id = ? LIMIT 1",
          [userId, rawId]
        );
        if (bCheck.length > 0) {
          targetProductId = bCheck[0].product_id;
        }
      }
    }

    // 3. Fallback: match by exact product name ONLY (Do NOT match by SKU/HSN code because HSN is shared across products)
    if (!targetProductId && item.name) {
      const [pMatch] = await conn.query(
        `SELECT id FROM products 
         WHERE user_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) 
         LIMIT 1`,
        [userId, String(item.name).trim()]
      );
      if (pMatch.length > 0) {
        targetProductId = pMatch[0].id;
      }
    }

    // 4. Fallback: match by batch_no
    if (!targetProductId && item.batch) {
      const [bMatch] = await conn.query(
        `SELECT b.product_id 
         FROM product_batches b 
         JOIN products p ON b.product_id = p.id 
         WHERE p.user_id = ? AND LOWER(TRIM(b.batch_no)) = LOWER(TRIM(?)) 
         LIMIT 1`,
        [userId, String(item.batch).trim()]
      );
      if (bMatch.length > 0) {
        targetProductId = bMatch[0].product_id;
      }
    }

    // 5. If targetProductId is valid in products table, deduct batch stock & log history
    if (targetProductId) {
      const totalItemQty = Math.abs(Number(item.qty || 0)) + Math.abs(Number(item.freeQty || item.free_qty || 0));
      if (totalItemQty > 0) {
        let batches = [];
        if (item.batch) {
          const [bMatch] = await conn.query(
            "SELECT id, batch_no, available_qty FROM product_batches WHERE product_id = ? AND LOWER(TRIM(batch_no)) = LOWER(TRIM(?)) LIMIT 1",
            [targetProductId, String(item.batch).trim()]
          );
          batches = bMatch;
        }

        if (batches.length === 0) {
          const [allBatches] = await conn.query(
            "SELECT id, batch_no, available_qty FROM product_batches WHERE product_id = ? ORDER BY (available_qty > 0) DESC, expiry_date ASC",
            [targetProductId]
          );
          batches = allBatches;
        }

        let remainingToDec = totalItemQty;
        for (let idx = 0; idx < batches.length; idx++) {
          const b = batches[idx];
          if (remainingToDec <= 0) break;

          if (idx === batches.length - 1 && remainingToDec > b.available_qty) {
            const nextQty = Math.max(0, b.available_qty - remainingToDec);
            await conn.query("UPDATE product_batches SET available_qty = ? WHERE id = ?", [nextQty, b.id]);
            remainingToDec = 0;
          } else {
            const toDec = Math.min(b.available_qty, remainingToDec);
            if (toDec > 0) {
              const nextQty = b.available_qty - toDec;
              // Never delete the batch entity from product_batches even if stock is 0,
              // so batch metadata (MRP, batch number, expiry date, purchase price) remains intact.
              await conn.query("UPDATE product_batches SET available_qty = ? WHERE id = ?", [Math.max(0, nextQty), b.id]);
              remainingToDec -= toDec;
            }
          }
        }

        const [sumRows] = await conn.query(
          "SELECT COALESCE(SUM(available_qty), 0) AS total FROM product_batches WHERE product_id = ?",
          [targetProductId]
        );
        const nextStock = Number(sumRows[0]?.total || 0);

        try {
          await conn.query(
            `INSERT INTO product_history (id, user_id, product_id, action, quantity, balance, notes, invoice_no)
             VALUES (?, ?, ?, 'sale', ?, ?, ?, ?)`,
            [
              generateId(),
              userId,
              targetProductId,
              totalItemQty,
              nextStock,
              `Sale to ${customerName || "Walk-in Customer"} (${invoiceNo})`,
              invoiceNo
            ]
          );
        } catch (histErr) {
          console.warn("Product history log skipped:", histErr.message);
        }
      }
    }
  }
}

async function applyReturnStock(conn, userId, items, invoiceNo) {
  if (!items || items.length === 0) return;

  // Idempotency check: prevent duplicate return stock restoration for the same return invoice
  if (invoiceNo) {
    const [existing] = await conn.query(
      `SELECT id FROM product_history WHERE user_id = ? AND invoice_no = ? AND action = 'return' LIMIT 1`,
      [userId, invoiceNo]
    );
    if (existing.length > 0) {
      console.warn(`[Stock] Return stock already applied for invoice ${invoiceNo}. Skipping duplicate return.`);
      return;
    }
  }

  for (const item of items) {
    let rawId = (item.productId && String(item.productId).trim()) || (item.product_id && String(item.product_id).trim()) || null;
    let targetProductId = null;

    if (rawId && rawId !== "") {
      // 1. Check if rawId matches a product in products table
      const [pCheck] = await conn.query(
        "SELECT id FROM products WHERE user_id = ? AND id = ? LIMIT 1",
        [userId, rawId]
      );
      if (pCheck.length > 0) {
        targetProductId = pCheck[0].id;
      } else {
        // 2. Check if rawId matches a batch ID in product_batches table
        const [bCheck] = await conn.query(
          "SELECT b.product_id FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND b.id = ? LIMIT 1",
          [userId, rawId]
        );
        if (bCheck.length > 0) {
          targetProductId = bCheck[0].product_id;
        }
      }
    }

    // 3. Fallback to exact product name match ONLY (Do NOT match by SKU/HSN code because HSN is shared across products)
    if (!targetProductId && item.name) {
      const [pMatch] = await conn.query(
        `SELECT id FROM products 
         WHERE user_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) 
         LIMIT 1`,
        [userId, String(item.name).trim()]
      );
      if (pMatch.length > 0) {
        targetProductId = pMatch[0].id;
      }
    }

    // 4. Fallback to matching product_batches by batch_no
    if (!targetProductId && item.batch) {
      const [bMatch] = await conn.query(
        `SELECT b.product_id 
         FROM product_batches b 
         JOIN products p ON b.product_id = p.id 
         WHERE p.user_id = ? AND LOWER(TRIM(b.batch_no)) = LOWER(TRIM(?)) 
         LIMIT 1`,
        [userId, String(item.batch).trim()]
      );
      if (bMatch.length > 0) {
        targetProductId = bMatch[0].product_id;
      }
    }

    if (targetProductId) {
      const returnQty = Math.abs(Number(item.qty || 0)) + Math.abs(Number(item.freeQty || item.free_qty || 0));
      if (returnQty > 0) {
        const itemBatchNo = item.batch ? String(item.batch).trim() : "DEFAULT";

        const [existingBatch] = await conn.query(
          `SELECT id FROM product_batches WHERE product_id = ? AND LOWER(TRIM(batch_no)) = LOWER(TRIM(?)) LIMIT 1`,
          [targetProductId, itemBatchNo]
        );

        if (existingBatch.length > 0) {
          await conn.query(
            `UPDATE product_batches SET available_qty = available_qty + ?, sku = COALESCE(sku, ?) WHERE id = ?`,
            [returnQty, item.sku || null, existingBatch[0].id]
          );
        } else {
          const newBatchId = generateId();
          await conn.query(
            `INSERT INTO product_batches (id, product_id, batch_no, expiry_date, purchase_price, mrp, selling_price, available_qty, sku)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newBatchId,
              targetProductId,
              itemBatchNo,
              item.expiry ? String(item.expiry).slice(0, 10) : "2030-12-31",
              Number(item.costPrice || item.cost_price || 0),
              Number(item.mrp || 0),
              Number(item.price || 0),
              returnQty,
              item.sku || null,
            ]
          );
        }

        const [sumRows] = await conn.query(
          "SELECT COALESCE(SUM(available_qty), 0) AS total FROM product_batches WHERE product_id = ?",
          [targetProductId]
        );
        const nextStock = Number(sumRows[0]?.total || 0);

        try {
          await conn.query(
            `INSERT INTO product_history (id, user_id, product_id, action, quantity, balance, notes, invoice_no)
             VALUES (?, ?, ?, 'return', ?, ?, ?, ?)`,
            [
              generateId(),
              userId,
              targetProductId,
              returnQty,
              nextStock,
              `Customer return via ${invoiceNo}`,
              invoiceNo
            ]
          );
        } catch (histErr) {
          console.warn("Product history return log skipped:", histErr.message);
        }
      }
    }
  }
}

router.post("/", async (req, res, next) => {
  try {
    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [];
    const isReturn = !!body.isReturn || (body.number && String(body.number).startsWith("SR-"));
    const isEmployee = Boolean(req.auth.isEmployee);
    const billStatus = isEmployee ? "pending" : "completed";
    const createdByRole = isEmployee ? "employee" : "admin";
    const createdByName = req.auth.employeeName || req.auth.name || (isEmployee ? "Staff" : "Admin");
    const employeeId = req.auth.employeeId || null;
    const defaultCashier = createdByName;

    let customerPhone = (body.customerPhone || "").trim();
    let s = customerPhone.replace(/^(\+91|\+ 91)\s*[-\s]?/, "");
    let phoneDigits = s.replace(/\D/g, "");
    if (phoneDigits.length === 12 && phoneDigits.startsWith("91")) {
      phoneDigits = phoneDigits.slice(2);
    } else if (phoneDigits.length === 11 && phoneDigits.startsWith("0")) {
      phoneDigits = phoneDigits.slice(1);
    }
    phoneDigits = phoneDigits.slice(0, 10);
    if (phoneDigits.length === 10) {
      customerPhone = `+91 ${phoneDigits}`;
    } else {
      customerPhone = null;
    }

    const cName = (body.customerName || "").trim();
    const isWalkIn = !cName || ["walk-in customer", "walk-in", "walkin"].includes(cName.toLowerCase());

    if (body.paymentMethod === "credit") {
      if (isWalkIn || !customerPhone) {
        throw buildApiError(400, "Credit sales require a registered customer with name and phone number. Walk-in customers can only pay with Cash or Online.");
      }
    }

    // Check if phone number already belongs to another customer
    if (phoneDigits.length === 10 && !isWalkIn) {
      const [conflictRows] = await pool.query(
        `SELECT customer_name 
         FROM bills 
         WHERE user_id = ? 
           AND customer_phone IS NOT NULL 
           AND RIGHT(REGEXP_REPLACE(customer_phone, '[^0-9]', ''), 10) = ?
           AND LOWER(TRIM(customer_name)) != LOWER(TRIM(?))
           AND customer_name NOT IN ('Walk-in Customer', 'walk-in', 'walkin')
         LIMIT 1`,
        [req.auth.userId, phoneDigits, cName],
      );
      if (conflictRows.length > 0) {
        throw buildApiError(
          400,
          `Phone number (+91 ${phoneDigits}) already exists for customer "${conflictRows[0].customer_name}". Please use a unique phone number.`
        );
      }
    }

    const created = await withTransaction(async (conn) => {
      // 1. If generated from a draft, atomically lock and remove the draft
      if (body.draftId) {
        const [draftRows] = await conn.query(
          "SELECT id FROM draft_bills WHERE id = ? AND user_id = ? FOR UPDATE",
          [body.draftId, req.auth.userId]
        );
        if (draftRows.length === 0) {
          throw buildApiError(409, "This draft bill has already been completed or deleted on another device.");
        }
        await conn.query("DELETE FROM draft_bill_items WHERE user_id = ? AND draft_id = ?", [req.auth.userId, body.draftId]);
        await conn.query("DELETE FROM draft_bills WHERE id = ? AND user_id = ?", [body.draftId, req.auth.userId]);
      }

      // 2. Validate available stock for non-return sales (protecting locked stock)
      if (!isReturn) {
        for (const item of items) {
          const rawId = (item.productId && String(item.productId).trim()) || (item.product_id && String(item.product_id).trim()) || null;
          const rawName = item.name ? String(item.name).trim() : null;
          const totalItemQty = Math.abs(Number(item.qty || 0)) + Math.abs(Number(item.freeQty || item.free_qty || 0));

          if (totalItemQty <= 0) continue;

          let targetProductId = null;
          if (rawId) {
            const [pCheck] = await conn.query("SELECT id FROM products WHERE user_id = ? AND id = ? LIMIT 1", [req.auth.userId, rawId]);
            if (pCheck.length > 0) {
              targetProductId = pCheck[0].id;
            } else {
              const [bCheck] = await conn.query(
                "SELECT b.product_id FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND b.id = ? LIMIT 1",
                [req.auth.userId, rawId]
              );
              if (bCheck.length > 0) targetProductId = bCheck[0].product_id;
            }
          }
          if (!targetProductId && rawName) {
            const [pMatch] = await conn.query(
              "SELECT id FROM products WHERE user_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
              [req.auth.userId, rawName]
            );
            if (pMatch.length > 0) targetProductId = pMatch[0].id;
          }

          if (targetProductId) {
            const [stockRows] = await conn.query(
              "SELECT COALESCE(SUM(available_qty), 0) AS total_physical FROM product_batches WHERE product_id = ?",
              [targetProductId]
            );
            const totalPhysical = Math.max(0, Number(stockRows[0]?.total_physical || 0));

            const [lockedRows] = await conn.query(
              "SELECT COALESCE(SUM(qty), 0) AS total_locked FROM draft_bill_items WHERE user_id = ? AND product_id = ?",
              [req.auth.userId, targetProductId]
            );
            const totalDraftLocked = Math.max(0, Number(lockedRows[0]?.total_locked || 0));

            const [reservedRows] = await conn.query(
              `SELECT COALESCE(SUM(remaining_qty), 0) AS total_reserved
               FROM stock_reservations
               WHERE user_id = ? AND product_id = ? AND status = 'active' AND remaining_qty > 0 ${body.challanId ? "AND challan_id != ?" : ""}`,
              body.challanId ? [req.auth.userId, targetProductId, body.challanId] : [req.auth.userId, targetProductId]
            );
            const totalReserved = Math.max(0, Number(reservedRows[0]?.total_reserved || 0));

            const totalLocked = totalDraftLocked + totalReserved;
            const availableForSale = Math.max(0, totalPhysical - totalLocked);

            if (totalItemQty > availableForSale) {
              if (totalLocked > 0) {
                const parts = [];
                if (totalReserved > 0) parts.push(`${totalReserved} units reserved in sale challans`);
                if (totalDraftLocked > 0) parts.push(`${totalDraftLocked} units reserved in draft bills`);
                throw buildApiError(
                  400,
                  `Cannot complete sale: Insufficient available stock for "${item.name}". Requested ${totalItemQty}, but only ${availableForSale} available (${parts.join(", ")}).`
                );
              } else {
                throw buildApiError(
                  400,
                  `Cannot complete sale: Insufficient stock for "${item.name}". Requested ${totalItemQty}, but only ${availableForSale} available in inventory.`
                );
              }
            }
          }
        }
      }

      const prefix = isReturn ? "SR" : "INV";
      const [maxRows] = await conn.query(
        `SELECT MAX(CAST(SUBSTRING_INDEX(number, '-', -1) AS UNSIGNED)) AS maxNo
         FROM bills
         WHERE user_id = ? AND number LIKE ?`,
         [req.auth.userId, `${prefix}-%`],
      );
      const nextNo = Number(maxRows[0]?.maxNo || 0) + 1;
      const invoiceNo = `${prefix}-${String(nextNo).padStart(4, "0")}`;

      const [userRows] = await conn.query("SELECT role FROM users WHERE id = ? LIMIT 1", [req.auth.userId]);
      const userRole = userRows[0]?.role || "retailer";
      const isRetailRole = userRole === "retailer";

      let calcSubtotal = 0;
      let calcTax = 0;
      let grossTotal = 0;
      let discountVal = Number(body.discount || 0);

      const preparedLines = items.map((item) => {
        const itemQty = Number(item.qty || 0);
        const itemPrice = Number(item.price || 0);
        const itemTaxPercent = Number(item.taxPercent || item.tax_percent || 0);
        const lineGross = Number((itemQty * itemPrice).toFixed(2));
        grossTotal += lineGross;
        return { lineGross, itemTaxPercent };
      });
      grossTotal = Number(grossTotal.toFixed(2));

      if (!isReturn) {
        discountVal = Number(Math.min(grossTotal, Math.max(0, discountVal)).toFixed(2));
        let allocatedDisc = 0;
        preparedLines.forEach((l, idx) => {
          let itemDisc = 0;
          if (discountVal > 0 && grossTotal > 0 && l.lineGross > 0) {
            if (idx === preparedLines.length - 1) {
              itemDisc = Number(Math.max(0, discountVal - allocatedDisc).toFixed(2));
            } else {
              itemDisc = Number(((discountVal * l.lineGross) / grossTotal).toFixed(2));
              allocatedDisc = Number((allocatedDisc + itemDisc).toFixed(2));
            }
          }
          const lineAfterDisc = Number(Math.max(0, l.lineGross - itemDisc).toFixed(2));
          if (isRetailRole) {
            const taxable = l.itemTaxPercent > 0 ? Number((lineAfterDisc / (1 + l.itemTaxPercent / 100)).toFixed(2)) : lineAfterDisc;
            const lineTax = Number((lineAfterDisc - taxable).toFixed(2));
            calcSubtotal += taxable;
            calcTax += lineTax;
          } else {
            const lineTax = Number(((lineAfterDisc * l.itemTaxPercent) / 100).toFixed(2));
            calcSubtotal += lineAfterDisc;
            calcTax += lineTax;
          }
        });
      } else {
        for (const l of preparedLines) {
          calcSubtotal += l.lineGross;
          calcTax += (l.lineGross * l.itemTaxPercent) / 100;
        }
      }

      calcSubtotal = Number(calcSubtotal.toFixed(2));
      calcTax = Number(calcTax.toFixed(2));
      const calcTotal = isReturn
        ? Number((calcSubtotal + calcTax - discountVal).toFixed(2))
        : isRetailRole
          ? Number(Math.max(0, grossTotal - discountVal).toFixed(2))
          : Number(Math.max(0, calcSubtotal + calcTax).toFixed(2));

      const billSubtotal = body.subtotal != null ? Number(Number(body.subtotal).toFixed(2)) : calcSubtotal;
      const billTax = body.tax != null ? Number(Number(body.tax).toFixed(2)) : calcTax;
      let billTotal = isReturn
        ? Number((billSubtotal + billTax - discountVal).toFixed(2))
        : (body.total != null ? Number(Number(body.total).toFixed(2)) : calcTotal);

      // For Sale Returns linked to an original invoice, reverse discount proportionally on partial
      // returns and settle exact remaining discount & total (including round-off / tax rounding)
      // to 0.00 when all quantities from the original invoice are returned.
      if (isReturn) {
        let origBill = null;
        if (body.originalBillId) {
          const [origRows] = await conn.query(
            `SELECT id, number, subtotal, tax, discount, total
             FROM bills
             WHERE user_id = ? AND id = ? AND number NOT LIKE 'SR-%' AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))
             LIMIT 1 FOR UPDATE`,
            [req.auth.userId, String(body.originalBillId).trim()]
          );
          origBill = origRows[0] || null;
        }
        if (!origBill && body.customerNotes) {
          const invMatch = String(body.customerNotes).match(/\b(INV-\d+)\b/i);
          if (invMatch) {
            const [origRows] = await conn.query(
              `SELECT id, number, subtotal, tax, discount, total
               FROM bills
               WHERE user_id = ? AND number = ? AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))
               LIMIT 1 FOR UPDATE`,
              [req.auth.userId, invMatch[1].toUpperCase()]
            );
            origBill = origRows[0] || null;
          }
        }

        if (origBill) {
          const [origItems] = await conn.query(
            `SELECT product_id, name, batch, qty FROM bill_items WHERE user_id = ? AND bill_id = ?`,
            [req.auth.userId, origBill.id]
          );

          const [prevReturnRows] = await conn.query(
            `SELECT id, number, customer_notes, subtotal, tax, discount, total
             FROM bills
             WHERE user_id = ? AND number LIKE 'SR-%' AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))`,
            [req.auth.userId]
          );
          const matchingPrevReturns = prevReturnRows.filter((rb) => {
            const notes = String(rb.customer_notes || "").trim();
            return notes.includes(String(origBill.number).trim()) || notes.includes(String(origBill.id).trim());
          });

          let alreadyReturnedDiscount = 0;
          let alreadyReturnedTotal = 0;
          const prevReturnQtyByKey = new Map();

          if (matchingPrevReturns.length > 0) {
            const prevIds = matchingPrevReturns.map((r) => r.id);
            const prevPh = prevIds.map(() => "?").join(",");
            const [prevItems] = await conn.query(
              `SELECT product_id, name, batch, qty FROM bill_items WHERE user_id = ? AND bill_id IN (${prevPh})`,
              [req.auth.userId, ...prevIds]
            );
            for (const rb of matchingPrevReturns) {
              alreadyReturnedDiscount += Number(rb.discount || 0);
              alreadyReturnedTotal += Number(rb.total || 0);
            }
            for (const pi of prevItems) {
              const idPart = (pi.product_id || "").trim() || String(pi.name || "").trim().toLowerCase();
              const batchPart = String(pi.batch || "").trim().toUpperCase();
              const key = `${idPart}::${batchPart}`;
              prevReturnQtyByKey.set(key, Number(((prevReturnQtyByKey.get(key) || 0) + Math.abs(Number(pi.qty || 0))).toFixed(4)));
            }
          }

          // Combine original sold qty and cumulative returned qty (previous + this return) per item/batch
          const soldQtyByKey = new Map();
          for (const oi of origItems) {
            const q = Number(oi.qty || 0);
            if (q <= 0) continue;
            const idPart = (oi.product_id || "").trim() || String(oi.name || "").trim().toLowerCase();
            const batchPart = String(oi.batch || "").trim().toUpperCase();
            const key = `${idPart}::${batchPart}`;
            soldQtyByKey.set(key, Number(((soldQtyByKey.get(key) || 0) + q).toFixed(4)));
          }

          const newReturnQtyByKey = new Map();
          for (const ni of items) {
            const idPart = (ni.productId || ni.product_id || "").trim() || String(ni.name || "").trim().toLowerCase();
            const batchPart = String(ni.batch || "").trim().toUpperCase();
            const key = `${idPart}::${batchPart}`;
            newReturnQtyByKey.set(key, Number(((newReturnQtyByKey.get(key) || 0) + Math.abs(Number(ni.qty || 0))).toFixed(4)));
          }

          let isFullReturn = soldQtyByKey.size > 0;
          for (const [key, soldQty] of soldQtyByKey.entries()) {
            const totalReturnedForKey = (prevReturnQtyByKey.get(key) || 0) + (newReturnQtyByKey.get(key) || 0);
            if (totalReturnedForKey + 0.0001 < soldQty) {
              isFullReturn = false;
              break;
            }
          }

          const origSubtotal = Number(origBill.subtotal || 0);
          const origTax = Number(origBill.tax || 0);
          const origDiscount = Number(origBill.discount || 0);
          const origTotal = Number(origBill.total || 0);
          const remainingDiscount = Math.max(0, Number((origDiscount + alreadyReturnedDiscount).toFixed(2)));
          const remainingTotal = Math.max(0, Number((origTotal + alreadyReturnedTotal).toFixed(2)));

          if (isFullReturn) {
            discountVal = remainingDiscount > 0 ? Number((-remainingDiscount).toFixed(2)) : 0;
            billTotal = remainingTotal > 0 ? Number((-remainingTotal).toFixed(2)) : 0;
          } else {
            const origGross = origSubtotal + origTax;
            const returnGrossAbs = Math.abs(billSubtotal + billTax);
            if (remainingDiscount > 0 && origGross > 0 && returnGrossAbs > 0) {
              const ratio = Math.min(1, returnGrossAbs / origGross);
              const discReversal = Math.min(remainingDiscount, Number((origDiscount * ratio).toFixed(2)));
              discountVal = discReversal > 0 ? Number((-discReversal).toFixed(2)) : 0;
            } else {
              discountVal = 0;
            }
            const computedReturnTotal = Number((billSubtotal + billTax - discountVal).toFixed(2));
            billTotal = Math.abs(computedReturnTotal) > remainingTotal
              ? (remainingTotal > 0 ? Number((-remainingTotal).toFixed(2)) : 0)
              : computedReturnTotal;
          }
        }
      }

      let customerDrugLicNo = body.customerDrugLicNo ? String(body.customerDrugLicNo).trim().toUpperCase() : null;
      if (!customerDrugLicNo && customerPhone) {
        const [prevDlRows] = await conn.query(
          `SELECT customer_drug_lic_no FROM bills 
           WHERE user_id = ? AND customer_phone = ? AND customer_drug_lic_no IS NOT NULL AND customer_drug_lic_no != '' 
           ORDER BY created_at DESC LIMIT 1`,
          [req.auth.userId, customerPhone]
        );
        if (prevDlRows.length > 0 && prevDlRows[0].customer_drug_lic_no) {
          customerDrugLicNo = prevDlRows[0].customer_drug_lic_no;
        }
      }

      const id = generateId();
      await conn.query(
        `INSERT INTO bills (id, user_id, number, customer_name, customer_phone, customer_address, customer_drug_lic_no, customer_gstin, customer_notes,
             cashier, payment_method, advance_amount, advance_payment_method, subtotal, tax, discount, total, status, created_by_role, created_by_name, employee_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.auth.userId,
          invoiceNo,
          body.customerName || null,
          customerPhone || null,
          body.customerAddress || null,
          customerDrugLicNo,
          body.customerGstin ? String(body.customerGstin).trim().toUpperCase() : null,
          body.customerNotes || null,
          body.cashier || defaultCashier,
          ["cash", "online", "credit"].includes(body.paymentMethod) ? body.paymentMethod : "cash",
          Number(body.advanceAmount || 0),
          ["cash", "online"].includes(body.advancePaymentMethod) ? body.advancePaymentMethod : "cash",
          billSubtotal,
          billTax,
          discountVal,
          billTotal,
          billStatus,
          createdByRole,
          createdByName,
          employeeId,
        ],
      );

      for (const item of items) {
        const itemConv = Number(item.conversionFactor || item.conversion_factor || 1) || 1;
        await conn.query(
          `INSERT INTO bill_items (id, bill_id, user_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            generateId(),
            id,
            req.auth.userId,
            item.productId || null,
            item.name,
            item.sku || null,
            Number(item.price || 0),
            item.costPrice == null ? null : Number(item.costPrice),
            Number(item.qty || 0),
            Number(item.taxPercent || 0),
            item.mrp == null || item.mrp === "" ? null : Number(item.mrp),
            item.batch ? String(item.batch).trim() : null,
            item.pack ? String(item.pack).trim() : null,
            item.expiry ? String(item.expiry).slice(0, 10) : null,
            Number(item.freeQty || 0),
            itemConv,
          ],
        );
      }

      // Save customer product prices for future bills
      const custName = (body.customerName || "").trim();
      const isWalkIn = !custName || custName.toLowerCase() === "walk-in" || custName.toLowerCase() === "walk-in customer";
      if ((custName && !isWalkIn) || customerPhone) {
        for (const item of items) {
          const itemPrice = Number(item.price || 0);
          const rawItemName = (item.name || "").trim();
          if (itemPrice > 0 && rawItemName) {
            try {
              let existing = [];
              if (custName && !isWalkIn) {
                [existing] = await conn.query(
                  `SELECT id FROM customer_product_prices 
                   WHERE user_id = ? AND LOWER(TRIM(customer_name)) = LOWER(TRIM(?)) AND LOWER(TRIM(product_name)) = LOWER(TRIM(?)) LIMIT 1`,
                  [req.auth.userId, custName, rawItemName]
                );
              }
              const cleanDigits = customerPhone ? customerPhone.replace(/\D/g, "").slice(-10) : "";
              if (existing.length === 0 && cleanDigits && cleanDigits.length === 10) {
                [existing] = await conn.query(
                  `SELECT id FROM customer_product_prices 
                   WHERE user_id = ? AND (customer_phone = ? OR RIGHT(REGEXP_REPLACE(customer_phone, '[^0-9]', ''), 10) = ?) AND LOWER(TRIM(product_name)) = LOWER(TRIM(?)) LIMIT 1`,
                  [req.auth.userId, customerPhone, cleanDigits, rawItemName]
                );
              }
              if (existing.length > 0) {
                await conn.query(
                  `UPDATE customer_product_prices 
                   SET last_price = ?, last_bill_number = ?, product_id = ?, customer_phone = COALESCE(?, customer_phone), customer_name = CASE WHEN ? != '' AND ? NOT IN ('walk-in', 'walk-in customer') THEN ? ELSE customer_name END, updated_at = NOW()
                   WHERE id = ?`,
                  [itemPrice, invoiceNo, item.productId || null, customerPhone || null, custName, custName.toLowerCase(), custName, existing[0].id]
                );
              } else {
                await conn.query(
                  `INSERT INTO customer_product_prices 
                   (id, user_id, customer_name, customer_phone, product_id, product_name, last_price, last_bill_number)
                   VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)`,
                  [req.auth.userId, custName || "Customer", customerPhone || null, item.productId || null, rawItemName, itemPrice, invoiceNo]
                );
              }
            } catch (priceErr) {
              console.warn("Failed to update customer product price:", priceErr.message);
            }
          }
        }
      }

      if (!isEmployee) {
        if (isReturn) {
          await applyReturnStock(conn, req.auth.userId, items, invoiceNo);
        } else {
          await applyStockDeduction(conn, req.auth.userId, items, invoiceNo, cName || "Walk-in Customer");
        }
      }

      return { id, number: invoiceNo, status: billStatus };
    });

    const [rows] = await pool.query(
      `SELECT b.id, b.number, b.customer_name, b.customer_phone, b.customer_address, b.customer_drug_lic_no, b.customer_gstin, b.customer_notes, b.cashier, b.payment_method,
              b.advance_amount, b.advance_payment_method, b.subtotal, b.tax, b.discount, b.total, b.status, b.created_by_role, b.created_by_name, b.employee_id, b.approved_at, b.approved_by, b.edit_count, b.is_edited, b.last_edited_at, b.last_edited_by, b.created_at,
              u.pharmacy_name, u.pharmacy_phone, u.pharmacy_address, u.gst_number AS pharmacy_gst_number, u.drug_lic_no AS pharmacy_drug_lic_no
       FROM bills b
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.user_id = ? AND b.id = ?
       LIMIT 1`,
      [req.auth.userId, created.id],
    );
    res.status(201).json({ ...rows[0], items: [] });
  } catch (error) {
    next(error);
  }
});

router.get("/:id/versions", async (req, res, next) => {
  try {
    const billId = req.params.id;
    let billQuery = `SELECT id, number, edit_count, is_edited FROM bills WHERE user_id = ? AND id = ?`;
    const billParams = [req.auth.userId, billId];

    if (req.auth.isEmployee) {
      const empName = req.auth.employeeName || req.auth.name;
      if (req.auth.employeeId) {
        billQuery += ` AND (employee_id = ? OR created_by_name = ? OR cashier = ?)`;
        billParams.push(req.auth.employeeId, empName, empName);
      } else {
        billQuery += ` AND (created_by_name = ? OR cashier = ?)`;
        billParams.push(empName, empName);
      }
    }

    const [billRows] = await pool.query(`${billQuery} LIMIT 1`, billParams);
    if (billRows.length === 0) {
      throw buildApiError(404, "Bill not found");
    }

    const [rows] = await pool.query(
      `SELECT id, version_number, snapshot, edit_reason, edited_by, created_at
       FROM bill_versions
       WHERE user_id = ? AND bill_id = ?
       ORDER BY version_number DESC`,
      [req.auth.userId, billId]
    );

    const versions = rows.map((r) => {
      let snapshot = null;
      try {
        snapshot = typeof r.snapshot === "string" ? JSON.parse(r.snapshot) : r.snapshot;
      } catch {
        snapshot = null;
      }
      return {
        id: r.id,
        versionNumber: Number(r.version_number || 1),
        editReason: r.edit_reason || null,
        editedBy: r.edited_by || null,
        createdAt: r.created_at,
        snapshot,
      };
    });

    res.json({
      billId: billRows[0].id,
      invoiceNo: billRows[0].number,
      editCount: Number(billRows[0].edit_count || 0),
      isEdited: Boolean(billRows[0].is_edited),
      versions,
    });
  } catch (error) {
    next(error);
  }
});

async function resolveBillItemProductId(conn, userId, item) {
  const rawId =
    (item.productId && String(item.productId).trim()) ||
    (item.product_id && String(item.product_id).trim()) ||
    null;

  if (rawId) {
    const [pCheck] = await conn.query(
      "SELECT id FROM products WHERE user_id = ? AND id = ? LIMIT 1",
      [userId, rawId]
    );
    if (pCheck.length > 0) return pCheck[0].id;

    const [bCheck] = await conn.query(
      "SELECT b.product_id FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND b.id = ? LIMIT 1",
      [userId, rawId]
    );
    if (bCheck.length > 0) return bCheck[0].product_id;
  }

  if (item.name) {
    const [pMatch] = await conn.query(
      "SELECT id FROM products WHERE user_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
      [userId, String(item.name).trim()]
    );
    if (pMatch.length > 0) return pMatch[0].id;
  }

  if (item.batch) {
    const [bMatch] = await conn.query(
      "SELECT b.product_id FROM product_batches b JOIN products p ON b.product_id = p.id WHERE p.user_id = ? AND LOWER(TRIM(b.batch_no)) = LOWER(TRIM(?)) LIMIT 1",
      [userId, String(item.batch).trim()]
    );
    if (bMatch.length > 0) return bMatch[0].product_id;
  }

  return null;
}

async function applyEditStockReturn(conn, userId, targetProductId, item, returnQty, invoiceNo, notes) {
  if (!targetProductId || returnQty <= 0) return;

  const itemBatchNo = item.batch ? String(item.batch).trim() : "DEFAULT";
  const [existingBatch] = await conn.query(
    `SELECT id FROM product_batches WHERE product_id = ? AND LOWER(TRIM(batch_no)) = LOWER(TRIM(?)) LIMIT 1`,
    [targetProductId, itemBatchNo]
  );

  if (existingBatch.length > 0) {
    await conn.query(
      `UPDATE product_batches SET available_qty = available_qty + ?, sku = COALESCE(sku, ?) WHERE id = ?`,
      [returnQty, item.sku || null, existingBatch[0].id]
    );
  } else {
    const newBatchId = generateId();
    await conn.query(
      `INSERT INTO product_batches (id, product_id, batch_no, expiry_date, purchase_price, mrp, selling_price, available_qty, sku)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newBatchId,
        targetProductId,
        itemBatchNo,
        item.expiry ? String(item.expiry).slice(0, 10) : "2030-12-31",
        Number(item.costPrice || item.cost_price || 0),
        Number(item.mrp || 0),
        Number(item.price || 0),
        returnQty,
        item.sku || null,
      ]
    );
  }

  const [sumRows] = await conn.query(
    "SELECT COALESCE(SUM(available_qty), 0) AS total FROM product_batches WHERE product_id = ?",
    [targetProductId]
  );
  const nextStock = Number(sumRows[0]?.total || 0);

  try {
    await conn.query(
      `INSERT INTO product_history (id, user_id, product_id, action, quantity, balance, notes, invoice_no)
       VALUES (?, ?, ?, 'return', ?, ?, ?, ?)`,
      [generateId(), userId, targetProductId, returnQty, nextStock, notes, invoiceNo]
    );
  } catch (histErr) {
    console.warn("Product history edit-return log skipped:", histErr.message);
  }
}

async function applyEditStockDeduction(conn, userId, targetProductId, item, deductQty, invoiceNo, notes) {
  if (!targetProductId || deductQty <= 0) return;

  let batches = [];
  if (item.batch) {
    const [bMatch] = await conn.query(
      "SELECT id, batch_no, available_qty FROM product_batches WHERE product_id = ? AND LOWER(TRIM(batch_no)) = LOWER(TRIM(?)) LIMIT 1",
      [targetProductId, String(item.batch).trim()]
    );
    batches = bMatch;
  }

  if (batches.length === 0) {
    const [allBatches] = await conn.query(
      "SELECT id, batch_no, available_qty FROM product_batches WHERE product_id = ? ORDER BY (available_qty > 0) DESC, expiry_date ASC",
      [targetProductId]
    );
    batches = allBatches;
  }

  let remainingToDec = deductQty;
  for (let idx = 0; idx < batches.length; idx++) {
    const b = batches[idx];
    if (remainingToDec <= 0) break;

    if (idx === batches.length - 1 && remainingToDec > Number(b.available_qty || 0)) {
      const nextQty = Math.max(0, Number(b.available_qty || 0) - remainingToDec);
      await conn.query("UPDATE product_batches SET available_qty = ? WHERE id = ?", [nextQty, b.id]);
      remainingToDec = 0;
    } else {
      const toDec = Math.min(Number(b.available_qty || 0), remainingToDec);
      if (toDec > 0) {
        const nextQty = Number(b.available_qty || 0) - toDec;
        await conn.query("UPDATE product_batches SET available_qty = ? WHERE id = ?", [Math.max(0, nextQty), b.id]);
        remainingToDec -= toDec;
      }
    }
  }

  const [sumRows] = await conn.query(
    "SELECT COALESCE(SUM(available_qty), 0) AS total FROM product_batches WHERE product_id = ?",
    [targetProductId]
  );
  const nextStock = Number(sumRows[0]?.total || 0);

  try {
    await conn.query(
      `INSERT INTO product_history (id, user_id, product_id, action, quantity, balance, notes, invoice_no)
       VALUES (?, ?, ?, 'sale', ?, ?, ?, ?)`,
      [generateId(), userId, targetProductId, deductQty, nextStock, notes, invoiceNo]
    );
  } catch (histErr) {
    console.warn("Product history edit-sale log skipped:", histErr.message);
  }
}

router.put("/:id", requireAdminOnly, async (req, res, next) => {
  try {
    const billId = req.params.id;
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = rawItems.filter((it) => it && !it.isReturnItem && !it.is_return_item && Number(it.qty || 0) >= 0);

    if (items.length === 0) {
      throw buildApiError(400, "Bill must contain at least one product item.");
    }

    let customerPhone = (body.customerPhone || "").trim();
    let s = customerPhone.replace(/^(\+91|\+ 91)\s*[-\s]?/, "");
    let phoneDigits = s.replace(/\D/g, "");
    if (phoneDigits.length === 12 && phoneDigits.startsWith("91")) {
      phoneDigits = phoneDigits.slice(2);
    } else if (phoneDigits.length === 11 && phoneDigits.startsWith("0")) {
      phoneDigits = phoneDigits.slice(1);
    }
    phoneDigits = phoneDigits.slice(0, 10);
    if (phoneDigits.length === 10) {
      customerPhone = `+91 ${phoneDigits}`;
    } else {
      customerPhone = null;
    }

    const cName = (body.customerName || "").trim();
    const isWalkIn = !cName || ["walk-in customer", "walk-in", "walkin"].includes(cName.toLowerCase());

    if (body.paymentMethod === "credit" && (isWalkIn || !customerPhone)) {
      throw buildApiError(400, "Credit sales require a registered customer with name and phone number. Walk-in customers can only pay with Cash or Online.");
    }

    const actorName = req.auth.employeeName || req.auth.name || "Admin";
    const editReason = body.editReason ? String(body.editReason).trim().slice(0, 255) : "Bill edited from Sale Entry";

    await withTransaction(async (conn) => {
      const [billRows] = await conn.query(
        `SELECT * FROM bills WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
        [billId, req.auth.userId]
      );
      const existingBill = billRows[0];
      if (!existingBill) {
        throw buildApiError(404, "Bill not found");
      }
      if (String(existingBill.number || "").startsWith("SR-")) {
        throw buildApiError(400, "Sale Return vouchers cannot be edited.");
      }
      if (existingBill.status === "deleted") {
        throw buildApiError(400, "Deleted bills cannot be edited.");
      }
      if (existingBill.status === "rejected") {
        throw buildApiError(400, "Rejected bills cannot be edited.");
      }

      const [oldItems] = await conn.query(
        `SELECT product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor
         FROM bill_items
         WHERE user_id = ? AND bill_id = ?`,
        [req.auth.userId, billId]
      );

      // Protect against reducing items below already-returned quantities via separate SR- bills
      const [linkedReturns] = await conn.query(
        `SELECT id, number, customer_notes
         FROM bills
         WHERE user_id = ? AND number LIKE 'SR-%' AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))`,
        [req.auth.userId]
      );
      const matchingReturns = linkedReturns.filter((rb) => {
        const notes = String(rb.customer_notes || "").trim();
        return notes.includes(String(existingBill.number).trim()) || notes.includes(String(existingBill.id).trim());
      });
      if (matchingReturns.length > 0) {
        const rIds = matchingReturns.map((r) => r.id);
        const rPh = rIds.map(() => "?").join(",");
        const [retItems] = await conn.query(
          `SELECT product_id, name, batch, qty, free_qty FROM bill_items WHERE user_id = ? AND bill_id IN (${rPh})`,
          [req.auth.userId, ...rIds]
        );

        const returnedFloorMap = new Map();
        for (const ri of retItems) {
          const pid = await resolveBillItemProductId(conn, req.auth.userId, ri);
          const batchKey = String(ri.batch || "").trim().toUpperCase();
          const key = `${pid || String(ri.name || "").trim().toLowerCase()}::${batchKey}`;
          returnedFloorMap.set(key, Number(((returnedFloorMap.get(key) || 0) + Math.abs(Number(ri.qty || 0))).toFixed(4)));
        }

        const newQtyMap = new Map();
        for (const ni of items) {
          const pid = await resolveBillItemProductId(conn, req.auth.userId, ni);
          const batchKey = String(ni.batch || "").trim().toUpperCase();
          const key = `${pid || String(ni.name || "").trim().toLowerCase()}::${batchKey}`;
          newQtyMap.set(key, Number(((newQtyMap.get(key) || 0) + Math.abs(Number(ni.qty || 0))).toFixed(4)));
        }

        for (const [key, minQty] of returnedFloorMap.entries()) {
          const nextQty = newQtyMap.get(key) || 0;
          if (nextQty + 0.0001 < minQty) {
            throw buildApiError(
              400,
              `Cannot reduce or remove an item below its already-returned quantity (${minQty}) linked to Sale Return voucher(s).`
            );
          }
        }
      }

      const prevVersionNumber = Number(existingBill.edit_count || 0) + 1;
      const snapshotObj = {
        id: existingBill.id,
        number: existingBill.number,
        customerName: existingBill.customer_name,
        customerPhone: existingBill.customer_phone,
        customerAddress: existingBill.customer_address,
        customerDrugLicNo: existingBill.customer_drug_lic_no,
        customerGstin: existingBill.customer_gstin,
        customerNotes: existingBill.customer_notes,
        cashier: existingBill.cashier,
        paymentMethod: existingBill.payment_method,
        advanceAmount: Number(existingBill.advance_amount || 0),
        advancePaymentMethod: existingBill.advance_payment_method || "cash",
        subtotal: Number(existingBill.subtotal || 0),
        tax: Number(existingBill.tax || 0),
        discount: Number(existingBill.discount || 0),
        total: Number(existingBill.total || 0),
        status: existingBill.status,
        createdAt: existingBill.created_at,
        items: oldItems.map((it) => ({
          productId: it.product_id,
          name: it.name,
          sku: it.sku,
          price: Number(it.price || 0),
          costPrice: it.cost_price != null ? Number(it.cost_price) : null,
          qty: Number(it.qty || 0),
          freeQty: Number(it.free_qty || 0),
          taxPercent: Number(it.tax_percent || 0),
          mrp: it.mrp != null ? Number(it.mrp) : null,
          batch: it.batch,
          pack: it.pack,
          expiry: it.expiry ? String(it.expiry).slice(0, 10) : null,
          conversionFactor: Number(it.conversion_factor || 1),
        })),
      };

      await conn.query(
        `INSERT INTO bill_versions (id, bill_id, user_id, version_number, snapshot, edit_reason, edited_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          generateId(),
          billId,
          req.auth.userId,
          prevVersionNumber,
          JSON.stringify(snapshotObj),
          editReason,
          actorName,
        ]
      );

      // Apply stock deltas ONLY for non-pending bills (pending bills deduct stock on admin approval)
      const shouldAdjustStock = existingBill.status !== "pending";
      const nextDisplayVersion = prevVersionNumber + 1;

      if (shouldAdjustStock) {
        const oldMap = new Map();
        for (const it of oldItems) {
          const targetProductId = await resolveBillItemProductId(conn, req.auth.userId, it);
          if (!targetProductId) continue;
          const batchKey = String(it.batch || "DEFAULT").trim().toUpperCase();
          const key = `${targetProductId}::${batchKey}`;
          const totalQty = Math.abs(Number(it.qty || 0)) + Math.abs(Number(it.free_qty || 0));
          const prev = oldMap.get(key);
          if (prev) {
            prev.totalQty = Number((prev.totalQty + totalQty).toFixed(4));
          } else {
            oldMap.set(key, { targetProductId, batchKey, totalQty: Number(totalQty.toFixed(4)), item: it });
          }
        }

        const newMap = new Map();
        for (const it of items) {
          const targetProductId = await resolveBillItemProductId(conn, req.auth.userId, it);
          if (!targetProductId) continue;
          const batchKey = String(it.batch || "DEFAULT").trim().toUpperCase();
          const key = `${targetProductId}::${batchKey}`;
          const totalQty = Math.abs(Number(it.qty || 0)) + Math.abs(Number(it.freeQty || it.free_qty || 0));
          const prev = newMap.get(key);
          if (prev) {
            prev.totalQty = Number((prev.totalQty + totalQty).toFixed(4));
          } else {
            newMap.set(key, { targetProductId, batchKey, totalQty: Number(totalQty.toFixed(4)), item: it });
          }
        }

        const returnDeltas = [];
        const deductDeltas = [];
        const restoredByProduct = new Map();
        const deductByProduct = new Map();

        const allKeys = new Set([...oldMap.keys(), ...newMap.keys()]);
        for (const key of allKeys) {
          const oldEntry = oldMap.get(key);
          const newEntry = newMap.get(key);
          const oldQty = oldEntry ? oldEntry.totalQty : 0;
          const newQty = newEntry ? newEntry.totalQty : 0;
          const diff = Number((newQty - oldQty).toFixed(4));

          if (diff < -0.0001) {
            const returnQty = Number(Math.abs(diff).toFixed(4));
            const targetProductId = oldEntry.targetProductId;
            const isFullRemove = !newEntry || newQty <= 0;
            returnDeltas.push({
              targetProductId,
              item: oldEntry.item,
              returnQty,
              isFullRemove,
            });
            restoredByProduct.set(
              targetProductId,
              Number(((restoredByProduct.get(targetProductId) || 0) + returnQty).toFixed(4))
            );
          } else if (diff > 0.0001) {
            const deductQty = Number(diff.toFixed(4));
            const targetProductId = newEntry.targetProductId;
            const isNewAdd = !oldEntry || oldQty <= 0;
            deductDeltas.push({
              targetProductId,
              item: newEntry.item,
              deductQty,
              isNewAdd,
            });
            const prevReq = deductByProduct.get(targetProductId) || { qty: 0, name: newEntry.item.name };
            deductByProduct.set(targetProductId, {
              qty: Number((prevReq.qty + deductQty).toFixed(4)),
              name: newEntry.item.name || prevReq.name,
            });
          }
        }

        // Validate available stock for net additions BEFORE mutating any batch
        for (const [targetProductId, reqInfo] of deductByProduct.entries()) {
          const [stockRows] = await conn.query(
            "SELECT COALESCE(SUM(available_qty), 0) AS total_physical FROM product_batches WHERE product_id = ?",
            [targetProductId]
          );
          const totalPhysical = Math.max(0, Number(stockRows[0]?.total_physical || 0));

          const [lockedRows] = await conn.query(
            "SELECT COALESCE(SUM(qty), 0) AS total_locked FROM draft_bill_items WHERE user_id = ? AND product_id = ?",
            [req.auth.userId, targetProductId]
          );
          const totalDraftLocked = Math.max(0, Number(lockedRows[0]?.total_locked || 0));

          const [reservedRows] = await conn.query(
            `SELECT COALESCE(SUM(remaining_qty), 0) AS total_reserved
             FROM stock_reservations
             WHERE user_id = ? AND product_id = ? AND status = 'active' AND remaining_qty > 0`,
            [req.auth.userId, targetProductId]
          );
          const totalReserved = Math.max(0, Number(reservedRows[0]?.total_reserved || 0));

          const restoredNow = restoredByProduct.get(targetProductId) || 0;
          const availableForEdit = Math.max(0, totalPhysical + restoredNow - totalDraftLocked - totalReserved);

          if (reqInfo.qty > availableForEdit + 0.0001) {
            throw buildApiError(
              400,
              `Cannot update bill: Insufficient stock for "${reqInfo.name}". Need ${reqInfo.qty} more unit(s), but only ${availableForEdit} available.`
            );
          }
        }

        // 1. Restore removed / reduced products using Sale Return logic (action = 'return')
        for (const rd of returnDeltas) {
          const note = rd.isFullRemove
            ? `Sale return (removed via Edit Bill #${existingBill.number} v${nextDisplayVersion})`
            : `Sale return (qty reduced via Edit Bill #${existingBill.number} v${nextDisplayVersion})`;
          await applyEditStockReturn(
            conn,
            req.auth.userId,
            rd.targetProductId,
            rd.item,
            rd.returnQty,
            existingBill.number,
            note
          );
        }

        // 2. Deduct added / increased products using Sale logic (action = 'sale')
        for (const dd of deductDeltas) {
          const note = dd.isNewAdd
            ? `Sale (added via Edit Bill #${existingBill.number} v${nextDisplayVersion})`
            : `Sale (qty increased via Edit Bill #${existingBill.number} v${nextDisplayVersion})`;
          await applyEditStockDeduction(
            conn,
            req.auth.userId,
            dd.targetProductId,
            dd.item,
            dd.deductQty,
            existingBill.number,
            note
          );
        }
      }

      // Compute totals identically to POST /
      const [userRows] = await conn.query("SELECT role FROM users WHERE id = ? LIMIT 1", [req.auth.userId]);
      const isRetailRole = (userRows[0]?.role || "retailer") === "retailer";

      let calcSubtotal = 0;
      let calcTax = 0;
      let grossTotal = 0;

      const preparedEditLines = items.map((item) => {
        const itemQty = Number(item.qty || 0);
        const itemPrice = Number(item.price || 0);
        const itemTaxPercent = Number(item.taxPercent || item.tax_percent || 0);
        const lineGross = Number((itemQty * itemPrice).toFixed(2));
        grossTotal += lineGross;
        return { lineGross, itemTaxPercent };
      });
      grossTotal = Number(grossTotal.toFixed(2));
      const discountVal = Number(Math.min(grossTotal, Math.max(0, Number(body.discount || 0))).toFixed(2));

      let allocatedEditDisc = 0;
      preparedEditLines.forEach((l, idx) => {
        let itemDisc = 0;
        if (discountVal > 0 && grossTotal > 0 && l.lineGross > 0) {
          if (idx === preparedEditLines.length - 1) {
            itemDisc = Number(Math.max(0, discountVal - allocatedEditDisc).toFixed(2));
          } else {
            itemDisc = Number(((discountVal * l.lineGross) / grossTotal).toFixed(2));
            allocatedEditDisc = Number((allocatedEditDisc + itemDisc).toFixed(2));
          }
        }
        const lineAfterDisc = Number(Math.max(0, l.lineGross - itemDisc).toFixed(2));
        if (isRetailRole) {
          const taxable = l.itemTaxPercent > 0 ? Number((lineAfterDisc / (1 + l.itemTaxPercent / 100)).toFixed(2)) : lineAfterDisc;
          calcSubtotal += taxable;
          calcTax += Number((lineAfterDisc - taxable).toFixed(2));
        } else {
          calcSubtotal += lineAfterDisc;
          calcTax += Number(((lineAfterDisc * l.itemTaxPercent) / 100).toFixed(2));
        }
      });

      calcSubtotal = Number(calcSubtotal.toFixed(2));
      calcTax = Number(calcTax.toFixed(2));
      const calcTotal = isRetailRole
        ? Number(Math.max(0, grossTotal - discountVal).toFixed(2))
        : Number(Math.max(0, calcSubtotal + calcTax).toFixed(2));

      const billSubtotal = body.subtotal != null ? Number(Number(body.subtotal).toFixed(2)) : calcSubtotal;
      const billTax = body.tax != null ? Number(Number(body.tax).toFixed(2)) : calcTax;
      const billTotal = body.total != null ? Number(Number(body.total).toFixed(2)) : calcTotal;

      // Replace bill_items
      await conn.query(`DELETE FROM bill_items WHERE user_id = ? AND bill_id = ?`, [req.auth.userId, billId]);

      for (const item of items) {
        const itemConv = Number(item.conversionFactor || item.conversion_factor || 1) || 1;
        await conn.query(
          `INSERT INTO bill_items (id, bill_id, user_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            generateId(),
            billId,
            req.auth.userId,
            item.productId || item.product_id || null,
            item.name,
            item.sku || null,
            Number(item.price || 0),
            item.costPrice == null ? null : Number(item.costPrice),
            Number(item.qty || 0),
            Number(item.taxPercent || item.tax_percent || 0),
            item.mrp == null || item.mrp === "" ? null : Number(item.mrp),
            item.batch ? String(item.batch).trim() : null,
            item.pack ? String(item.pack).trim() : null,
            item.expiry ? String(item.expiry).slice(0, 10) : null,
            Number(item.freeQty || item.free_qty || 0),
            itemConv,
          ]
        );
      }

      // Update bill header & edit audit fields
      await conn.query(
        `UPDATE bills
         SET customer_name = ?,
             customer_phone = ?,
             customer_address = ?,
             customer_drug_lic_no = ?,
             customer_gstin = ?,
             customer_notes = ?,
             payment_method = ?,
             advance_amount = ?,
             advance_payment_method = ?,
             subtotal = ?,
             tax = ?,
             discount = ?,
             total = ?,
             edit_count = edit_count + 1,
             is_edited = 1,
             last_edited_at = NOW(),
             last_edited_by = ?
         WHERE user_id = ? AND id = ?`,
        [
          body.customerName || null,
          customerPhone || null,
          body.customerAddress || null,
          body.customerDrugLicNo ? String(body.customerDrugLicNo).trim().toUpperCase() : null,
          body.customerGstin ? String(body.customerGstin).trim().toUpperCase() : null,
          body.customerNotes || null,
          ["cash", "online", "credit"].includes(body.paymentMethod) ? body.paymentMethod : existingBill.payment_method,
          Number(body.advanceAmount || 0),
          ["cash", "online"].includes(body.advancePaymentMethod) ? body.advancePaymentMethod : (existingBill.advance_payment_method || "cash"),
          billSubtotal,
          billTax,
          discountVal,
          billTotal,
          actorName,
          req.auth.userId,
          billId,
        ]
      );

      // Update customer product prices (same convention as POST /)
      if ((cName && !isWalkIn) || customerPhone) {
        for (const item of items) {
          const itemPrice = Number(item.price || 0);
          const rawItemName = (item.name || "").trim();
          if (itemPrice > 0 && rawItemName) {
            try {
              let existing = [];
              if (cName && !isWalkIn) {
                [existing] = await conn.query(
                  `SELECT id FROM customer_product_prices 
                   WHERE user_id = ? AND LOWER(TRIM(customer_name)) = LOWER(TRIM(?)) AND LOWER(TRIM(product_name)) = LOWER(TRIM(?)) LIMIT 1`,
                  [req.auth.userId, cName, rawItemName]
                );
              }
              const cleanDigits = customerPhone ? customerPhone.replace(/\D/g, "").slice(-10) : "";
              if (existing.length === 0 && cleanDigits.length === 10) {
                [existing] = await conn.query(
                  `SELECT id FROM customer_product_prices 
                   WHERE user_id = ? AND (customer_phone = ? OR RIGHT(REGEXP_REPLACE(customer_phone, '[^0-9]', ''), 10) = ?) AND LOWER(TRIM(product_name)) = LOWER(TRIM(?)) LIMIT 1`,
                  [req.auth.userId, customerPhone, cleanDigits, rawItemName]
                );
              }
              if (existing.length > 0) {
                await conn.query(
                  `UPDATE customer_product_prices 
                   SET last_price = ?, last_bill_number = ?, product_id = ?, customer_phone = COALESCE(?, customer_phone), updated_at = NOW()
                   WHERE id = ?`,
                  [itemPrice, existingBill.number, item.productId || null, customerPhone || null, existing[0].id]
                );
              } else {
                await conn.query(
                  `INSERT INTO customer_product_prices 
                   (id, user_id, customer_name, customer_phone, product_id, product_name, last_price, last_bill_number)
                   VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)`,
                  [req.auth.userId, cName || "Customer", customerPhone || null, item.productId || null, rawItemName, itemPrice, existingBill.number]
                );
              }
            } catch (priceErr) {
              console.warn("Failed to update customer product price on edit:", priceErr.message);
            }
          }
        }
      }
    });

    const [updatedRows] = await pool.query(
      `SELECT b.id, b.number, b.customer_name, b.customer_phone, b.customer_address, b.customer_drug_lic_no, b.customer_gstin, b.customer_notes, b.cashier, b.payment_method,
              b.advance_amount, b.advance_payment_method, b.subtotal, b.tax, b.discount, b.total, b.status, b.created_by_role, b.created_by_name, b.employee_id, b.challan_id, b.challan_number, b.approved_at, b.approved_by, b.edit_count, b.is_edited, b.last_edited_at, b.last_edited_by, b.created_at,
              u.pharmacy_name, u.pharmacy_phone, u.pharmacy_address, u.gst_number AS pharmacy_gst_number, u.drug_lic_no AS pharmacy_drug_lic_no
       FROM bills b
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.user_id = ? AND b.id = ?
       LIMIT 1`,
      [req.auth.userId, billId]
    );
    const [updatedItems] = await pool.query(
      `SELECT bill_id, product_id, name, sku, price, cost_price, qty, tax_percent, mrp, batch, pack, expiry, free_qty, conversion_factor
       FROM bill_items
       WHERE user_id = ? AND bill_id = ?`,
      [req.auth.userId, billId]
    );
    for (const item of updatedItems) {
      item.qty = Number(item.qty || 0);
      item.price = Number(item.price || 0);
      item.free_qty = Number(item.free_qty || 0);
      item.tax_percent = Number(item.tax_percent || 0);
    }

    const billData = { ...updatedRows[0], items: updatedItems };
    await attachReturnsToBills(pool, req.auth.userId, [billData]);
    res.json(billData);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/customer", async (req, res, next) => {
  try {
    const [existingRows] = await pool.query(
      `SELECT id, status FROM bills WHERE user_id = ? AND id = ? LIMIT 1`,
      [req.auth.userId, req.params.id]
    );
    if (!existingRows[0]) {
      throw buildApiError(404, "Bill not found");
    }
    if (existingRows[0].status === "deleted") {
      throw buildApiError(400, "Deleted bills cannot be modified.");
    }

    const { customerName, customerPhone, customerAddress, customerDrugLicNo, customerGstin, customerNotes } = req.body || {};
    await pool.query(
      `UPDATE bills 
       SET customer_name = ?, customer_phone = ?, customer_address = ?, customer_drug_lic_no = ?, customer_gstin = ?, customer_notes = ?
       WHERE user_id = ? AND id = ?`,
      [
        customerName || null,
        customerPhone || null,
        customerAddress || null,
        customerDrugLicNo ? String(customerDrugLicNo).trim().toUpperCase() : null,
        customerGstin ? String(customerGstin).trim().toUpperCase() : null,
        customerNotes || null,
        req.auth.userId,
        req.params.id,
      ]
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const billId = req.params.id;
    const actorName = req.auth.employeeName || req.auth.name || (req.auth.isEmployee ? "Staff" : "Admin");

    await withTransaction(async (conn) => {
      let query = `SELECT id, number, status, employee_id, created_by_name, cashier FROM bills WHERE id = ? AND user_id = ?`;
      const params = [billId, req.auth.userId];
      if (req.auth.isEmployee) {
        const empName = req.auth.employeeName || req.auth.name;
        if (req.auth.employeeId) {
          query += ` AND (employee_id = ? OR created_by_name = ? OR cashier = ?)`;
          params.push(req.auth.employeeId, empName, empName);
        } else {
          query += ` AND (created_by_name = ? OR cashier = ?)`;
          params.push(empName, empName);
        }
      }
      query += ` LIMIT 1 FOR UPDATE`;

      const [rows] = await conn.query(query, params);
      const bill = rows[0];
      if (!bill) {
        throw buildApiError(404, "Bill not found");
      }
      if (bill.status === "deleted") {
        throw buildApiError(400, "Bill is already deleted.");
      }
      if (String(bill.number || "").startsWith("SR-")) {
        throw buildApiError(400, "Sale Return vouchers cannot be deleted.");
      }

      // Block deleting an invoice that already has active linked Sale Return voucher(s)
      const [returnRows] = await conn.query(
        `SELECT number, customer_notes
         FROM bills
         WHERE user_id = ? AND number LIKE 'SR-%' AND (status IS NULL OR status NOT IN ('rejected', 'deleted'))`,
        [req.auth.userId]
      );
      const linkedReturns = returnRows.filter((rb) => {
        const notes = String(rb.customer_notes || "").trim();
        return notes.includes(String(bill.number).trim()) || notes.includes(String(bill.id).trim());
      });
      if (linkedReturns.length > 0) {
        const nums = linkedReturns.map((r) => r.number).join(", ");
        throw buildApiError(
          400,
          `Cannot delete bill ${bill.number}: linked Sale Return voucher(s) (${nums}) exist.`
        );
      }

      // Restore deducted stock back to exact batches (ONLY for completed bills where stock was deducted)
      const shouldRestoreStock = bill.status === "completed" || bill.status == null;
      if (shouldRestoreStock) {
        const [items] = await conn.query(
          `SELECT product_id, name, sku, batch, qty, free_qty, price, cost_price, expiry, mrp
           FROM bill_items
           WHERE user_id = ? AND bill_id = ?`,
          [req.auth.userId, billId]
        );

        for (const item of items) {
          const restoreQty = Math.abs(Number(item.qty || 0)) + Math.abs(Number(item.free_qty || 0));
          if (restoreQty <= 0) continue;

          const targetProductId = await resolveBillItemProductId(conn, req.auth.userId, item);
          if (!targetProductId) continue;

          await applyEditStockReturn(
            conn,
            req.auth.userId,
            targetProductId,
            item,
            restoreQty,
            bill.number,
            `Stock restored (bill ${bill.number} deleted by ${actorName})`
          );
        }
      }

      // Soft-delete: keep bill & bill_items rows intact so the Bill Book displays the deleted invoice
      // as a locked audit record, while all tax/profit/revenue/customer calculations exclude it.
      await conn.query(
        `UPDATE bills
         SET status = 'deleted', last_edited_at = NOW(), last_edited_by = ?
         WHERE user_id = ? AND id = ?`,
        [actorName, req.auth.userId, billId]
      );
    });

    const [updated] = await pool.query(
      `SELECT id, number, status, last_edited_at, last_edited_by FROM bills WHERE user_id = ? AND id = ? LIMIT 1`,
      [req.auth.userId, billId]
    );
    res.json({ message: "Bill deleted and inventory restored", bill: updated[0] });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/approve", requireAdminOnly, async (req, res, next) => {
  try {
    const billId = req.params.id;

    await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        `SELECT id, number, status, customer_name FROM bills WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
        [billId, req.auth.userId]
      );
      const bill = rows[0];
      if (!bill) {
        throw buildApiError(404, "Bill not found");
      }
      if (bill.status !== "pending") {
        throw buildApiError(400, `Bill is already ${bill.status}`);
      }

      const [items] = await conn.query(
        `SELECT id, product_id, name, sku, batch, qty, free_qty, price, cost_price, expiry, mrp FROM bill_items WHERE bill_id = ? AND user_id = ?`,
        [billId, req.auth.userId]
      );

      const isReturn = bill.number.startsWith("SR-");
      if (isReturn) {
        await applyReturnStock(conn, req.auth.userId, items, bill.number);
      } else {
        await applyStockDeduction(conn, req.auth.userId, items, bill.number, bill.customer_name || "Walk-in Customer");
      }

      await conn.query(
        `UPDATE bills SET status = 'completed', approved_at = NOW(), approved_by = ? WHERE id = ? AND user_id = ?`,
        [req.auth.name || "Admin", billId, req.auth.userId]
      );
    });

    const [updated] = await pool.query(
      `SELECT id, number, status, approved_at, approved_by FROM bills WHERE id = ? AND user_id = ? LIMIT 1`,
      [billId, req.auth.userId]
    );

    res.json({ message: "Bill approved and confirmed successfully", bill: updated[0] });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/reject", requireAdminOnly, async (req, res, next) => {
  try {
    const billId = req.params.id;
    const [rows] = await pool.query(
      `SELECT id, number, status FROM bills WHERE id = ? AND user_id = ? LIMIT 1`,
      [billId, req.auth.userId]
    );
    const bill = rows[0];
    if (!bill) {
      throw buildApiError(404, "Bill not found");
    }
    if (bill.status !== "pending") {
      throw buildApiError(400, `Bill is already ${bill.status}`);
    }

    await pool.query(
      `UPDATE bills SET status = 'rejected', approved_at = NOW(), approved_by = ? WHERE id = ? AND user_id = ?`,
      [req.auth.name || "Admin", billId, req.auth.userId]
    );

    res.json({ message: "Bill rejected", status: "rejected" });
  } catch (error) {
    next(error);
  }
});

export { router as billsRouter };

