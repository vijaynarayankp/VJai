import fetch from 'node-fetch';
import { config } from './config.js';

const MODELS_CACHE_KEY = 'openrouter_models';
let modelsCache = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Categorize a model based on OpenRouter's architecture.output_modalities field.
 * This matches OpenRouter's website categorization:
 * - output_modalities contains "image" → image generation
 * - output_modalities contains "video" → video generation
 * - output_modalities contains "audio" → audio generation (TTS/speech)
 * - output_modalities contains "speech" → speech generation (TTS)
 * - Everything else → text (LLM)
 */
function categorizeModel(model) {
  const arch = model.architecture || {};
  const outputModalities = arch.output_modalities || [];

  if (outputModalities.includes('image')) return 'image';
  if (outputModalities.includes('video')) return 'video';
  if (outputModalities.includes('audio')) return 'audio';
  if (outputModalities.includes('speech')) return 'speech';

  // Default: treat unknown as text (LLM)
  return 'text';
}

/**
 * Infer capabilities from model architecture.output_modalities.
 */
function inferCapabilities(model) {
  const arch = model.architecture || {};
  const outputModalities = arch.output_modalities || [];
  const inputModalities = arch.input_modalities || [];
  const caps = [];

  if (outputModalities.includes('video')) caps.push('video-generation');
  if (outputModalities.includes('image')) caps.push('image-generation');
  if (outputModalities.includes('audio')) caps.push('text-to-speech');
  if (outputModalities.includes('speech')) caps.push('text-to-speech');

  // Check input_modalities for input capabilities
  if (inputModalities.includes('image')) caps.push('image-input');
  if (inputModalities.includes('video')) caps.push('video-input');
  if (inputModalities.includes('audio')) caps.push('audio-input');

  return caps.length > 0 ? caps : ['text-generation'];
}

class OpenRouterClient {
  constructor() {
    this.baseUrl = config.openrouter.baseUrl;
    this.apiKey = config.openrouter.apiKey;
  }

  async headers() {
    return {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3000',
      'X-Title': 'Video Harness',
    };
  }

