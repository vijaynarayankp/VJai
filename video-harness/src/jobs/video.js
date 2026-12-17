import { openrouter } from '../openrouter.js';
import { costTracker } from '../cost.js';
import { storage } from '../storage.js';
import { jobQueue } from '../queue.js';
import { config } from '../config.js';

/**
 * VideoGenerationJob handles text->video, image->video, and video->video
 * via OpenRouter. Polls for completion since video generation is async.
 */

export class VideoGenerationJob {
  constructor({ projectId, prompt, model, durationSeconds = 10, aspectRatio = '16:9',
                sourceImagePath = null, sourceVideoPath = null, seed = null }) {
    this.projectId = projectId;
    this.prompt = prompt;
    this.model = model;
    this.durationSeconds = durationSeconds;
    this.aspectRatio = aspectRatio;
    this.sourceImagePath = sourceImagePath;
    this.sourceVideoPath = sourceVideoPath;
    this.seed = seed;

    // Create job record immediately so id is available before run() starts
    const jobRecord = jobQueue.create({
      type: 'video',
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
        durationSeconds: this.durationSeconds,
      });
      await costTracker.record({
        projectId: this.projectId,
        modelId: this.model,
        category: 'video',
        type: 'projection',
        estimatedUsd: projection.estimatedUsd,
        metadata: { prompt: this.prompt, durationSeconds: this.durationSeconds },
      });

      // 2. Check budget
      const project = await storage.getProject(this.projectId);
      const spend = await costTracker.getProjectSpend(this.projectId);
      if (spend.actual + projection.estimatedUsd > project.budget) {
        throw new Error(
          `Budget exceeded. Project budget: $${project.budget}, projected spend: $${(spend.actual + projection.estimatedUsd).toFixed(2)}`
        );
      }

      jobQueue.update(job, { status: 'running', progress: 15 });

      // 3. Call OpenRouter
      jobQueue.update(job, { status: 'running', progress: 25 });
      const requestParams = {
        prompt: this.prompt,
        model: this.model,
        duration_seconds: this.durationSeconds,
        aspect_ratio: this.aspectRatio,
      };

      if (this.seed) requestParams.seed = this.seed;
      if (this.sourceImagePath) requestParams.image_url = this.sourceImagePath;
      if (this.sourceVideoPath) requestParams.video_url = this.sourceVideoPath;

      const response = await openrouter.createGeneration({ ...requestParams, category: 'video' });
      jobQueue.update(job, { progress: 60 });

      // Handle response - extract URL or poll for async job
      const result = openrouter.extractResult(response, 'video');

      // If it's an async job, poll for result
      if (result.jobId && !result.url && !result.b64Json) {
        jobQueue.update(job, { status: 'running', progress: 70 });
        const pollResult = await openrouter.pollJob(result.jobId, result.pollingUrl);
        if (pollResult.url) {
          result.url = pollResult.url;
        }
        // Capture actual cost from OpenRouter usage.cost
        if (pollResult.usageCost !== null && pollResult.usageCost !== undefined) {
          actualUsd = pollResult.usageCost;
        }
      }

      // Download the generated media from OpenRouter and save locally
      let fileBuffer = null;
      if (result.b64Json) {
        try {
          fileBuffer = openrouter.b64ToBuffer(result.b64Json);
        } catch (dlErr) {
          console.warn('Failed to decode base64 media:', dlErr.message);
        }
      } else if (result.url) {
        try {
          fileBuffer = await openrouter.downloadFile(result.url);
        } catch (dlErr) {
          console.warn('Failed to download media from OpenRouter:', dlErr.message);
        }
      }

      if (!fileBuffer) {
        throw new Error('No media file was returned by OpenRouter. The generation may still be processing on OpenRouter\'s side — please retry.');
      }

      const asset = await storage.saveAsset(this.projectId, {
        type: 'video',
        prompt: this.prompt,
        model: this.model,
        category: 'video',
        status: 'completed',
        durationSeconds: this.durationSeconds,
        aspectRatio: this.aspectRatio,
        sourceUrl: result.url,
        fileBuffer,
        extension: 'mp4',
        metadata: { openrouterResponse: response },
      });

      // Record actual cost
      await costTracker.record({
        projectId: this.projectId,
        modelId: this.model,
        category: 'video',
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
