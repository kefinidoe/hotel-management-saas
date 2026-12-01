-- Observation only, NOT a migration or a verdict. Run in a server-enforced
-- read-only transaction after verifying the intended target and schema. This
-- snapshot cannot establish historical execution, data integrity, privileges,
-- trigger behavior or all-writer protection. It deliberately assumes public;
-- the source migration itself uses unqualified names, so verify search_path.
SELECT json_build_object(
  'schema', 'public',
  'enums', COALESCE((
    SELECT json_agg(json_build_object('name', t.typname, 'labels', (
      SELECT json_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid
    )) ORDER BY t.typname)
    FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typname IN ('SubscriptionStatus','SubscriptionInvoiceStatus') AND t.typtype='e'
  ), '[]'::json),
  'table', (
    SELECT json_build_object('name',c.relname, 'kind',c.relkind, 'rowSecurity',c.relrowsecurity, 'forceRowSecurity',c.relforcerowsecurity)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='SubscriptionInvoice' AND c.relkind IN ('r','p')
  ),
  'columns', COALESCE((
    SELECT json_agg(json_build_object('name',a.attname, 'type',format_type(a.atttypid,a.atttypmod),
      'notNull',a.attnotnull, 'default',pg_get_expr(d.adbin,d.adrelid), 'generated',a.attgenerated,
      'identity',a.attidentity) ORDER BY a.attnum)
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid=to_regclass('public."SubscriptionInvoice"') AND a.attnum>0 AND NOT a.attisdropped
  ), '[]'::json),
  'constraints', COALESCE((
    SELECT json_agg(json_build_object('name',co.conname, 'type',co.contype, 'validated',co.convalidated,
      'deferrable',co.condeferrable, 'initiallyDeferred',co.condeferred,
      'referencedSchema',(SELECT n.nspname FROM pg_class r JOIN pg_namespace n ON n.oid=r.relnamespace WHERE r.oid=co.confrelid),
      'referencedTable',(SELECT r.relname FROM pg_class r WHERE r.oid=co.confrelid),
      'definition',pg_get_constraintdef(co.oid,true)) ORDER BY co.conname)
    FROM pg_constraint co WHERE co.conrelid=to_regclass('public."SubscriptionInvoice"')
  ), '[]'::json),
  'indexes', COALESCE((
    SELECT json_agg(json_build_object('name',idx.relname, 'unique',i.indisunique,
      'primary',i.indisprimary, 'valid',i.indisvalid, 'ready',i.indisready,
      'definition',pg_get_indexdef(i.indexrelid)) ORDER BY idx.relname)
    FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
    WHERE i.indrelid=to_regclass('public."SubscriptionInvoice"')
  ), '[]'::json)
) AS migration_34_catalog;
