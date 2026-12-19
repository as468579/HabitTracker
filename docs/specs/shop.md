# Shop and redemptions

The shop starts empty. The owner can create, edit, archive and reactivate products. A product needs a name and a price of 1 through 1,000,000 whole Coins. Notes are optional. Archived items cannot be redeemed.

Before confirmation show the charge and resulting balance. Only an active product with sufficient [available Coins](coins.md) can be redeemed. Store the receipt ID, item ID, title, price and time with the task document. The receipt preserves the agreed price and title after edits or archival.

## Acceptance examples

- With 10 Coins, redeem a 7-Coin item. The balance becomes 3. Replaying the same receipt for that item leaves one charge. Reusing its ID for another item fails.
- Two devices attempt to spend the same balance. A stale save returns the latest revision, so the user can check the actual balance before another attempt.
- Undo a task after spending its reward. Keep the redemption even if the balance turns negative. Require sufficient Coins before the next purchase.
- A confirmed task reset clears tasks, completion history, rewards and redemption history. Preserve the product catalog and the separate expense document.

See [shop logic](../../src/shop.ts), [shop tests](../../tests/shop.test.mjs) and [concurrency tests](../../tests/cloud.test.mjs).
