import { openrouter } from '../openrouter.js';
import { costTracker } from '../cost.js';
import { storage } from '../storage.js';
import { jobQueue } from '../queue.js';

/**
 * ImageGenerationJob handles text->image via OpenRouter.
 */

export class ImageGenerationJob {
  constructor({ projectId, prompt, model, aspectRatio = '16:9', seed = null }) {
    this.projectId = projectId;
    this.prompt = prompt;
    this.model = model;
    this.aspectRatio = aspectRatio;
    this.seed = seed;

    // Create job record immediately so id is available before run() starts
    const jobRecord = jobQueue.create({
      type: 'image',
      projectId: this.projectId,
      model: this.model,
      prompt: this.prompt,
    });
    this.jobId = jobRecord.id;
    this.status = 'queued';
  }

  async run() {
    const job = this.jobId;
    let actualUsd = null;

    try {
      // 1. Cost projection
      jobQueue.update(job, { status: 'running', progress: 5 });
      const projection = openrouter.estimateCost(this.model, {
        inputTokens: this.prompt.length * 2, // rough token estimate
        outputTokens: 0,
      });

      await costTracker.record({
        projectId: this.projectId,
        modelId: this.model,
        category: 'image',
        type: 'projection',
        estimatedUsd: projection.estimatedUsd,
        metadata: { prompt: this.prompt },
      });

      jobQueue.update(job, { progress: 10 });

      // 2. Check budget
      const project = await storage.getProject(this.projectId);
      const spend = await costTracker.getProjectSpend(this.projectId);
      if (spend.actual + projection.estimatedUsd > project.budget) {
        throw new Error(
          `Budget exceeded. Project budget: $${project.budget}`
        );
      }

      jobQueue.update(job, { status: 'running', progress: 15 });

      // 3. Call OpenRouter
      jobQueue.update(job, { status: 'running', progress: 25 });
      console.log(`[ImageJob ${job}] Calling OpenRouter /images with model=${this.model}`);
      const response = await openrouter.createGeneration({
        model: this.model,
        prompt: this.prompt,
        category: 'image',
        width: this.aspectRatio === '16:9' ? 1024 : 1024,
        height: this.aspectRatio === '9:16' ? 1024 : 1024,
        ...(this.seed ? { seed: this.seed } : {}),
      });
      console.log(`[ImageJob ${job}] OpenRouter response received:`, JSON.stringify(response).substring(0, 500));

      // Capture actual cost from OpenRouter response if available
      const actualCost = response.usage?.cost || response.usage?.total_cost || null;
      if (actualCost !== null) {
        actualUsd = parseFloat(actualCost);
      }

      jobQueue.update(job, { progress: 60 });

      const result = openrouter.extractResult(response, 'image');

      // If it's an async job, poll for result
      if (result.jobId && !result.url && !result.b64Json) {
        jobQueue.update(job, { status: 'running', progress: 70 });
        const resultUrl = await openrouter.pollJob(result.jobId);
        if (resultUrl) {
          result.url = resultUrl;
        }
      }

      // Download the generated media from OpenRouter and save locally
      let fileBuffer = null;
      if (result.b64Json) {
        // Base64 inline data from OpenRouter
        try {
          fileBuffer = openrouter.b64ToBuffer(result.b64Json);
        } catch (dlErr) {
          console.warn('Failed to decode base64 image:', dlErr.message);
        }
      } else if (result.url) {
        try {
          fileBuffer = await openrouter.downloadFile(result.url);
        } catch (dlErr) {
          console.warn('Failed to download media from OpenRouter:', dlErr.message);
        }
      }

      const asset = await storage.saveAsset(this.projectId, {
        type: 'image',
        prompt: this.prompt,
        model: this.model,
        category: 'image',
        status: 'completed',
        aspectRatio: this.aspectRatio,
        sourceUrl: result.url,
        fileBuffer,
        extension: 'png',
        metadata: { openrouterResponse: response },
      });

      await costTracker.record({
        projectId: this.projectId,
        modelId: this.model,
        category: 'image',
        type: 'actual',
        estimatedUsd: projection.estimatedUsd,
        actualUsd: actualUsd ?? projection.estimatedUsd,
        assetId: asset.id,
        metadata: { prompt: this.prompt },
      });

      jobQueue.update(job, {
        status: 'completed',
        progress: 100,
        result: { assetId: asset.id, filePath: asset.filePath },
      });

      return { jobId: job, assetId: asset.id, status: 'completed' };
    } catch (error) {
      jobQueue.update(job, { status: 'failed', error: error.message });
      throw error;
    }
  }
}
