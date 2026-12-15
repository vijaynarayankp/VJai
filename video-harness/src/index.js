import { config, validateConfig } from './config.js';
import { storage } from './storage.js';
import { costTracker } from './cost.js';
import { openrouter } from './openrouter.js';
import { VideoGenerationJob } from './jobs/video.js';
import { ImageGenerationJob } from './jobs/image.js';
import { AudioGenerationJob } from './jobs/audio.js';
import { jobQueue } from './queue.js';

// Validate config on startup
const errors = validateConfig();
if (errors.length > 0) {
  console.error('Configuration errors:');
  errors.forEach((e) => console.error('  -', e));
  console.error('\nCopy .env.example to .env and set your OPENROUTER_API_KEY.');
  process.exit(1);
}

// Export for use by CLI and web
export {
  config,
  storage,
  costTracker,
  openrouter,
  jobQueue,
  VideoGenerationJob,
  ImageGenerationJob,
  AudioGenerationJob,
};
