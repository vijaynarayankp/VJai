import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import fsPromises from 'fs/promises';
import multer from 'multer';
import { config, storage, costTracker, openrouter, jobQueue } from '../index.js';
import { VideoGenerationJob } from '../jobs/video.js';
import { ImageGenerationJob } from '../jobs/image.js';
import { AudioGenerationJob } from '../jobs/audio.js';

console.log('[server.js] config.paths:', JSON.stringify(config.paths));
console.log('[server.js] costTracker.getGlobalSpend type:', typeof costTracker.getGlobalSpend);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

const app = express();
app.use(express.json());

// ============================================================
// Global Costs endpoint (aggregated across all projects)
// ============================================================
// ============================================================
app.get('/api/costs/global', async (req, res) => {
  console.log('[Global Costs] REQUEST received');
  try {
    const logsDir = config.paths?.logsDir || './logs';
    const ledgerFile = path.join(logsDir, 'cost-ledger.json');
    console.log('[Global Costs] ledgerFile:', JSON.stringify(ledgerFile));

    let entries = [];
    try {
      const data = await fsPromises.readFile(ledgerFile, 'utf-8');
      console.log('[Global Costs] raw data length:', data.length);
      const ledger = JSON.parse(data);
      entries = ledger.entries || [];
      console.log('[Global Costs] entries count:', entries.length);
    } catch {
      entries = [];
    }

    let totalActual = 0;
    let totalProjected = 0;
    const projectBreakdown = {};

    for (const e of entries) {
      if (e.type === 'projection') {
        totalProjected += e.estimatedUsd || 0;
        if (!projectBreakdown[e.projectId]) {
          projectBreakdown[e.projectId] = { projected: 0, actual: 0, count: 0 };
        }
        projectBreakdown[e.projectId].projected += e.estimatedUsd || 0;
      } else if (e.type === 'actual') {
        totalActual += e.actualUsd || 0;
        if (!projectBreakdown[e.projectId]) {
          projectBreakdown[e.projectId] = { projected: 0, actual: 0, count: 0 };
        }
        projectBreakdown[e.projectId].actual += e.actualUsd || 0;
        projectBreakdown[e.projectId].count += 1;
      }
    }

    console.log('[Global Costs] final result:', {
      totalActual,
      totalProjected,
      totalCount: entries.length,
      projectCount: Object.keys(projectBreakdown).length,
    });

    res.json({
      totalActual: Math.round(totalActual * 100) / 100,
      totalProjected: Math.round(totalProjected * 100) / 100,
      totalCount: entries.length,
      projectBreakdown,
    });
  } catch (err) {
    console.error('[Global Costs] Error:', err.message);
    console.error('[Global Costs] Stack:', err.stack);
    res.status(500).json({ error: err.message });
  }
});

