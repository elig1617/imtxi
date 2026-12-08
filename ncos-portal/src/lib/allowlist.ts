/**
 * THE FIELD ALLOW-LIST.
 *
 * This file is the only place that decides which SmartSuite fields may enter
 * the portal's database. The sync projects every SmartSuite record through
 * these lists before anything else touches it, and the schema has a column
 * only for what is listed here. A field that is not listed has no path into
 * Postgres, and so no path into a browser.
 *
 * Rules:
 *  - Add a field only after checking what it can contain on live records.
 *  - Lookups, rollups and formulas can pull data from other tables. Before
 *    adding one, check what it points at (`find-tables` shows `lookup.targetFieldId`).
 *  - Never add anything in FORBIDDEN. The module refuses to load if you do.
 *
 * Field ids were checked against the live SmartSuite schema on 8 Dec 2026.
 */

export type ColumnType =
  | "text" // plain string
  | "texts" // string array (lookups, multi-value)
  | "link" // first linked record id
  | "links" // linked record ids
  | "number"
  | "date"
  | "status" // status / single-select value code
  | "statuses" // status lookup: array of value codes
  | "bool"
  | "email";

export interface Column {
  /** SmartSuite field slug. */
  slug: string;
  /** Postgres column name. Constant, never derived from input. */
  column: string;
  type: ColumnType;
}

export interface TableSpec {
  /** Postgres table name. */
  name: "accounts" | "contacts" | "products" | "orders" | "line_items" | "shipments";
  /** SmartSuite table (application) id. */
  tableId: string;
  columns: readonly Column[];
}

/**
 * Fields that must never be synced, in any table, under any circumstances.
 * Every entry says why. Entries cover fields seen on the live schema that
 * hold card data, veteran-identifying data, or raw documents.
 */
export const FORBIDDEN: ReadonlyMap<string, string> = new Map([
  // Card data
  ["s64fce1a82", "Customer Orders › CC Info: card number, expiry, CVV"],
  ["sb3b739f73", "Contacts › 'Lookup': pulls CC Info through Link to Customer Orders"],
  ["s79cdced90", "Customer Orders › Payment method: not needed, adjacent to card handling"],
  // Raw documents: fax and GSA PDFs contain full purchase card numbers
  ["s65b776d6a", "Customer Orders › Attachments: fax/GSA PDFs with card numbers"],
  ["sfaxtext", "Customer Orders › Fax Text: OCR of the fax, may contain card and patient data"],
  ["sdd3eb70a4", "Customer Orders › Order Notes: free text, may name the veteran"],
  ["description", "Rich-text description on any table: free text, unreviewed"],
  // Veteran-identifying: ship-to can be a veteran's home (Ship To Type = Veteran)
  ["s2a8cc793d", "Customer Orders › Shipping To: can be a veteran's name"],
  ["sd5de4ba24", "Customer Orders › Shipping Address: can be a veteran's home address"],
  ["s111afe6ff", "Customer Orders › Attention To: can be a veteran's name"],
  ["s495e423b2", "Customer Orders › Email lookup: contact email, may be a veteran"],
  ["sshipto", "Shipments › Ship To: recipient, may be a veteran"],
  ["srcvattn", "Shipments › Ship To Attention: recipient name"],
  ["srcvaddr", "Shipments › Receiver Address"],
  ["srcvaddr2", "Shipments › Receiver Address 2"],
  ["srcvcity", "Shipments › Receiver City"],
  ["srcvzip", "Shipments › Receiver ZIP"],
  ["srcvemail", "Shipments › Ship To Email"],
  ["srcvphone", "Shipments › Ship To Phone"],
  ["ssig", "Shipments › Signature: name of whoever signed"],
  ["sdelphoto", "Shipments › Delivery Photo: photo of a home doorstep"],
  ["supsact", "Shipments › UPS Activity: free text with locations"],
  ["sactloc", "Shipments › Activity Location"],
  // Contacts: a Contact can itself be a veteran; keep only email + account link
  ["s985318ed0", "Contacts › Phone"],
  ["s3857de6ab", "Contacts › Email 1 (secondary)"],
  ["snz9kl0k", "Contacts › Link to Customer Orders (route to CC Info lookup)"],
]);

/** Account. */
const accounts: TableSpec = {
  name: "accounts",
  tableId: "6a6aacd9f20790d5b6a4c190",
  columns: [
    { slug: "title", column: "name", type: "text" },
    { slug: "sdbef43ac9", column: "company", type: "text" },
    { slug: "sb2853a17d", column: "account_type", type: "status" },
    { slug: "sbc1d90c88", column: "account_number", type: "text" },
    { slug: "s6e9de8992", column: "station_id", type: "text" },
  ],
};

