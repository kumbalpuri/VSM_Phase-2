# VSM Studio — Local Standalone PC Setup (Constant Excel Database)

VSM Studio runs **100% locally on your PC** with **no cloud hosting** and **no separate database server**.
All data is stored automatically inside one constant Excel workbook:

```text
Excel/VSM_Database.xlsx
```

---

## How to Run Locally on Your PC

1. Make sure [Node.js](https://nodejs.org/) (v20+) is installed on your PC.
2. Open the project folder on your PC:
   - **Windows:** Double-click `start-local.bat`
   - **Mac / Linux:** Run `chmod +x start-local.sh && ./start-local.sh`
   - **Or via terminal:** `npm install && npm run dev`
3. Your browser opens automatically at `http://localhost:3000`.

### Automatic Zero-Setup Persistence
- On first launch, `Excel/VSM_Database.xlsx` is created automatically inside the `Excel/` folder.
- Every edit, new map, wizard change, WIP update, or Kaizen event saves **automatically** into `Excel/VSM_Database.xlsx` — no manual "Connect Excel" step is needed.
- On every next run, VSM Studio loads directly from `Excel/VSM_Database.xlsx`, so your data is never lost.
- You can open `Excel/VSM_Database.xlsx` in Microsoft Excel anytime to inspect or edit rows directly. When done editing in Excel, save & close Excel and click **Excel DB → Reload from Excel** inside VSM Studio.

---

## Excel Workbook Schema (`Excel/VSM_Database.xlsx`)

| Worksheet | Purpose |
| :--- | :--- |
| `Dashboard_Summary` | Auto-calculated KPI report (Takt Time, Lead Time, PCE %, Bottleneck) |
| `VSM_Maps` | Master Value Stream table (`map_id`, demand, shifts, shipping, production control) |
| `Process_Steps` | Production stations (`cycle_time_sec`, `changeover_sec`, `uptime_pct`, `quality_pct`, `operators`) |
| `Inventory_Buffers` | Inter-process WIP buffers (`wip_quantity`, `flow_type`, Kanban cards) |
| `Suppliers_Vendors` | Multi-vendor lead times & transport modes |
| `Raw_Materials` | Raw material inventory items & stock units |
| `Kaizen_Bursts` | Improvement events, owners, priorities & status |
| `Custom_Nodes` | Lean floor symbols & annotations |
| `README_Schema` | Quick reference built right into the workbook |
