import fs from 'fs/promises';
import path from 'path';
import { config } from './config.js';
import { openrouter } from './openrouter.js';

/**
 * CostTracker manages per-project and global spending.
 * All costs are stored in a JSON ledger under the logs directory.
 */

const logsDir = config.paths?.logsDir || './logs';
const LEDGER_FILE = path.join(logsDir, 'cost-ledger.json');
console.log('[cost.js] LEDGER_FILE:', LEDGER_FILE, 'logsDir:', logsDir);

async function ensureLedger() {
  try {
    await fs.access(LEDGER_FILE);
  } catch {
    console.log('[cost.js] Creating new ledger at:', LEDGER_FILE);
    await fs.writeFile(LEDGER_FILE, JSON.stringify({ entries: [], totals: {} }, null, 2));
  }
}

async function readLedger() {
  console.log('[cost.js] Reading ledger from:', LEDGER_FILE);
  await ensureLedger();
  const data = await fs.readFile(LEDGER_FILE, 'utf-8');
  try {
    return JSON.parse(data);
  } catch {
    return { entries: [], totals: {} };
  }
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
    console.log('[CostTracker.getProjectSpend] projectId:', projectId);
    console.log('[CostTracker.getProjectSpend] LEDGER_FILE:', LEDGER_FILE);
    await this.init();
    console.log('[CostTracker.getProjectSpend] ledger:', this.ledger ? 'loaded' : 'null');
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
   * Get global spend across all projects.
   */
  async getGlobalSpend() {
    console.log('[costTracker.getGlobalSpend] Starting...');
    console.log('[costTracker.getGlobalSpend] this.ledger:', this.ledger ? 'loaded' : 'null');
    await this.init();
    console.log('[costTracker.getGlobalSpend] After init, ledger:', this.ledger ? 'loaded' : 'null');
    const allEntries = this.ledger.entries || [];
    console.log('[costTracker.getGlobalSpend] entries count:', allEntries.length);
    const actualEntries = allEntries.filter((e) => e.type === 'actual');
    const projectedEntries = allEntries.filter((e) => e.type === 'projection');

    const totalActual = actualEntries.reduce((sum, e) => sum + (e.actualUsd || 0), 0);
    const totalProjected = projectedEntries.reduce((sum, e) => sum + (e.estimatedUsd || 0), 0);

    // Per-project breakdown
    const projectBreakdown = {};
    for (const e of allEntries) {
      if (!projectBreakdown[e.projectId]) {
        projectBreakdown[e.projectId] = { projected: 0, actual: 0, count: 0 };
      }
      if (e.type === 'projection') {
        projectBreakdown[e.projectId].projected += e.estimatedUsd || 0;
      } else {
        projectBreakdown[e.projectId].actual += e.actualUsd || 0;
        projectBreakdown[e.projectId].count += 1;
      }
    }

    return {
      totalActual: Math.round(totalActual * 100) / 100,
      totalProjected: Math.round(totalProjected * 100) / 100,
      totalCount: allEntries.length,
      projectBreakdown,
    };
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
