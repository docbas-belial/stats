export const css = `*{box-sizing:border-box}.x-toolbar{display:flex;justify-content:flex-end;gap:8px;margin:0 0 10px}.x-toolbar button{display:inline-flex;align-items:center;gap:8px;padding:9px 13px;color:#f8fafc;background:#0b1120;border:1px solid #334155;border-radius:10px;font:600 12px Inter,Arial,sans-serif;cursor:pointer}.x-toolbar button[data-export="png"]{background:#2563eb;border-color:#2563eb}.x-mode{display:flex;gap:3px;margin-right:auto;padding:3px;background:#0b1120;border:1px solid #334155;border-radius:10px}.x-mode button{padding:6px 9px;font-size:11px}.x-mode button.selected{background:#334155}.x-toolbar svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.x-host{position:fixed;left:-12000px;top:0;z-index:-1}.x-report{width:920px;padding:28px;color:#f8fafc;background:radial-gradient(circle at 90% 6%,rgba(59,130,246,.16),transparent 40%),linear-gradient(165deg,#0b1120,#0e1629 60%,#090e1c);border:1px solid #1e293b;border-radius:18px;box-shadow:0 24px 50px -12px #000b;font:13px Inter,Arial,sans-serif}.x-report.x-pdf{width:794px;background:#fff;color:#0f172a;border:1px solid #94a3b8;border-radius:4px;box-shadow:none;padding:0}.x-banner{padding:14px 22px;background:#0b1120;border-bottom:1px solid #cbd5e1;display:flex;align-items:center;justify-content:space-between}.x-brand{background:#1e293b;border:1px solid #475569;border-radius:999px;padding:6px 11px;color:#f8fafc;font-size:10px;font-weight:800;letter-spacing:.12em}.x-section{color:#cbd5e1;text-transform:uppercase;font-size:12px;font-weight:800;letter-spacing:.1em}.x-meta{padding:18px 28px 10px}.x-meta h1{font-size:24px;margin:0 0 5px;font-weight:800}.x-meta p{margin:0;color:#94a3b8;font-size:11px}.x-pdf .x-meta p{color:#475569}.x-report main{padding:8px 28px 24px}.x-report h2{font-size:13px;margin:18px 0 9px;text-transform:uppercase;letter-spacing:.08em}.x-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}.x-card,.x-panel,.x-game,.x-index{border:1px solid #334155;border-radius:10px;background:#131c31;padding:12px}.x-card{min-height:88px;display:flex;flex-direction:column;gap:4px}.x-card small{color:#94a3b8;font-size:9px;text-transform:uppercase;font-weight:700}.x-card strong{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}.x-card span{font-size:9px;color:#94a3b8}.x-progress{height:5px;background:#1e293b;border-radius:5px;margin-top:5px}.x-progress b{height:100%;display:block;background:#3b82f6;border-radius:5px}.x-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}.x-game{display:grid;grid-template-columns:24px 1fr;gap:4px;font-size:9px}.x-game strong{grid-column:2}.win{color:#34d399}.loss{color:#fb7185}.x-table-wrap{overflow:hidden;border:1px solid #64748b;border-radius:7px}.x-table{width:100%;border-collapse:collapse;font-size:9px}.x-table th,.x-table td{padding:7px 5px;border-right:1px solid #64748b;border-bottom:1px solid #cbd5e1;text-align:left}.x-table th{background:#e2e8f0;color:#0f172a;font-weight:800}.x-table td{background:#fff;color:#0f172a}.x-table.centered th,.x-table.centered td{text-align:center}.x-panel{margin-top:10px;background:#131c31}.x-panel h3{margin:0 0 8px;font-size:11px}.x-panel svg{width:100%;height:auto;display:block}.x-legend{font-size:9px;color:#cbd5e1;display:flex;gap:15px;margin-bottom:5px}.x-legend i{width:12px;height:3px;background:#3b82f6;margin:auto 0 auto -12px}.x-legend b{width:12px;border-top:2px dashed #fb7185;margin:auto 0 auto -12px}.x-index{display:flex;flex-direction:column;gap:3px;text-align:center;font-size:9px}.x-index span{color:#94a3b8}.x-report footer{display:flex;align-items:center;justify-content:center;gap:8px;padding:12px;border-top:1px solid #334155;color:#94a3b8;font-size:9px}.x-report footer svg{width:30px;height:21px}.x-report footer b{font-size:9px;color:#cbd5e1}.x-empty{color:#94a3b8}.x-pdf .x-card,.x-pdf .x-panel,.x-pdf .x-game,.x-pdf .x-index{background:#f8fafc;border-color:#94a3b8;color:#0f172a}.x-pdf .x-card small,.x-pdf .x-card span,.x-pdf .x-index span,.x-pdf .x-legend{color:#475569}.x-pdf .x-panel{border-color:#94a3b8}.x-court{padding:10px}.x-court svg{max-height:400px;object-fit:contain}.x-pdf .x-banner{background:#0b1120}@page{size:A4 portrait;margin:8mm} @media print{body{margin:0;background:#fff}.x-report{width:100%;border:1px solid #94a3b8;border-radius:0;box-shadow:none}.x-host{position:static}.x-toolbar{display:none}}`;