app.use(express.static(publicDir, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.js') || filePath.endsWith('.html') || filePath.endsWith('.css')) {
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
 */
function resolveInputReferences(prompt, inputs = {}) {
  let resolved = prompt;
  const refRegex = /@input(\d+)/g;
  resolved = resolved.replace(refRegex, (match, index) => {
    const inputKey = `input${index}`;
    const input = inputs[inputKey];
    if (!input) return match;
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

// ---- API: Debug models ----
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
    const projectsWithSpend = await Promise.all(
      projects.map(async (p) => {
        const spend = await costTracker.getProjectSpend(p.id);
        return { ...p, ...spend };
      })
    );
    res.json(projectsWithSpend);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const { name, budget } = req.body;
    const project = await storage.createProject({ name, budget });
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/projects/:id', async (req, res) => {
  try {
    const project = await storage.getProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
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

app.post('/api/upload/:projectId', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const filePath = req.file.path;
    const originalName = req.file.originalname;
    const asset = await storage.saveAsset(req.params.id, {
      type: 'upload',
      prompt: originalName,
      filePath,
      fileName: originalName,
    });
    res.json(asset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Generate ----
app.post('/api/generate/video', async (req, res) => {
  try {
    const { projectId, prompt, model, durationSeconds, aspectRatio, imagePath, videoPath, seed, inputs } = req.body;
    const resolvedPrompt = resolveInputReferences(prompt, inputs || {});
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

    job.run().then((result) => {
      console.log(`Image job ${job.jobId} completed:`, result);
    }).catch((err) => {
      console.error(`Image job ${job.jobId} failed:`, err.message);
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
      projectId, prompt: resolvedPrompt, model,
      mode: mode || 'tts',
      durationSeconds: durationSeconds || 30,
      voice,
    });

    job.run().then((result) => {
      console.log(`Audio job ${job.jobId} completed:`, result);
    }).catch((err) => {
      console.error(`Audio job ${job.jobId} failed:`, err.message);
    });

    res.json({ jobId: job.jobId, status: 'queued' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Jobs ----
app.get('/api/jobs', (req, res) => {
  const jobs = jobQueue.list();
  res.json(jobs);
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobQueue.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// ---- API: Costs ----
app.get('/api/costs/:projectId', async (req, res) => {
  console.log('[Costs/:id] REQUEST for projectId:', req.params.projectId);
  try {
    const logsDir = config.paths?.logsDir || './logs';
    const ledgerFile = path.join(logsDir, 'cost-ledger.json');
    console.log('[Costs/:id] ledgerFile:', JSON.stringify(ledgerFile));

    let entries = [];
    try {
      const data = await fsPromises.readFile(ledgerFile, 'utf-8');
      const ledger = JSON.parse(data);
      entries = ledger.entries || [];
      console.log('[Costs/:id] entries count:', entries.length);
    } catch {
      entries = [];
    }

    const projectEntries = entries.filter((e) => e.projectId === req.params.projectId);

    let totalActual = 0;
    let totalProjected = 0;
    let count = 0;
    for (const e of projectEntries) {
      if (e.type === 'actual') {
        totalActual += e.actualUsd || 0;
        count += 1;
      } else if (e.type === 'projection') {
        totalProjected += e.estimatedUsd || 0;
      }
    }

    const project = await storage.getProject(req.params.projectId);

    console.log('[Costs/:id] final:', { totalActual, totalProjected, count: projectEntries.length });

    res.json({
      spend: {
        projected: Math.round(totalProjected * 100) / 100,
        actual: Math.round(totalActual * 100) / 100,
        count,
        budget: project?.budget ?? 0,
      },
      entries: projectEntries,
    });
  } catch (err) {
    console.error('[Costs/:id] Error:', err.message);
    console.error('[Costs/:id] Stack:', err.stack);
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

// ---- API: Test simple route ----
app.get('/api/test-simple', (req, res) => {
  res.json({ ok: true, message: 'simple route works' });
});

// ---- API: Asset file download ----
app.get('/api/projects/:projectId/assets/:assetId/file', async (req, res) => {
  try {
    const filePath = await storage.getAssetFilePath(req.params.projectId, req.params.assetId);
    if (!filePath) return res.status(404).json({ error: 'File not found' });

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': 'video/webm',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.aac': 'audio/aac',
      '.ogg': 'audio/ogg',
    };
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(filePath);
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

// ---- API: Project settings ----
app.get('/api/projects/:projectId/settings', async (req, res) => {
  try {
    const settings = await storage.getProjectSettings(req.params.projectId);
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/projects/:projectId/settings', async (req, res) => {
  try {
    const { defaultVideoModel, defaultImageModel, defaultAudioModel, defaultSpeechModel, budget } = req.body;
    const defaultModels = { video: defaultVideoModel, image: defaultImageModel, audio: defaultAudioModel, speech: defaultSpeechModel };
    await storage.saveProjectSettings(req.params.projectId, { defaultModels, budget });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Settings ----
app.get('/api/settings', async (req, res) => {
  try {
    const settings = await storage.getSettings();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings/api-key', async (req, res) => {
  try {
    const { apiKey } = req.body;
    await storage.saveApiKey(apiKey);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings/default-models', async (req, res) => {
  try {
    const { video, image, audio, speech, text } = req.body;
    await storage.saveDefaultModels({ video, image, audio, speech, text });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- API: Chat completions proxy ----
app.post('/api/chat/completions', async (req, res) => {
  try {
    const { model, messages, temperature, max_tokens, stream } = req.body;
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