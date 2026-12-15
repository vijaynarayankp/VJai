import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import multer from 'multer';
import { config, storage, costTracker, openrouter, jobQueue } from '../index.js';
import { VideoGenerationJob } from '../jobs/video.js';
import { ImageGenerationJob } from '../jobs/image.js';
import { AudioGenerationJob } from '../jobs/audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

const app = express();
app.use(express.json());
app.use(express.static(publicDir, {
  setHeaders: (res, path) => {
    // Disable caching for frontend files so users always get latest code
    if (path.endsWith('.js') || path.endsWith('.html') || path.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  },
}));

// ---- Multer: file uploads for video/image/audio references ----
const uploadDir = config.paths.projectsDir;
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB max
  fileFilter: (req, file, cb) => {
    const allowed = /\.(mp4|mov|webm|avi|mkv|png|jpg|jpeg|gif|webp|wav|mp3|aac|ogg)$/i;
    if (allowed.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'), false);
    }
  },
});

/**
 * Resolve @input1, @input2, ... references in a prompt.
 * Looks up each input index in the inputs map and replaces
 * @inputN with the asset's file path (for file inputs) or description.
 */
function resolveInputReferences(prompt, inputs = {}) {
  let resolved = prompt;
  // Match @input1, @input2, etc.
  const refRegex = /@input(\d+)/g;
  resolved = resolved.replace(refRegex, (match, index) => {
    const inputKey = `input${index}`;
    const input = inputs[inputKey];
    if (!input) return match; // leave unresolved if not found
    if (input.filePath) return input.filePath;
    if (input.sourceUrl) return input.sourceUrl;
    return input.prompt || match;
  });
  return resolved;
}