/**
 * Complete self-contained styling for Visual Report Cards (#export workspace + PNG dark card + PDF A4 sheet).
 * Uses String.raw so escaped CSS utility selectors (\:, \., \[, \], \/, \#) are preserved verbatim in the DOM.
 */
export const reportCss = String.raw`
/* Workspace & Toolbar Controls */
.ys-vrc-workspace {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
}
.ys-vrc-subtabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1px solid #1e293b;
}
.ys-vrc-filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (min-width: 768px) {
  .ys-vrc-filters {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
.ys-vrc-filter-label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  color: #94a3b8;
}
.ys-vrc-toolbar {
  background: #0b1120;
  border: 1px solid #1e293b;
  border-radius: 16px;
  padding: 14px;
  margin-bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
@media (min-width: 1120px) {
  .ys-vrc-toolbar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
.ys-vrc-pill-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  background: rgba(15, 23, 42, 0.92);
  padding: 4px;
  border-radius: 12px;
  border: 1px solid #1e293b;
}
.ys-vrc-format-group {
  gap: 4px;
}
.ys-vrc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.ys-vrc-pill {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 6px 14px;
  border-radius: 8px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ys-vrc-pill:hover {
  color: #ffffff;
}
.ys-vrc-pill.is-active {
  background: #2563eb;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
}
.ys-vrc-mode-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 6px 12px;
  border-radius: 8px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ys-vrc-mode-btn:hover {
  color: #ffffff;
}
.ys-vrc-mode-btn.is-active {
  background: #1e293b;
  color: #ffffff;
  border-color: #334155;
}
.ys-vrc-download-btn {
  appearance: none;
  border: none;
  background: #2563eb;
  color: #ffffff;
  padding: 8px 14px;
  border-radius: 12px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  box-shadow: 0 10px 15px -3px rgba(37, 99, 235, 0.25);
  transition: background 0.15s ease;
}
.ys-vrc-download-btn:hover {
  background: #3b82f6;
}
.ys-vrc-stage {
  min-height: 256px;
}
.ys-vrc-empty {
  padding: 32px;
  text-align: center;
  color: #94a3b8;
  font-size: 13px;
}

/* Report Card Containers */
.ys-vrc-report {
  box-sizing: border-box;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  line-height: 1.4;
}
.ys-vrc-report *, .ys-vrc-report *::before, .ys-vrc-report *::after {
  box-sizing: border-box;
}
.font-mono-num {
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}
.png-card {
  max-width: 920px;
  width: 100%;
  margin: 0 auto;
  background:
    radial-gradient(circle at 90% 6%, rgba(59, 130, 246, 0.16), transparent 40%),
    linear-gradient(165deg, #0b1120 0%, #0e1629 60%, #090e1c 100%);
  border: 1px solid #1e293b;
  border-radius: 18px;
  box-shadow: 0 24px 50px -12px rgba(0, 0, 0, 0.75);
  color: #f8fafc;
}
.png-card.p-6 {
  padding: 24px;
}
@media (min-width: 640px) {
  .png-card.sm\:p-7 {
    padding: 28px;
  }
}
.pdf-sheet {
  max-width: 920px;
  width: 100%;
  margin: 0 auto;
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  box-shadow: 0 24px 50px -12px rgba(0, 0, 0, 0.75);
  overflow: hidden;
}
.pdf-sheet > div.p-6 {
  padding: 24px;
}
.court-frame {
  width: 100%;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid #1e293b;
  background: #0c1426;
}
.court-frame-half {
  width: 100%;
  max-width: 620px;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid #1e293b;
  background: #0c1426;
}
.ys-report-header {
  padding: 0;
  border-bottom: 0;
}
.pdf-sheet .ys-report-header {
  background: linear-gradient(90deg, #0b1120 0%, #111c33 50%, #172544 100%);
  color: #ffffff;
  padding: 20px 24px;
  border-bottom: 2px solid #2563eb;
}
.ys-report-footer {
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid rgba(30, 41, 59, 0.9);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 11px;
  line-height: 16px;
  color: #94a3b8;
}
@media (min-width: 640px) {
  .ys-report-footer {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
.pdf-sheet .ys-report-footer {
  border-top: 2px solid #cbd5e1;
  color: #475569;
}

/* Scoped Utility Classes Inside .ys-vrc-report */
.ys-vrc-report h1 {
  margin: 6px 0 0 0;
  font-size: 24px;
  line-height: 32px;
  font-weight: 800;
  letter-spacing: -0.025em;
  color: #ffffff;
}
@media (min-width: 640px) {
  .png-card h1.sm\:text-3xl {
    font-size: 30px;
    line-height: 36px;
  }
}
.ys-vrc-report button {
  appearance: none;
  border: none;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
}
.ys-vrc-report .flex { display: flex; }
.ys-vrc-report .inline-flex { display: inline-flex; }
.ys-vrc-report .flex-col { flex-direction: column; }
.ys-vrc-report .flex-wrap { flex-wrap: wrap; }
.ys-vrc-report .items-start { align-items: flex-start; }
.ys-vrc-report .items-center { align-items: center; }
.ys-vrc-report .items-baseline { align-items: baseline; }
.ys-vrc-report .shrink-0 { flex-shrink: 0; }
.ys-vrc-report .justify-between { justify-content: space-between; }
.ys-vrc-report .justify-center { justify-content: center; }
.ys-vrc-report .grid { display: grid; }
.ys-vrc-report .grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
.ys-vrc-report .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ys-vrc-report .grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }

@media (min-width: 640px) {
  .ys-vrc-report .sm\:flex-row { flex-direction: row; }
  .ys-vrc-report .sm\:flex-col { flex-direction: column; }
  .ys-vrc-report .sm\:items-center { align-items: center; }
  .ys-vrc-report .sm\:items-stretch { align-items: stretch; }
  .ys-vrc-report .sm\:justify-between { justify-content: space-between; }
  .ys-vrc-report .sm\:text-right { text-align: right; }
  .ys-vrc-report .sm\:pt-0\.5 { padding-top: 2px; }
  .ys-vrc-report .sm\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-9 { grid-template-columns: repeat(9, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:text-xl { font-size: 20px; line-height: 28px; }
  .ys-vrc-report .sm\:text-2xl { font-size: 24px; line-height: 32px; }
}
@media (min-width: 1024px) {
  .ys-vrc-report .lg\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ys-vrc-report .lg\:grid-cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}

.ys-vrc-report .gap-1 { gap: 4px; }
.ys-vrc-report .gap-1\.5 { gap: 6px; }
.ys-vrc-report .gap-2 { gap: 8px; }
.ys-vrc-report .gap-2\.5 { gap: 10px; }
.ys-vrc-report .gap-3 { gap: 12px; }
.ys-vrc-report .gap-4 { gap: 16px; }

.ys-vrc-report .mt-0\.5 { margin-top: 2px; }
.ys-vrc-report .mt-1 { margin-top: 4px; }
.ys-vrc-report .mt-1\.5 { margin-top: 6px; }
.ys-vrc-report .mt-2 { margin-top: 8px; }
.ys-vrc-report .mt-2\.5 { margin-top: 10px; }
.ys-vrc-report .mt-3 { margin-top: 12px; }
.ys-vrc-report .mt-4 { margin-top: 16px; }
.ys-vrc-report .mt-5 { margin-top: 20px; }
.ys-vrc-report .mt-auto { margin-top: auto; }
.ys-vrc-report .pt-2 { padding-top: 8px; }
.ys-vrc-report .mb-2 { margin-bottom: 8px; }
.ys-vrc-report .mb-2\.5 { margin-bottom: 10px; }

.ys-vrc-report .p-1 { padding: 4px; }
.ys-vrc-report .p-3 { padding: 12px; }
.ys-vrc-report .p-3\.5 { padding: 14px; }
.ys-vrc-report .p-4 { padding: 16px; }
.ys-vrc-report .p-8 { padding: 32px; }
.ys-vrc-report .px-1 { padding-left: 4px; padding-right: 4px; }
.ys-vrc-report .px-2 { padding-left: 8px; padding-right: 8px; }
.ys-vrc-report .px-3 { padding-left: 12px; padding-right: 12px; }
.ys-vrc-report .px-3\.5 { padding-left: 14px; padding-right: 14px; }
.ys-vrc-report .py-0\.5 { padding-top: 2px; padding-bottom: 2px; }
.ys-vrc-report .py-1 { padding-top: 4px; padding-bottom: 4px; }
.ys-vrc-report .py-1\.5 { padding-top: 6px; padding-bottom: 6px; }
.ys-vrc-report .py-2 { padding-top: 8px; padding-bottom: 8px; }
.ys-vrc-report .py-2\.5 { padding-top: 10px; padding-bottom: 10px; }
.ys-vrc-report .pb-5 { padding-bottom: 20px; }

.ys-vrc-report .w-full { width: 100%; }
.ys-vrc-report .w-5 { width: 20px; }
.ys-vrc-report .h-1\.5 { height: 6px; }
.ys-vrc-report .h-2\.5 { height: 10px; }
.ys-vrc-report .h-full { height: 100%; }

.ys-vrc-report .rounded { border-radius: 4px; }
.ys-vrc-report .rounded-md { border-radius: 6px; }
.ys-vrc-report .rounded-lg { border-radius: 8px; }
.ys-vrc-report .rounded-xl { border-radius: 12px; }
.ys-vrc-report .rounded-full { border-radius: 9999px; }

.ys-vrc-report .border { border-width: 1px; border-style: solid; }
.ys-vrc-report .border-b { border-bottom-width: 1px; border-bottom-style: solid; }
.ys-vrc-report .border-r { border-right-width: 1px; border-right-style: solid; }
.ys-vrc-report .border-t { border-top-width: 1px; border-top-style: solid; }
.ys-vrc-report .border-t-2 { border-top-width: 2px; border-top-style: solid; }
.ys-vrc-report .border-slate-300 { border-color: #cbd5e1; }
.ys-vrc-report .border-slate-400 { border-color: #94a3b8; }
.ys-vrc-report .border-slate-700 { border-color: #334155; }
.ys-vrc-report .border-slate-800 { border-color: #1e293b; }
.ys-vrc-report .border-slate-800\/90 { border-color: rgba(30, 41, 59, 0.9); }
.ys-vrc-report .border-blue-500\/40 { border-color: rgba(59, 130, 246, 0.4); }
.ys-vrc-report .border-emerald-300 { border-color: #6ee7b7; }
.ys-vrc-report .border-rose-300 { border-color: #fda4af; }

.ys-vrc-report .bg-\[\#131c31\] { background-color: #131c31; }
.ys-vrc-report .bg-slate-50 { background-color: #f8fafc; }
.ys-vrc-report .bg-slate-100 { background-color: #f1f5f9; }
.ys-vrc-report .bg-slate-100\/75 { background-color: rgba(241, 245, 249, 0.75); }
.ys-vrc-report .bg-slate-200 { background-color: #e2e8f0; }
.ys-vrc-report .bg-slate-300 { background-color: #cbd5e1; }
.ys-vrc-report .bg-slate-800 { background-color: #1e293b; }
.ys-vrc-report .bg-slate-900\/35 { background-color: rgba(15, 23, 42, 0.35); }
.ys-vrc-report .bg-slate-900\/60 { background-color: rgba(15, 23, 42, 0.6); }
.ys-vrc-report .bg-slate-900\/70 { background-color: rgba(15, 23, 42, 0.7); }
.ys-vrc-report .bg-slate-900\/90 { background-color: rgba(15, 23, 42, 0.9); }
.ys-vrc-report .bg-blue-600 { background-color: #2563eb; }
.ys-vrc-report .bg-amber-500 { background-color: #f59e0b; }
.ys-vrc-report .bg-amber-600 { background-color: #d97706; }
.ys-vrc-report .bg-blue-600\/20 { background-color: rgba(37, 99, 235, 0.2); }
.ys-vrc-report .bg-blue-100\/90 { background-color: rgba(219, 234, 254, 0.9); }
.ys-vrc-report .bg-blue-950\/40 { background-color: rgba(23, 37, 84, 0.4); }
.ys-vrc-report .bg-emerald-500\/20 { background-color: rgba(16, 185, 129, 0.2); }
.ys-vrc-report .bg-emerald-100 { background-color: #d1fae5; }
.ys-vrc-report .bg-rose-500\/20 { background-color: rgba(244, 63, 94, 0.2); }
.ys-vrc-report .bg-rose-100 { background-color: #ffe4e6; }

.ys-vrc-report .text-\[9px\] { font-size: 9px; line-height: 13px; }
.ys-vrc-report .text-\[10px\] { font-size: 10px; line-height: 14px; }
.ys-vrc-report .text-\[11px\] { font-size: 11px; line-height: 15px; }
.ys-vrc-report .text-xs { font-size: 12px; line-height: 16px; }
.ys-vrc-report .text-sm { font-size: 14px; line-height: 20px; }
.ys-vrc-report .text-lg { font-size: 18px; line-height: 28px; }
.ys-vrc-report .text-xl { font-size: 20px; line-height: 28px; }
.ys-vrc-report .text-2xl { font-size: 24px; line-height: 32px; }

.ys-vrc-report .leading-tight { line-height: 1.25; }
.ys-vrc-report .font-semibold { font-weight: 600; }
.ys-vrc-report .font-bold { font-weight: 700; }
.ys-vrc-report .font-extrabold { font-weight: 800; }
.ys-vrc-report .uppercase { text-transform: uppercase; }
.ys-vrc-report .tracking-wider { letter-spacing: 0.05em; }
.ys-vrc-report .tracking-tight { letter-spacing: -0.025em; }
.ys-vrc-report .text-left { text-align: left; }
.ys-vrc-report .text-center { text-align: center; }
.ys-vrc-report .text-right { text-align: right; }
.ys-vrc-report .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ys-vrc-report .whitespace-nowrap { white-space: nowrap; }

.ys-vrc-report .text-white { color: #ffffff; }
.ys-vrc-report .text-slate-200 { color: #e2e8f0; }
.ys-vrc-report .text-slate-300 { color: #cbd5e1; }
.ys-vrc-report .text-slate-400 { color: #94a3b8; }
.ys-vrc-report .text-slate-500 { color: #64748b; }
.ys-vrc-report .text-slate-600 { color: #475569; }
.ys-vrc-report .text-slate-700 { color: #334155; }
.ys-vrc-report .text-slate-800 { color: #1e293b; }
.ys-vrc-report .text-slate-900 { color: #0f172a; }
.ys-vrc-report .text-emerald-400 { color: #34d399; }
.ys-vrc-report .text-emerald-700 { color: #047857; }
.ys-vrc-report .text-emerald-800 { color: #065f46; }
.ys-vrc-report .text-blue-100 { color: #dbeafe; }
.ys-vrc-report .text-blue-300 { color: #93c5fd; }
.ys-vrc-report .text-blue-400 { color: #60a5fa; }
.ys-vrc-report .text-blue-700 { color: #1d4ed8; }
.ys-vrc-report .text-amber-400 { color: #fbbf24; }
.ys-vrc-report .text-amber-700 { color: #b45309; }
.ys-vrc-report .text-rose-400 { color: #fb7185; }
.ys-vrc-report .text-rose-500 { color: #f43f5e; }
.ys-vrc-report .text-rose-700 { color: #be123c; }
.ys-vrc-report .text-rose-800 { color: #9f1239; }

.ys-vrc-report .overflow-hidden { overflow: hidden; }
.ys-vrc-report .overflow-x-auto { overflow-x: auto; }
.ys-vrc-report .border-collapse { border-collapse: collapse; }
.ys-vrc-report .shadow { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); }
.ys-vrc-report .transition { transition: all 0.15s ease; }
.ys-vrc-report .divide-y > :not([hidden]) ~ :not([hidden]) {
  border-top-width: 1px;
  border-top-style: solid;
}
.ys-vrc-report .divide-slate-300 > :not([hidden]) ~ :not([hidden]) {
  border-top-color: #cbd5e1;
}
.ys-vrc-report .divide-slate-800\/80 > :not([hidden]) ~ :not([hidden]) {
  border-top-color: rgba(30, 41, 59, 0.8);
}

/* Equal-width column layouts for Box Score & Shooting Breakdown */
.ys-vrc-report [data-vrc-shooting-table] {
  width: 100%;
  table-layout: fixed;
}
.png-card.report-boxscore,
.pdf-sheet.report-boxscore {
  max-width: 1130px;
}
.png-card.report-boxscore.is-per-game,
.pdf-sheet.report-boxscore.is-per-game {
  max-width: 1300px;
}
.ys-vrc-report [data-vrc-box-score] table {
  width: 100%;
  min-width: 1068px;
  table-layout: fixed;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(1),
.ys-vrc-report [data-vrc-box-score] td:nth-child(1) {
  width: 32px;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(2),
.ys-vrc-report [data-vrc-box-score] td:nth-child(2) {
  width: 220px;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(n+3),
.ys-vrc-report [data-vrc-box-score] td:nth-child(n+3) {
  width: calc((100% - 252px) / 17);
  padding-left: 3px;
  padding-right: 3px;
  font-size: 9.5px;
  letter-spacing: -0.02em;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] table {
  min-width: 1240px;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] th:nth-child(2),
.ys-vrc-report [data-vrc-box-score="Per Game"] td:nth-child(2) {
  width: 222px;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] th:nth-child(n+3),
.ys-vrc-report [data-vrc-box-score="Per Game"] td:nth-child(n+3) {
  width: calc((100% - 254px) / 17);
  padding-left: 2px;
  padding-right: 2px;
  font-size: 9.5px;
  letter-spacing: -0.02em;
}

/* Equal-width column layout for Player Analytics (18 columns) */
.png-card.report-playeranalytics,
.pdf-sheet.report-playeranalytics {
  max-width: 1180px;
}
.ys-vrc-report [data-vrc-player-analytics] table {
  width: 100%;
  min-width: 1110px;
  table-layout: fixed;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(1),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(1) {
  width: 36px;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(2),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(2) {
  width: 210px;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(n+3),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(n+3) {
  width: calc((100% - 246px) / 16);
  padding-left: 4px;
  padding-right: 4px;
  font-size: 10px;
  white-space: nowrap;
}

/* Legend & Shot Indicator Helpers */
.ys-dot-made {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  background: #10b981;
  display: inline-block;
}
.ys-legend-swatch-team {
  width: 12px;
  height: 4px;
  border-radius: 2px;
  background: #3b82f6;
  display: inline-block;
}
.ys-legend-swatch-opp {
  width: 12px;
  height: 0;
  border-top: 2px dashed #fb7185;
  display: inline-block;
}
.ys-legend-swatch-opp.is-pdf {
  border-top-color: #e11d48;
}
.ys-legend-swatch-fg {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: #1e3a8a;
  border: 1px solid #3b82f6;
  display: inline-block;
}
.ys-legend-swatch-fg.is-pdf {
  background: #dbeafe;
  border-color: #60a5fa;
}
.ys-legend-swatch-ft {
  width: 12px;
  height: 4px;
  border-radius: 2px;
  background: #f59e0b;
  display: inline-block;
}

@page {
  size: A4 portrait;
  margin: 10mm;
}
@media print {
  body {
    background: #ffffff !important;
    color: #0f172a !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .no-print {
    display: none !important;
  }
  .pdf-sheet, .png-card {
    box-shadow: none !important;
    border-radius: 0 !important;
    max-width: 100% !important;
    border: none !important;
  }
}
`;