/**
 * Contacts: login anchor. Deliberately only the email and the account links.
 * No name and no phone: some Contacts are veterans, not purchasing staff.
 */
const contacts: TableSpec = {
  name: "contacts",
  tableId: "6a6ab38af97f7e740f90f73e",
  columns: [
    { slug: "s8f35d7ab7", column: "email", type: "email" },
    { slug: "s7b2a28d80", column: "account_ids", type: "links" },
  ],
};

/** Products: the record title only (item number), for line-item display. */
const products: TableSpec = {
  name: "products",
  tableId: "6a6aa74ff65061511eea7412",
  columns: [{ slug: "title", column: "name", type: "text" }],
};

/** Customer Orders. */
const orders: TableSpec = {
  name: "orders",
  tableId: "6a6aa953982b063f4e655c51",
  columns: [
    { slug: "title", column: "po_number", type: "text" },
    { slug: "s785686927", column: "account_id", type: "link" },
    { slug: "s68ccf6b73", column: "order_date", type: "date" },
    { slug: "status", column: "order_status", type: "status" },
    { slug: "sstage", column: "stage", type: "status" },
    { slug: "sccdef79e3", column: "delivery_status", type: "status" },
    { slug: "sb7fdb312c", column: "subtotal", type: "number" },
    { slug: "sd0626d6d7", column: "shipping_charge", type: "number" },
    { slug: "s3b505899b", column: "small_order_fee", type: "number" },
    { slug: "sdaee4b6d7", column: "total", type: "number" },
    { slug: "sddf0d4fbd", column: "invoiced", type: "bool" },
    { slug: "s6fd91992e", column: "invoice_numbers", type: "texts" },
    { slug: "seb6502a07", column: "payment_statuses", type: "statuses" },
    { slug: "spaiddate", column: "paid_date", type: "date" },
    { slug: "s767ac5acf", column: "delivered_on", type: "date" },
    { slug: "strknums", column: "tracking_numbers", type: "texts" },
    { slug: "sgsaord", column: "gsa_order_number", type: "text" },
    // NOT sf413e9d56 ("Tracking Numbers"): returns the literal string "null".
  ],
};

/** Order Line Items. */
const lineItems: TableSpec = {
  name: "line_items",
  tableId: "6a6b63d114be47cdceb6ff84",
  columns: [
    { slug: "sqlrcc4d", column: "order_id", type: "link" },
    { slug: "s1b0921be6", column: "product_id", type: "link" },
    { slug: "s91ac38c6d", column: "product_description", type: "texts" },
    { slug: "sd25ee72b5", column: "quantity", type: "number" },
    { slug: "sdceea8739", column: "unit_price", type: "number" },
    { slug: "s84eabcd72", column: "line_status", type: "status" },
  ],
};

/** Shipments & Tracking. */
const shipments: TableSpec = {
  name: "shipments",
  tableId: "6a9b363419f6928817be3299",
  columns: [
    { slug: "title", column: "tracking_number", type: "text" },
    { slug: "scorder", column: "order_id", type: "link" },
    { slug: "scarrier", column: "carrier", type: "status" },
    { slug: "sshipdate", column: "ship_date", type: "date" },
    { slug: "supsstat", column: "carrier_status", type: "status" },
    { slug: "sdelivdt", column: "delivery_date", type: "date" },
  ],
};

/** In sync order: parents first. */
export const TABLES: readonly TableSpec[] = [accounts, contacts, products, orders, lineItems, shipments];

/** Fields every table gets in addition to its columns (system fields). */
export const SYSTEM_SLUGS = ["id", "last_updated"] as const;

/** Throws if any allow-list names a forbidden field or a column twice. */
export function assertAllowlistSafe(tables: readonly TableSpec[] = TABLES): void {
  for (const t of tables) {
    const seenSlugs = new Set<string>();
    const seenCols = new Set<string>();
    for (const c of t.columns) {
      const reason = FORBIDDEN.get(c.slug);
      if (reason) {
        throw new Error(`Allow-list for ${t.name} contains forbidden field ${c.slug} (${reason})`);
      }
      if (seenSlugs.has(c.slug) || seenCols.has(c.column)) {
        throw new Error(`Allow-list for ${t.name} repeats ${c.slug}/${c.column}`);
      }
      if (!/^[a-z_][a-z0-9_]*$/.test(c.column)) {
        throw new Error(`Bad column name ${c.column}`);
      }
      seenSlugs.add(c.slug);
      seenCols.add(c.column);
    }
  }
}

// Refuse to load at all if the list is unsafe.
assertAllowlistSafe();

export function tableSpec(name: TableSpec["name"]): TableSpec {
  const t = TABLES.find((x) => x.name === name);
  if (!t) throw new Error(`Unknown table ${name}`);
  return t;
}
