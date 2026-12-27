export const automaticLimit = 6;
export const workerLimit = 16;

export function automaticWorkers(cpus: number) {
  return Math.min(automaticLimit, Math.max(1, cpus - 1));
}