  /**
   * Fetch with timeout to prevent hanging on slow/unresponsive endpoints.
   * Image/video/audio generation can take several minutes.
   */
  async fetchWithTimeout(url, options, timeoutMs = 300000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      return response;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Fetch all models from OpenRouter with output_modalities=all to get
   * every model including video, image, audio, music, etc.
   * OpenRouter's default /models endpoint returns text-only models.
   */
  async fetchModels(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && modelsCache && now - cacheTimestamp < CACHE_TTL_MS) {
      return modelsCache;
    }

    try {
      // Use output_modalities=all to get every model type
      const response = await fetch(`${this.baseUrl}/models?output_modalities=all`, {
        headers: await this.headers(),
      });

      if (!response.ok) {
        throw new Error(`OpenRouter API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      const models = (data.data || []).map((m) => {
        const category = categorizeModel(m);
        return {
          id: m.id,
          name: m.name || m.id,
          description: m.description || '',
          category,
          capabilities: inferCapabilities(m),
          pricing: {
            prompt: m.pricing?.prompt || '0',
            completion: m.pricing?.completion || '0',
            request: m.pricing?.request || '0',
          },
          contextLength: m.context_length || 0,
          architecture: m.architecture || {},
          topProvider: m.top_provider || null,
          endpoints: m.endpoints || [],
        };
      });

      // Sort: video first, then image, audio, music, text
      const categoryOrder = { video: 0, image: 1, audio: 2, music: 3, text: 4 };
      models.sort((a, b) => (categoryOrder[a.category] || 99) - (categoryOrder[b.category] || 99));

      modelsCache = models;
      cacheTimestamp = now;
      return models;
    } catch (error) {
      // If we have stale cache, return it instead of failing
      if (modelsCache) {
        console.warn('[OpenRouter] Fetch failed, returning stale cache:', error.message);
        return modelsCache;
      }
      throw error;
    }
  }

  /**
   * Get models filtered by category.
   */
  async getModelsByCategory(category, forceRefresh = false) {
    const models = await this.fetchModels(forceRefresh);
    return models.filter((m) => m.category === category);
  }

  /**
   * Get a single model by ID.
   */
  async getModel(modelId, forceRefresh = false) {
    const models = await this.fetchModels(forceRefresh);
    return models.find((m) => m.id === modelId) || null;
  }

  /**
   * Estimate cost before generating.
   */
  async estimateCost(modelIdOrModel, opts = {}) {
    // Ensure models are fetched so pricing is available
    if (!modelsCache || modelsCache.length === 0) {
      try {
        await this.fetchModels();
      } catch (err) {
        console.warn('estimateCost: could not fetch models:', err.message);
      }
    }
    const model =
      typeof modelIdOrModel === 'string'
        ? modelsCache?.find((m) => m.id === modelIdOrModel) || null
        : modelIdOrModel;

    if (!model) return { error: 'Model not found', estimatedUsd: 0 };
    const requestPrice = parseFloat(model.pricing?.request || '0');
    return { estimatedUsd: requestPrice, modelId: model.id };
  }

  /**
   * Get the OpenRouter API endpoint for a given model category.
   * Based on OpenRouter documentation:
   * - text/LLM → /chat/completions
   * - image → /images
   * - video → /videos
   * - audio/speech → /audio/speech
   */
  getEndpointForCategory(category) {
    const endpointMap = {
      text: '/chat/completions',
      image: '/images',
      video: '/videos',
      audio: '/audio/speech',
      speech: '/audio/speech',
    };
    return endpointMap[category] || '/chat/completions';
  }

  /**
   * Create a generation job using the correct OpenRouter endpoint based on model category.
   * - text/LLM → POST /chat/completions
   * - image → POST /images
   * - video → POST /videos
   * - audio/music → POST /audio/speech
   */
  async createGeneration({ model, prompt, category = 'text', ...params }) {
    const endpoint = this.getEndpointForCategory(category);

    let body;
    if (endpoint === '/images') {
      // Image generation endpoint
      body = JSON.stringify({
        model,
        prompt,
        ...params,
      });
    } else if (endpoint === '/videos') {
      // Video generation endpoint (async)
      body = JSON.stringify({
        model,
        prompt,
        ...params,
      });
    } else if (endpoint === '/audio/speech') {
      // TTS endpoint
      body = JSON.stringify({
        model,
        prompt,
        ...params,
      });
    } else {
      // Text/chat completions endpoint
      body = JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        ...params,
      });
    }

    // Longer timeout for image/video/audio generation (up to 5 minutes)
    const timeoutMs = category === 'text' ? 120000 : 300000;

    console.log(`[OpenRouter] POST ${endpoint} model=${model} category=${category} timeout=${timeoutMs}ms`);
    const response = await this.fetchWithTimeout(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: await this.headers(),
      body,
    }, timeoutMs);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Generation failed: ${response.status} ${errorText}`);
    }

    return await response.json();
  }

  /**
   * Extract result from different OpenRouter response formats.
   * Returns { url, b64Json, jobId } — one of url/b64Json/jobId will be set.
   * Different endpoints return different shapes:
   * - /chat/completions: { choices: [{ message: { content: "..." } }] }
   * - /images: { data: [{ url: "..." }] } or { data: [{ b64_json: "..." }] } or { id: "job-id" } (async)
   * - /videos: { id: "job-id", polling_url: "..." } (async)
   * - /audio/speech: { audio_url: "..." } or binary audio
   */
  extractResult(response, category) {
    // Image endpoint format - direct URL
    if (response.data?.[0]?.url) return { url: response.data[0].url, b64Json: null, jobId: null };
    // Image endpoint format - base64 inline
    if (response.data?.[0]?.b64_json) return { url: null, b64Json: response.data[0].b64_json, jobId: null };
    // Video endpoint async job ID
    if (response.id && category === 'video') return { url: null, b64Json: null, jobId: response.id, pollingUrl: response.polling_url || null };
    // Audio direct URL
    if (response.audio_url) return { url: response.audio_url, b64Json: null, jobId: null };
    if (response.output_url) return { url: response.output_url, b64Json: null, jobId: null };
    if (response.output?.url) return { url: response.output.url, b64Json: null, jobId: null };
    if (response.url) return { url: response.url, b64Json: null, jobId: null };
    // Chat completions format
    if (response.choices?.[0]?.message?.content) {
      const content = response.choices[0].message.content;
      const urlMatch = content.match(/https?:\/\/[^\s]+/);
      if (urlMatch) return { url: urlMatch[0], b64Json: null, jobId: null };
    }
    // Generic async job ID
    if (response.id) return { url: null, b64Json: null, jobId: response.id };
    return { url: null, b64Json: null, jobId: null };
  }

  /**
   * Convert base64 image data to a Buffer.
   */
  b64ToBuffer(b64Json) {
    return Buffer.from(b64Json, 'base64');
  }

  /**
   * Download a file from a URL and return its Buffer.
   */
  async downloadFile(url) {
    const response = await fetch(url, {
      headers: await this.headers(),
    });
    if (!response.ok) {
      throw new Error(`Download failed: ${response.status} ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Poll a video generation job via OpenRouter's dedicated video API.
   * GET <polling_url> (returned by POST /videos)
   *
   * OpenRouter statuses: pending, in_progress, completed, failed, cancelled, expired
   * On completed, returns the download URL from unsigned_urls[0] (auth required)
   * or urls[0] (signed, no auth needed), plus usage.cost for cost tracking.
   *
   * @param jobId - The video job ID
   * @param pollingUrl - The absolute polling URL from the submit response
   * @param maxAttempts - Max poll attempts (default 60, ~5 min at 5s interval)
   * @returns { url: string, usageCost: number | null }
   */
  async pollJob(jobId, pollingUrl, maxAttempts = 60) {
    const pollUrl = pollingUrl || `${this.baseUrl}/videos/${jobId}`;
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      try {
        const response = await fetch(pollUrl, {
          headers: await this.headers(),
        });
        if (!response.ok) {
          throw new Error(`Poll failed: ${response.status}`);
        }
        const status = await response.json();

        // Terminal success
        if (status.status === 'completed') {
          const downloadUrl = status.unsigned_urls?.[0] || status.urls?.[0] || status.video_url || status.output_url || status.url;
          const usageCost = status.usage?.cost !== undefined ? parseFloat(status.usage.cost) : null;
          return { url: downloadUrl, usageCost };
        }

        // Terminal failures — surface OpenRouter's error verbatim
        if (status.status === 'failed') {
          throw new Error(`Generation failed: ${status.error || 'unknown'}`);
        }
        if (status.status === 'cancelled') {
          throw new Error(`Generation cancelled: ${status.error || 'unknown'}`);
        }
        if (status.status === 'expired') {
          throw new Error(`Generation expired: ${status.error || 'unknown'}`);
        }

        // Still processing — continue polling
        const detail = status.status_detail ? ` (${status.status_detail})` : '';
        const progress = status.progress !== undefined ? ` ${status.progress}%` : '';
        console.log(`[OpenRouter] Poll job ${jobId} still processing: status=${status.status}${detail}${progress}`);
      } catch (err) {
        if (err.message.includes('Generation failed') || err.message.includes('Generation cancelled') || err.message.includes('Generation expired')) {
          throw err;
        }
        // Other poll errors — continue trying
        console.warn(`[OpenRouter] Poll attempt ${i + 1} for job ${jobId} encountered error: ${err.message}`);
      }
    }
    throw new Error('Generation timed out — OpenRouter did not complete within the polling window.');
  }

  /**
   * Get video content stream from OpenRouter.
   * GET /api/v1/videos/{jobId}/content
   */
  async downloadVideoContent(jobId) {
    const response = await fetch(`${this.baseUrl}/videos/${jobId}/content`, {
      headers: await this.headers(),
    });
    if (!response.ok) {
      throw new Error(`Download video content failed: ${response.status} ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}

export const openrouter = new OpenRouterClient();
