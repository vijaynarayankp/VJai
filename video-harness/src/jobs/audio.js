import { openrouter } from '../openrouter.js';
import { costTracker } from '../cost.js';
import { storage } from '../storage.js';
import { jobQueue } from '../queue.js';

/**
 * AudioGenerationJob handles TTS and speech generation via OpenRouter.
 * mode: 'tts' | 'speech' | 'sfx'
 */

export class AudioGenerationJob {
  constructor({ projectId, prompt, model, mode = 'tts', durationSeconds = 30,
                voice = null, sourceAudioPath = null }) {
    this.projectId = projectId;
    this.prompt = prompt;
    this.model = model;
    this.mode = mode;
    this.durationSeconds = durationSeconds;
    this.voice = voice;
    this.sourceAudioPath = sourceAudioPath;

    // Create job record immediately so id is available before run() starts
    const jobRecord = jobQueue.create({
      type: 'audio',
      projectId: this.projectId,
      model: this.model,
      mode: this.mode,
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
        category: this.mode === 'speech' ? 'speech' : 'audio',
        type: 'projection',
        estimatedUsd: projection.estimatedUsd,
        metadata: { mode: this.mode, prompt: this.prompt },
      });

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

      // Build messages based on mode
      let userPrompt = this.prompt;
      if (this.mode === 'tts' && this.voice) {
        userPrompt = `[Voice: ${this.voice}] ${this.prompt}`;
      }

      const audioCategory = this.mode === 'speech' ? 'speech' : 'audio';

      const response = await openrouter.createGeneration({
        model: this.model,
        prompt: userPrompt,
        category: audioCategory,
        ...(this.durationSeconds ? { duration_seconds: this.durationSeconds } : {}),
        ...(this.voice ? { voice: this.voice } : {}),
      });

      // Capture actual cost from OpenRouter response if available
      const actualCost = response.usage?.cost || response.usage?.total_cost || null;
      if (actualCost !== null) {
        actualUsd = parseFloat(actualCost);
      }

      jobQueue.update(job, { progress: 60 });

      const result = openrouter.extractResult(response, audioCategory);

      // If it's an async job, poll for result
      if (result.jobId && !result.url && !result.b64Json) {
        jobQueue.update(job, { status: 'running', progress: 70 });
        const pollResult = await openrouter.pollJob(result.jobId, result.pollingUrl);
        if (pollResult.url) {
          result.url = pollResult.url;
        }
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

      const extension = this.mode === 'sfx' ? 'wav' : 'mp3';

      const asset = await storage.saveAsset(this.projectId, {
        type: 'audio',
        prompt: this.prompt,
        model: this.model,
        category: this.mode === 'speech' ? 'speech' : 'audio',
        mode: this.mode,
        status: 'completed',
        durationSeconds: this.durationSeconds,
        voice: this.voice,
        sourceUrl: result.url,
        fileBuffer,
        extension,
        metadata: { openrouterResponse: response },
      });

      await costTracker.record({
        projectId: this.projectId,
        modelId: this.model,
        category: this.mode === 'speech' ? 'speech' : 'audio',
        type: 'actual',
        estimatedUsd: projection.estimatedUsd,
        actualUsd: actualUsd ?? projection.estimatedUsd,
        assetId: asset.id,
        metadata: { mode: this.mode, prompt: this.prompt },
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
