# Restaurant stock links

A menu item needs a stock link before it can be sold. In Inventory > Recipes,
choose **Link Stock Product** for a packaged product; choose its menu item,
stock item, and quantity in the stock item's base unit per menu item sold.
For a bottle tracked as `pcs`, one bottle per sale means quantity 1. The link
is stored using the existing one-portion recipe model; it does not introduce a
new table or match products by name. Prepared meals continue to use recipes.

Pay-now and charge-to-room deduct stock and record movements within the sale
transaction. Missing, inactive, invalid, or insufficient stock fails closed.
Retries with the same successful idempotency key must not deduct twice.
Deleting a stock link makes that item unavailable for new sales; it does not
change past sales. A link applies only to future sales: investigate historical
stock discrepancies separately; do not automatically rewrite history.

## Before updating an existing installation

This change deliberately prevents new sales of **all** unlinked menu items,
including existing items. Plan a maintenance window, inventory menu items and
stock units, prepare the correct mappings, back up the database and communicate
the interruption. After updating, create the links or ingredient recipes and
verify availability with fictional or otherwise approved tests. Do not infer
mappings from matching names. If restoring the previous application version,
keep the links and stock history; rollback does not reconstruct missed stock.
No database migration is required by this change. Direct or older database
writers are not made safe by these application checks.
