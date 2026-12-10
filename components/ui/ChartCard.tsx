"use client";

import { useState, type ReactNode } from "react";
import { Table2, BarChart3 } from "lucide-react";

export type ChartDataTable = {
  columns: string[];
  rows: (string | number)[][];
};

export default function ChartCard({
  title,
  note,
  table,
  children,
}: {
  title: string;
  note?: string;
  table?: ChartDataTable;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section className="card min-w-0 overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-navy">{title}</h3>
          {note && <p className="text-xs text-text-secondary mt-1">{note}</p>}
        </div>
        {table && table.rows.length > 0 && (
          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            aria-pressed={showTable}
            className="inline-flex items-center gap-1.5 rounded-control border border-border bg-surface-secondary px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:border-primary-300 transition-colors whitespace-nowrap"
          >
            {showTable ? (
              <>
                <BarChart3 size={13} aria-hidden="true" /> View chart
              </>
            ) : (
              <>
                <Table2 size={13} aria-hidden="true" /> Data table
              </>
            )}
          </button>
        )}
      </div>

      {showTable && table ? (
        <div className="mt-4 overflow-x-auto max-h-[288px]">
          <table className="w-full text-xs">
            <thead className="border-b border-border text-left text-text-secondary">
              <tr>
                {table.columns.map((col, idx) => (
                  <th
                    key={col}
                    className={`py-2 pr-3 font-semibold ${idx > 0 ? "text-right" : ""}`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {table.rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {row.map((cell, cellIdx) => (
                    <td
                      key={cellIdx}
                      className={`py-2 pr-3 ${
                        cellIdx === 0
                          ? "font-medium text-text-primary"
                          : "text-right tabular-nums text-text-secondary"
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="w-full min-w-0 min-h-[288px] mt-4">{children}</div>
      )}
    </section>
  );
}