// Serve the SPA for all non-API routes
app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ---- API: Models / discovery ----
app.get('/api/models', async (req, res) => {
  try {
    const { category } = req.query;
    const models = await openrouter.fetchModels();
    const filtered = category ? models.filter((m) => m.category === category) : models;
    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/models/categories', (req, res) => {
  res.json(['video', 'image', 'audio', 'music', 'text']);
});

// ---- API: Debug models (show all models with their categories) ----
app.get('/api/models/debug', async (req, res) => {
  try {
    const models = await openrouter.fetchModels(true);
    const byCategory = {};
    for (const m of models) {
      if (!byCategory[m.category]) byCategory[m.category] = [];
      byCategory[m.category].push(m.id);
    }
    res.json({ total: models.length, byCategory, models });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Projects ----
app.get('/api/projects', async (req, res) => {
  try {
    const projects = await storage.listProjects();
    const enriched = await Promise.all(projects.map(async (p) => {
      const spend = await costTracker.getProjectSpend(p.id);
      return { ...p, ...spend };
    }));
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const { name, budget } = req.body;
    const project = await storage.createProject({ name, budget: budget || 50 });
    res.status(201).json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/projects/:id', async (req, res) => {
  try {
    const project = await storage.getProject(req.params.id);
    const spend = await costTracker.getProjectSpend(req.params.id);
    res.json({ ...project, ...spend });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.get('/api/projects/:id/assets', async (req, res) => {
  try {
    const assets = await storage.listAssets(req.params.id);
    res.json(assets);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: File upload (for video->video, image->video, audio references) ----
app.post('/api/upload/:projectId', upload.single('file'), async (req, res) => {
  try {
    const { projectId } = req.params;
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });

    // Save as an asset in the project so it can be referenced
    const asset = await storage.saveAsset(projectId, {
      type: 'upload',
      prompt: `Uploaded: ${file.originalname}`,
      model: 'local-upload',
      category: 'upload',
      status: 'completed',
      sourceFilePath: file.path,
      extension: path.extname(file.originalname).slice(1),
      metadata: { originalName: file.originalname, mimeType: file.mimetype, size: file.size },
    });

    res.json({
      assetId: asset.id,
      filePath: asset.filePath,
      originalName: file.originalname,
      size: file.size,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Generate video ----
app.post('/api/generate/video', async (req, res) => {
  try {
    const { projectId, prompt, model, durationSeconds, aspectRatio, imagePath, videoPath, seed, inputs } = req.body;

    // Resolve @input1, @input2 references in the prompt
    const resolvedPrompt = resolveInputReferences(prompt, inputs || {});

    // Resolve input file paths for source references
    const resolvedVideoPath = videoPath || (inputs?.input1?.filePath) || null;
    const resolvedImagePath = imagePath || (inputs?.input2?.filePath) || null;

    const job = new VideoGenerationJob({
      projectId, prompt: resolvedPrompt, model,
      durationSeconds: durationSeconds || 10,
      aspectRatio: aspectRatio || '16:9',
      sourceImagePath: resolvedImagePath,
      sourceVideoPath: resolvedVideoPath,
      seed,
    });

    // Return job ID immediately; run generation in background
    job.run().catch((err) => {
      console.error(`Video job ${job.jobId} failed:`, err.message);
    });

    res.json({ jobId: job.jobId, status: 'queued' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/generate/image', async (req, res) => {
  try {
    const { projectId, prompt, model, aspectRatio, seed, inputs } = req.body;
    const resolvedPrompt = resolveInputReferences(prompt, inputs || {});
    const job = new ImageGenerationJob({
      projectId, prompt: resolvedPrompt, model,
      aspectRatio: aspectRatio || '16:9',
      seed,
    });

    // Return job ID immediately; run generation in background
    job.run().then((result) => {
      console.log(`Image job ${job.jobId} completed:`, result);
    }).catch((err) => {
      console.error(`Image job ${job.jobId} failed:`, err.message, err.stack);
    });

    res.json({ jobId: job.jobId, status: 'queued' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/generate/audio', async (req, res) => {
  try {
    const { projectId, prompt, model, mode, durationSeconds, voice, inputs } = req.body;
    const resolvedPrompt = resolveInputReferences(prompt, inputs || {});
    const job = new AudioGenerationJob({
      projectId, prompt: resolvedPrompt, model, mode: mode || 'tts',
      durationSeconds: durationSeconds || 30,
      voice,
    });

    // Return job ID immediately; run generation in background
    job.run().catch((err) => {
      console.error(`Audio job ${job.jobId} failed:`, err.message);
    });

    res.json({ jobId: job.jobId, status: 'queued' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Jobs ----
app.get('/api/jobs', (req, res) => {
  res.json(jobQueue.list().slice(0, 50));
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobQueue.get(req.params.id);
  console.log(`[Job API] GET /api/jobs/${req.params.id} -> ${job ? `found: status=${job.status}, progress=${job.progress}` : 'NOT FOUND'}`);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// ---- API: Costs ----
app.get('/api/costs/:projectId', async (req, res) => {
  try {
    const spend = await costTracker.getProjectSpend(req.params.id);
    const entries = await costTracker.getProjectEntries(req.params.id);
    res.json({ spend, entries });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/costs/export/csv', async (req, res) => {
  try {
    const csv = await costTracker.exportCSV();
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=cost-ledger.csv');
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Asset file download ----
app.get('/api/projects/:projectId/assets/:assetId/file', async (req, res) => {
  try {
    const filePath = await storage.getAssetFilePath(req.params.projectId, req.params.assetId);
    if (!filePath) return res.status(404).json({ error: 'File not found' });
    res.download(filePath);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Project delete & rename ----
app.delete('/api/projects/:id', async (req, res) => {
  try {
    await storage.deleteProject(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/projects/:id', async (req, res) => {
  try {
    const { name } = req.body;
    const project = await storage.renameProject(req.params.id, name);
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Asset delete, rename, star, comments ----
app.delete('/api/projects/:projectId/assets/:assetId', async (req, res) => {
  try {
    await storage.deleteAsset(req.params.projectId, req.params.assetId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/projects/:projectId/assets/:assetId', async (req, res) => {
  try {
    const { name } = req.body;
    const asset = await storage.renameAsset(req.params.projectId, req.params.assetId, name);
    res.json(asset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/projects/:projectId/assets/:assetId/star', async (req, res) => {
  try {
    const asset = await storage.toggleStarAsset(req.params.projectId, req.params.assetId);
    res.json(asset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/projects/:projectId/assets/:assetId/comments', async (req, res) => {
  try {
    const comments = await storage.getComments(req.params.projectId, req.params.assetId);
    res.json(comments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/:projectId/assets/:assetId/comments', async (req, res) => {
  try {
    const { text } = req.body;
    const asset = await storage.addComment(req.params.projectId, req.params.assetId, text);
    res.json(asset.comments || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/projects/:projectId/assets/:assetId/comments/:commentId', async (req, res) => {
  try {
    const { text } = req.body;
    const asset = await storage.editComment(req.params.projectId, req.params.assetId, req.params.commentId, text);
    res.json(asset.comments || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/projects/:projectId/assets/:assetId/comments/:commentId', async (req, res) => {
  try {
    const asset = await storage.deleteComment(req.params.projectId, req.params.assetId, req.params.commentId);
    res.json(asset.comments || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Project Settings ----
// Get project settings (project-level defaults + budget)
app.get('/api/projects/:projectId/settings', async (req, res) => {
  try {
    const project = await storage.getProject(req.params.projectId);
    res.json({
      id: project.id,
      name: project.name,
      budget: project.budget || 50,
      defaultModels: {
        video: project.defaultVideoModel || '',
        image: project.defaultImageModel || '',
        audio: project.defaultAudioModel || '',
        speech: project.defaultSpeechModel || '',
        text: project.defaultTextModel || '',
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save project settings (default models + budget)
app.patch('/api/projects/:projectId/settings', async (req, res) => {
  try {
    const { defaultVideoModel, defaultImageModel, defaultAudioModel, defaultSpeechModel, defaultTextModel, budget } = req.body;

    const updates = {};
    if (defaultVideoModel !== undefined) updates.defaultVideoModel = defaultVideoModel;
    if (defaultImageModel !== undefined) updates.defaultImageModel = defaultImageModel;
    if (defaultAudioModel !== undefined) updates.defaultAudioModel = defaultAudioModel;
    if (defaultSpeechModel !== undefined) updates.defaultSpeechModel = defaultSpeechModel;
    if (defaultTextModel !== undefined) updates.defaultTextModel = defaultTextModel;
    if (budget !== undefined) updates.budget = parseFloat(budget);

    const project = await storage.updateProject(req.params.projectId, updates);
    res.json({
      success: true,
      message: 'Project settings saved successfully',
      project: {
        id: project.id,
        name: project.name,
        budget: project.budget,
        defaultModels: {
          video: project.defaultVideoModel || '',
          image: project.defaultImageModel || '',
          audio: project.defaultAudioModel || '',
          speech: project.defaultSpeechModel || '',
          text: project.defaultTextModel || '',
        },
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Settings ----
// Get settings
app.get('/api/settings', async (req, res) => {
  try {
    // Read .env file
    let envContent = '';
    try {
      envContent = fs.readFileSync('.env', 'utf-8');
    } catch {
      envContent = '';
    }

    const apiKeyMatch = envContent.match(/^OPENROUTER_API_KEY=(.*)$/m);
    const hasApiKey = !!apiKeyMatch && apiKeyMatch[1] && apiKeyMatch[1] !== 'your_openrouter_api_key_here';

    // Read default models from .env
    const defaultVideoMatch = envContent.match(/^DEFAULT_VIDEO_MODEL=(.*)$/m);
    const defaultImageMatch = envContent.match(/^DEFAULT_IMAGE_MODEL=(.*)$/m);
    const defaultAudioMatch = envContent.match(/^DEFAULT_AUDIO_MODEL=(.*)$/m);
    const defaultSpeechMatch = envContent.match(/^DEFAULT_SPEECH_MODEL=(.*)$/m);
    const defaultTextMatch = envContent.match(/^DEFAULT_TEXT_MODEL=(.*)$/m);

    res.json({
      provider: 'openrouter',
      hasApiKey,
      defaultModels: {
        video: defaultVideoMatch ? defaultVideoMatch[1].trim() : '',
        image: defaultImageMatch ? defaultImageMatch[1].trim() : '',
        audio: defaultAudioMatch ? defaultAudioMatch[1].trim() : '',
        speech: defaultSpeechMatch ? defaultSpeechMatch[1].trim() : '',
        text: defaultTextMatch ? defaultTextMatch[1].trim() : '',
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save API key
app.post('/api/settings/api-key', async (req, res) => {
  try {
    const { apiKey } = req.body;
    if (!apiKey) {
      return res.status(400).json({ error: 'API key is required' });
    }

    // Read existing .env
    let envContent = '';
    try {
      envContent = fs.readFileSync('.env', 'utf-8');
    } catch {
      envContent = '';
    }

    // Replace or add OPENROUTER_API_KEY
    if (envContent.includes('OPENROUTER_API_KEY=')) {
      envContent = envContent.replace(
        /^OPENROUTER_API_KEY=.*$/m,
        `OPENROUTER_API_KEY=${apiKey}`
      );
    } else {
      envContent += `\nOPENROUTER_API_KEY=${apiKey}`;
    }

    fs.writeFileSync('.env', envContent);

    res.json({ success: true, message: 'API key saved successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save default models
app.post('/api/settings/default-models', async (req, res) => {
  try {
    const { video, image, audio, speech, text } = req.body;

    // Read existing .env
    let envContent = '';
    try {
      envContent = fs.readFileSync('.env', 'utf-8');
    } catch {
      envContent = '';
    }

    // Helper to set or add a key
    const setEnvKey = (content, key, value) => {
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (content.includes(`${key}=`)) {
        return content.replace(regex, `${key}=${value}`);
      }
      return content ? content + `\n${key}=${value}` : `${key}=${value}`;
    };

    envContent = setEnvKey(envContent, 'DEFAULT_VIDEO_MODEL', video || '');
    envContent = setEnvKey(envContent, 'DEFAULT_IMAGE_MODEL', image || '');
    envContent = setEnvKey(envContent, 'DEFAULT_AUDIO_MODEL', audio || '');
    envContent = setEnvKey(envContent, 'DEFAULT_SPEECH_MODEL', speech || '');
    envContent = setEnvKey(envContent, 'DEFAULT_TEXT_MODEL', text || '');

    fs.writeFileSync('.env', envContent);

    res.json({ success: true, message: 'Default models saved successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chat / text generation - proxy to OpenRouter /chat/completions
app.post('/api/chat/completions', async (req, res) => {
  try {
    const { model, messages, temperature, max_tokens, stream } = req.body;

    // Read OpenRouter API key from .env
    let envContent = '';
    try {
      envContent = fs.readFileSync('.env', 'utf-8');
    } catch {
      envContent = '';
    }

    const apiKeyMatch = envContent.match(/^OPENROUTER_API_KEY=(.*)$/m);
    const apiKey = apiKeyMatch ? apiKeyMatch[1].trim() : '';

    if (!apiKey) {
      return res.status(400).json({ error: 'OpenRouter API key not configured' });
    }

    const response = await openrouter.fetchWithTimeout(`${config.openrouter.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'Video Harness',
      },
      body: JSON.stringify({
        model: model || 'openai/gpt-4o-mini',
        messages: messages || [],
        temperature: temperature !== undefined ? temperature : 0.7,
        max_tokens: max_tokens || 2048,
        stream: false,
      }),
    }, 120000);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`OpenRouter API error: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(config.server.port, config.server.host, () => {
  console.log(`Web server running at http://${config.server.host}:${config.server.port}`);
});
