/** Compare a PostgreSQL catalog snapshot against selected migration 34 effects.
 * Strict string comparison deliberately refuses formatting/version drift.
 * A match is NOT schema certification, authorization, or execution evidence. */
const timestamp = "timestamp(3) without time zone";
const enumType = '"SubscriptionInvoiceStatus"';
const billingType = '"BillingInterval"';
const C = (name, type, notNull = true, defaultValue = null) => ({ name, type, notNull, default: defaultValue, generated: "", identity: "" });
const columns = [
  C("id","text"), C("hotelId","text"), C("subscriptionId","text"), C("invoiceNumber","text"),
  C("status",enumType,true, "'ISSUED'::\"SubscriptionInvoiceStatus\""), C("planId","text"), C("planName","text"),
  C("billingInterval",billingType,true, "'MONTHLY'::\"BillingInterval\""), C("currency","text",true,"'KES'::text"),
  ...["subtotal","taxAmount","amount","amountPaid"].map(name => C(name,"numeric(10,2)",true,"0.00")),
  C("periodStartsAt",timestamp), C("periodEndsAt",timestamp), C("issuedAt",timestamp,true,"CURRENT_TIMESTAMP"),
  C("dueAt",timestamp,false), C("paidAt",timestamp,false), C("paymentMethod","text",false),
  C("paymentReference","text",false), C("recordedByUserId","text",false), C("notes","text",false),
  C("metadata","jsonb",false), C("createdAt",timestamp,true,"CURRENT_TIMESTAMP"), C("updatedAt",timestamp),
];
const constraints = {
  SubscriptionInvoice_pkey: ["p", "PRIMARY KEY (id)"],
  SubscriptionInvoice_hotelId_fkey: ["f", 'FOREIGN KEY ("hotelId") REFERENCES "Hotel"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
  SubscriptionInvoice_subscriptionId_fkey: ["f", 'FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
  SubscriptionInvoice_recordedByUserId_fkey: ["f", 'FOREIGN KEY ("recordedByUserId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL'],
  SubscriptionInvoice_amounts_nonnegative: ["c", 'CHECK (subtotal >= 0::numeric AND "taxAmount" >= 0::numeric AND amount >= 0::numeric AND "amountPaid" >= 0::numeric)'],
};
const indexes = {
  SubscriptionInvoice_pkey: [true, true, 'id'],
  SubscriptionInvoice_invoiceNumber_key: [true, false, '"invoiceNumber"'],
  SubscriptionInvoice_paymentReference_key: [true, false, '"paymentReference"'],
  SubscriptionInvoice_hotelId_issuedAt_idx: [false, false, '"hotelId", "issuedAt"'],
  SubscriptionInvoice_subscriptionId_issuedAt_idx: [false, false, '"subscriptionId", "issuedAt"'],
  SubscriptionInvoice_status_idx: [false, false, 'status'],
};

export function compareMigration34Catalog(snapshot) {
  const problems = [];
  if (!snapshot || snapshot.schema !== "public" || snapshot.table?.name !== "SubscriptionInvoice" || snapshot.table?.kind !== "r") problems.push("table missing or wrong schema/kind");
  const enums = new Map((snapshot?.enums ?? []).map(item => [item.name, item.labels]));
  for (const [name, labels] of [
    ["SubscriptionStatus",["TRIALING","ACTIVE","PAST_DUE","RESTRICTED","READ_ONLY","SUSPENDED","CANCELLED"]],
    ["SubscriptionInvoiceStatus",["ISSUED","PAID","PAST_DUE","VOID"]],
  ]) if (JSON.stringify(enums.get(name)) !== JSON.stringify(labels)) problems.push(`enum ${name} differs`);
  const actualColumns = snapshot?.columns;
  if (!Array.isArray(actualColumns) || actualColumns.length !== columns.length) problems.push("column count differs");
  for (let i = 0; i < columns.length; i++) {
    const expected = columns[i]; const actual = actualColumns?.[i];
    if (!actual || Object.entries(expected).some(([key, value]) => actual[key] !== value)) problems.push(`column ${expected.name} differs`);
  }
  const referencedTables = { SubscriptionInvoice_hotelId_fkey: "Hotel", SubscriptionInvoice_subscriptionId_fkey: "Subscription", SubscriptionInvoice_recordedByUserId_fkey: "User" };
  const actualConstraints = snapshot?.constraints ?? [];
  for (const [name, [type, definition]] of Object.entries(constraints)) {
    const matches = actualConstraints.filter(c => c.name === name);
    const c = matches[0];
    if (matches.length !== 1 || c.type !== type || c.definition !== definition || c.validated !== true || c.deferrable !== false || c.initiallyDeferred !== false || (type === "f" && (c.referencedSchema !== "public" || c.referencedTable !== referencedTables[name]))) problems.push(`constraint ${name} differs`);
  }
  const actualIndexes = snapshot?.indexes ?? [];
  for (const [name, [unique, primary, keys]] of Object.entries(indexes)) {
    const matches = actualIndexes.filter(i => i.name === name); const index = matches[0];
    const definition = `CREATE ${unique ? "UNIQUE " : ""}INDEX "${name}" ON public."SubscriptionInvoice" USING btree (${keys})`;
    if (matches.length !== 1 || index.unique !== unique || index.primary !== primary || index.valid !== true || index.ready !== true || index.definition !== definition) problems.push(`index ${name} differs`);
  }
  return { selectedEffectsMatch: problems.length === 0, problems,
    limitations: "Selected catalog properties only; not a complete schema audit, historical execution proof, data check or release approval." };
}
