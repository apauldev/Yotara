# Import and export

> Export your tasks as CSV, and bring tasks in from Yotara, Todoist, TickTick, or your own file.

Category: Data & account
Canonical URL: https://yotara.website/help/import-and-export

Move your data in and out of Yotara from **Settings → Data**.

## Export

Choose **Export data** on **Settings → Data** to download your projects, sections, labels, and up to 10,000 tasks as a single CSV file named `yotara-export.csv`.

- The export includes tasks, projects, sections, and labels in one file, so it can be imported back into Yotara later.
- Cells are protected against spreadsheet formula injection: values that could be interpreted as formulas are escaped so opening the file in a spreadsheet does not run them.
- For larger datasets than 10,000 tasks, use a database-level backup instead — see [Self-hosting, backups, and upgrades](/help/self-hosting).

## Import

Choose **Import** on **Settings → Data** to open the import wizard:

1. **Select CSV** — drop a CSV file or browse for one. Accepted types are `.csv`, `text/csv`, and `text/plain`.
2. **Map columns and values** — Yotara CSV exports skip straight ahead. CSVs from other apps (Todoist, TickTick, or any custom file) show a mapping step to match columns and translate values. Mapping for other apps is experimental.
3. **Preview and warnings** — review counts and warnings, and check sample rows before committing.
4. **Import** — normalized data is imported; the wizard reports what was created and merged.

Files are parsed locally in your browser first. Only the normalized tasks, projects, sections, and labels are sent to your Yotara server.

### Limits

- File size: up to 10 MB
- Up to 10,000 tasks, 20,000 rows, and 100 columns per file
- Cell values up to 100,000 characters
- Up to 1,000 new projects, sections, and labels each

If a file exceeds a limit, split it into smaller batches.

### What import does with your existing data

Existing projects, sections, and labels are matched and merged by name, so importing does not duplicate them. Imported tasks are added; nothing is replaced or deleted. Preview warnings list anything skipped or approximated before you commit.

## Related guides

- [Troubleshooting](/help/troubleshooting)
- [Self-hosting, backups, and upgrades](/help/self-hosting)
- [Projects and sections](/help/projects-and-sections)
