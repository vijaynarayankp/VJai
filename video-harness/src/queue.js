/**
 * Simple in-memory job queue with status tracking.
 * Jobs are persisted to memory; on restart they reset (acceptable for v1 local use).
 */

export class JobQueue {
  constructor() {
    this.jobs = new Map();
  }

  create(job) {
    const id = crypto.randomUUID();
    const record = {
      id,
      ...job,
      status: 'queued',
      progress: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      result: null,
      error: null,
    };
    this.jobs.set(id, record);
    console.log(`[JobQueue] Created job ${id}: type=${job.type}, projectId=${job.projectId}, model=${job.model}`);
    return record;
  }

  get(id) {
    const job = this.jobs.get(id);
    if (!job) {
      console.log(`[JobQueue] GET ${id} -> NOT FOUND (${this.jobs.size} jobs in queue)`);
    } else {
      console.log(`[JobQueue] GET ${id} -> status=${job.status}, progress=${job.progress}`);
    }
    return job;
  }

  list() {
    return Array.from(this.jobs.values());
  }

  update(id, patch) {
    const job = this.jobs.get(id);
    if (!job) {
      console.log(`[JobQueue] UPDATE ${id} -> NOT FOUND, cannot apply patch`);
      return null;
    }
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    this.jobs.set(id, job);
    console.log(`[JobQueue] UPDATE ${id} -> status=${job.status}, progress=${job.progress}`);
    return job;
  }

  remove(id) {
    return this.jobs.delete(id);
  }

  getByStatus(status) {
    return this.list().filter((j) => j.status === status);
  }
}

export const jobQueue = new JobQueue();
