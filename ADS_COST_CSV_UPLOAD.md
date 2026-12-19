# Daily CSV ads cost archive

Admin UI: /dashboard/ads-cost/upload

- Multi-file CSV import, using the Reporting starts/ends or Date column (fallback date only for legacy files). Distinct files for the same date and account coverage are additive. Exact date/account/content duplicates are skipped. Overlapping CSV reports may double-count spend if the operator imports different files containing the same underlying costs; the export contains no universally reliable ad-account/campaign ID, so use non-overlapping files.
- The full USD amount and date are preserved before mapping. Select a Product Parent, multiple Sources and optionally a partial merchant with a per-row USD amount. Main merchant is the Product Parent owner.
- Connect a CSV row to a mapped CSV or USD Meta campaign. Unmapped rows inherit the mapping. Existing mapped rows must match Product Parent, owner and source set. A group shares one report order pool; each spend row remains independent. Changing the mapping detaches it from the group; disconnect does not delete mappings or costs.
- CSV Ads Cost Report rolls up connected CSV rows by group and counts their matching orders once. The Meta report remains a separate source view, and Profit Margin combines applicable CSV and Meta spend with source/merchant attribution. Shared group membership appears in both mapping screens.
- Profit Margin includes all distinct scoped CSV files; CSV coverage supersedes Meta on the same day/account (all-account coverage supersedes all Meta for that day). Legacy unscoped CSV is fallback-only on days without Meta or new scoped CSV. Do not combine an all-account report and an overlapping account-specific report.
- Campaign/table headers and the campaign name column are sticky while scrolling. Source, parent and existing-campaign lists scroll.
