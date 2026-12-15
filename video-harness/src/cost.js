import fs from 'fs/promises';
import path from 'path';
import { config } from './config.js';
import { openrouter } from './openrouter.js';

/**
 * CostTracker manages per-project and global spending.
 * All costs are stored in a JSON ledger under the logs directory.
 */

const LEDGER_FILE = path.join(config.paths.logsDir, 'cost-ledger.json');

async function ensureLedger() {
  try {
    await fs.access(LEDGER_FILE);
  } catch {
    await fs.writeFile(LEDGER_FILE, JSON.stringify({ entries: [], totals: {} }, null, 2));
  }
}

async function readLedger() {
  await ensureLedger();
  const data = await fs.readFile(LEDGER_FILE, 'utf-8');
  return JSON.parse(data);
}

async function writeLedger(ledger) {
  await fs.writeFile(LEDGER_FILE, JSON.stringify(ledger, null, 2));
}

export class CostTracker {
  constructor() {
    this.ledger = null;
  }

  async init() {
    this.ledger = await readLedger();
    // Populate model cache so estimateCost can find pricing
    try {
      await openrouter.fetchModels();
    } catch (err) {
      console.warn('CostTracker: could not fetch models for pricing:', err.message);
    }
  }

  /**
   * Record a cost entry (projection or actual).
   * type: 'projection' | 'actual'
   */
  async record({
    projectId,
    modelId,
    category,
    type,
    estimatedUsd,
    actualUsd = null,
    assetId = null,
    metadata = {},
  }) {
    await this.init();

    const entry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      projectId,
      modelId,
      category,
      type, // 'projection' or 'actual'
      estimatedUsd: Math.round(estimatedUsd * 100) / 100,
      actualUsd: actualUsd !== null ? Math.round(actualUsd * 100) / 100 : null,
      assetId,
      metadata,
    };

    this.ledger.entries.push(entry);

    // Update project totals
    if (!this.ledger.totals[projectId]) {
      this.ledger.totals[projectId] = { projected: 0, actual: 0, count: 0 };
    }
    if (type === 'projection') {
      this.ledger.totals[projectId].projected += entry.estimatedUsd;
    } else {
      this.ledger.totals[projectId].actual += entry.actualUsd || 0;
      this.ledger.totals[projectId].count += 1;
    }

    await writeLedger(this.ledger);
    return entry;
  }

  /**
   * Get total spend for a project.
   */
  async getProjectSpend(projectId) {
    await this.init();
    return this.ledger.totals[projectId] || { projected: 0, actual: 0, count: 0 };
  }

  /**
   * Get all spend entries for a project.
   */
  async getProjectEntries(projectId) {
    await this.init();
    return this.ledger.entries.filter((e) => e.projectId === projectId);
  }

  /**
   * Check if a project is within budget.
   */
  async isWithinBudget(projectId, budget) {
    const spend = await this.getProjectSpend(projectId);
    return spend.actual <= budget;
  }

  /**
   * Get global daily spend.
   */
  async getDailySpend() {
    await this.init();
    const today = new Date().toISOString().split('T')[0];
    const todayEntries = this.ledger.entries.filter(
      (e) => e.timestamp.startsWith(today) && e.type === 'actual'
    );
    return todayEntries.reduce((sum, e) => sum + (e.actualUsd || 0), 0);
  }

  /**
   * Export cost data as CSV.
   */
  async exportCSV() {
    await this.init();
    const lines = [
      'timestamp,projectId,modelId,category,type,estimatedUsd,actualUsd,assetId',
    ];
    for (const e of this.ledger.entries) {
      lines.push(
        `${e.timestamp},${e.projectId},${e.modelId},${e.category},${e.type},${e.estimatedUsd},${e.actualUsd ?? ''},${e.assetId ?? ''}`
      );
    }
    return lines.join('\n');
  }
}

export const costTracker = new CostTracker();
