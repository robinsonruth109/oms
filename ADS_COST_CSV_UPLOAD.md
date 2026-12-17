# Daily CSV ads cost archive

Admin UI: /dashboard/ads-cost/upload

- Multi-file CSV upload; use Reporting starts/ends or a Date column. An explicit fallback date is used only for legacy two-column files without dates. Multi-day aggregate rows are rejected; export daily breakdown in USD.
- All campaign rows are persisted date-wise, including zero-spend and repeated campaign names. Mapping is optional and editable here; a complete mapping is one product parent and one source.
- Select a complete-day report scope: all ad accounts or a specific saved Meta ad account. An identical daily snapshot for the same scope is skipped using a row multiset hash. Different or overlapping snapshots are rejected until the existing snapshot is reviewed/deleted. No historical rows are removed during import.
- Profit Margin uses explicit CSV snapshots in preference to overlapping Meta account/day spend. All-account CSV covers the entire day; account-specific CSV covers only that account. Other Meta rows remain included. Legacy unscoped CSV is a fallback only on days without Meta spend or new CSV snapshots; exact legacy duplicate rows are deduplicated per daily upload. Existing records/mappings are preserved.
- For unfiltered P&L, unmapped CSV costs still count as operating expenses. Product/source attribution starts when mappings are saved. The same daily dollar rate (and configured fallback) is used for Meta and CSV. CSV Ads Cost Report shows uploaded costs, including unmapped rows; source filters exclude unmapped rows. The raw upload list includes legacy files for review.
- Review the account coverage of exported files before import. A partial report must not be represented as a complete-day snapshot; remove and reimport only if a correction is necessary.
