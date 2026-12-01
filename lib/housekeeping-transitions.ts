export const HOUSEKEEPING_TRANSITIONS: Record<string, readonly string[]> = {
  NEEDS_CLEANING: ["IN_PROGRESS"],
  IN_PROGRESS: ["NEEDS_CLEANING", "READY_FOR_INSPECTION"],
  READY_FOR_INSPECTION: ["NEEDS_CLEANING", "IN_PROGRESS", "READY"],
  // A completed task is historical; new work needs a new task.
  READY: [],
};
