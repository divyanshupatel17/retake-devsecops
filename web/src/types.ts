export type Me = { email: string; role: string; available: number; reserved: number };
export type Template = { position: number; slug: string; title: string; description: string; category: string; cost: number };
export type Job = {
  id: string; status: 'queued' | 'running' | 'succeeded' | 'failed'; product: string; template: string; category: string;
  cost: number; attempts: number; created_at: string; finished_at: string | null; message: string | null;
};
export type AdminJob = { id: string; email: string; template_slug: string; status: Job['status']; attempts: number; cost: number; error: string | null };
export const STATUS = { queued: 'Waiting', running: 'Generating', succeeded: 'Ready', failed: 'Failed' };
export const isOpen = (job: Job) => job.status === 'queued' || job.status === 'running';
