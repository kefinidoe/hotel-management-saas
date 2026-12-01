"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { HOUSEKEEPING_TRANSITIONS } from "@/lib/housekeeping-transitions";
import { apiErrorMessage, responseErrorMessage } from "@/lib/client-api";
import { useDurableMutation } from "@/components/recovery/DurableMutationProvider";

type Task = {
  id: string;
  status: string;
  priority: string;
  roomId: string | null;
  updatedAt: string;
  roomNumber: string;
  roomTypeName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  roomLinkInvalid?: boolean;
  roomTypeUnavailable?: boolean;
  assigneeUnavailable?: boolean;
};
type Staff = { id: string; name: string; role: string };

const COLUMNS: { key: string; label: string }[] = [
  { key: "NEEDS_CLEANING", label: "Needs Cleaning" },
  { key: "IN_PROGRESS", label: "Cleaning in Progress" },
  { key: "READY_FOR_INSPECTION", label: "Ready for Inspection" },
  { key: "READY", label: "Ready Rooms" },
];

export default function HousekeepingClient({
  initialTasks,
  staff,
}: {
  initialTasks: Task[];
  staff: Staff[];
}) {
  const router = useRouter();
  const { submit } = useDurableMutation();
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  async function updateTask(task: Task, data: Record<string, string>) {
    const id = task.id;
    setSavingId(id);
    setError(null);
    try {
      const response = await submit("HOUSEKEEPING_UPDATE", `/api/housekeeping/${id}`, "PUT", { expectedStatus: task.status, expectedUpdatedAt: task.updatedAt, data });
      if (!response.ok) { const body = await response.json().catch(() => null); throw new Error(responseErrorMessage(body, response.status).message); }
      router.refresh();
    } catch (updateError) {
      setError(apiErrorMessage(updateError, "Could not update task."));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div>
      <WorkspaceHeading section="Operations">Housekeeping</WorkspaceHeading>
      <p className="text-text-secondary text-sm mt-1 mb-6">
        Rooms move here automatically after checkout. Update status as cleaning progresses.
      </p>

      {error && (
        <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {COLUMNS.map((col) => {
          const items = initialTasks.filter((t) => t.status === col.key);
          return (
            <div key={col.key} className="rounded-2xl border border-border bg-white/50 p-3 sm:p-4">
              <h2 className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3 text-sm"><span>{col.label}</span><span className="rounded-full bg-white px-2.5 py-1 text-xs text-text-secondary shadow-sm">{items.length}</span></h2>
              <div className="space-y-3">
                {items.map((task) => (
                  <div key={task.id} className="card">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-semibold">{task.roomNumber}</p>
                        <p className="text-xs text-text-secondary">{task.roomTypeName}</p>
                        {task.roomLinkInvalid && <p role="alert" className="text-xs text-danger">Room link is unavailable or inactive. Ask a manager to review it.</p>}
                        {task.roomTypeUnavailable && <p className="text-xs text-warning">Room type could not be verified.</p>}
                        {task.assigneeUnavailable && <p className="text-xs text-warning">Previous assignee is unavailable; the assignment is preserved until changed.</p>}
                      </div>
                      <span className="badge bg-warning/10 text-warning capitalize">{task.priority}</span>
                    </div>

                    <select
                      value={task.assigneeId ?? ""}
                      disabled={savingId !== null || task.roomLinkInvalid}
                      onChange={(e) => updateTask(task, { assigneeId: e.target.value === "__unassign__" ? "" : e.target.value })}
                      className="w-full mt-3 rounded-control border border-border px-2 py-1.5 text-xs"
                    >
                      <option value="">{task.assigneeUnavailable ? "Unavailable assignee (preserved)" : "Unassigned"}</option>
                      {task.assigneeUnavailable && <option value="__unassign__">Explicitly unassign</option>}
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={task.status}
                      disabled={savingId !== null || task.roomLinkInvalid}
                      onChange={(e) => updateTask(task, { status: e.target.value })}
                      className="w-full mt-2 rounded-control border border-border px-2 py-1.5 text-xs"
                    >
                      {COLUMNS.filter((c) => c.key === task.status || HOUSEKEEPING_TRANSITIONS[task.status]?.includes(c.key)).map((c) => (
                        <option key={c.key} value={c.key}>
                          Move to: {c.label}
                        </option>
                      ))}
                    </select>
                    {task.status === "READY_FOR_INSPECTION" && (
                      <button type="button" disabled={savingId !== null || task.roomLinkInvalid} className="mt-3 text-xs underline" onClick={() => {
                        const issue = window.prompt("Describe the maintenance defect found during inspection (at least 5 characters):");
                        if (issue === null) return;
                        if (issue.trim().length < 5) { setError("Please describe the defect in at least 5 characters."); return; }
                        void updateTask(task, { status: "NEEDS_CLEANING", maintenanceIssue: issue.trim() });
                      }}>Fail inspection: report maintenance defect</button>
                    )}
                  </div>
                ))}
                {items.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border bg-white/70 px-4 py-6 text-center text-xs text-text-secondary">Nothing here.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