export const pdfA4Css = String.raw`
.pdf-sheet {
  width: 100%;
  max-width: 920px;
  min-height: 0;
  aspect-ratio: auto;
  margin: 0 auto;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: visible;
  border-radius: 18px;
}
.pdf-sheet > div.p-6 {
  padding: 28px !important;
  flex: 1;
}
.pdf-sheet .ys-report-header {
  padding: 5mm 6mm;
}
.pdf-sheet .ys-report-footer {
  margin-top: 5mm;
  padding-top: 3mm;
  font-size: 8pt;
}
.pdf-sheet h1 {
  font-size: 20px;
  line-height: 1.2;
}
.pdf-sheet [data-vrc-kpis] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-last5] {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-performers] {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-four-factors],
.pdf-sheet [data-vrc-efficiency],
.pdf-sheet [data-vrc-trend-highlights] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-match-index] {
  grid-template-columns: repeat(9, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-shooting-table] tbody td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-box-score] th,
.pdf-sheet [data-vrc-box-score] td {
  white-space: nowrap;
}
.pdf-sheet [data-vrc-box-score] td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-box-score] tbody tr:nth-child(even) td {
  background: #f1f5f9 !important;
}
.pdf-sheet [data-vrc-box-score] [colspan="2"] {
  white-space: nowrap;
}
.pdf-sheet [data-vrc-box-score] tfoot td {
  background: #e2e8f0 !important;
  color: #0f172a !important;
}
.pdf-sheet [data-vrc-box-score] tfoot tr:last-child td {
  background: #dbeafe !important;
}
.pdf-sheet [data-vrc-box-score] tr,
.pdf-sheet [data-vrc-player-analytics] tr,
.pdf-sheet .mt-5,
.pdf-sheet .mt-4.rounded-xl {
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-sheet [data-vrc-player-analytics] th,
.pdf-sheet [data-vrc-player-analytics] td {
  white-space: nowrap;
}
.pdf-sheet [data-vrc-player-analytics] td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-player-analytics] tbody tr:nth-child(even) td {
  background: #f1f5f9 !important;
}
.pdf-sheet [data-vrc-player-analytics] [colspan="2"] {
  white-space: nowrap;
  font-size: 9.5px;
}
.pdf-sheet [data-vrc-player-analytics] tfoot td {
  background: #e2e8f0 !important;
  color: #0f172a !important;
}
@media print {
  .pdf-sheet {
    width: auto !important;
    max-width: none !important;
    min-height: 0 !important;
    aspect-ratio: auto;
    flex: none;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: visible !important;
  }
  .pdf-sheet > div.p-6 {
    padding: 6mm !important;
  }
  .pdf-sheet [data-vrc-box-score] thead {
    display: table-header-group;
  }
  .pdf-sheet [data-vrc-box-score] tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
`;

/**
 * Injects the scoped Visual Report Cards stylesheet and Google Fonts once into <head>.
 */
export function ensureReportStyles() {
  const nextCss = css + reportCss + pdfA4Css;
  let style = document.getElementById('ys-vrc-css');
  if (!style) {
    style = document.createElement('style');
    style.id = 'ys-vrc-css';
    document.head.append(style);
  }
  if (style.textContent !== nextCss) {
    style.textContent = nextCss;
  }
  if (!document.getElementById('ys-vrc-font')) {
    const font = document.createElement('link');
    font.id = 'ys-vrc-font';
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap';
    document.head.append(font);
  }
}
