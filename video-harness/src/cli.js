#!/usr/bin/env node
import { program } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { config, storage, costTracker, openrouter } from './index.js';
import { VideoGenerationJob } from './jobs/video.js';
import { ImageGenerationJob } from './jobs/image.js';
import { AudioGenerationJob } from './jobs/audio.js';
import { jobQueue } from './queue.js';

program
  .name('harness')
  .description('AI video production harness powered by OpenRouter')
  .version('1.0.0');

// ---- Global: discover models ----
program
  .command('discover')
  .alias('models')
  .description('Discover available models from OpenRouter with pricing and categories')
  .option('--category <cat>', 'Filter by category: video, image, audio, music, text')
  .action(async (opts) => {
    try {
      const models = await openrouter.fetchModels(true);
      const filtered = opts.category
        ? models.filter((m) => m.category === opts.category)
        : models;

      console.log(chalk.bold.cyan(`\nOpenRouter Models (${filtered.length} found)\n`));
      for (const m of filtered) {
        const catColor = m.category === 'video' ? chalk.magenta :
                         m.category === 'image' ? chalk.green :
                         m.category === 'audio' || m.category === 'music' ? chalk.yellow :
                         chalk.gray;
        console.log(
          `  ${catColor.bold(m.category.padEnd(9))} ${chalk.bold(m.id)}`
        );
        console.log(`    ${chalk.gray(m.description || 'No description')}`);
        console.log(
          `    ${chalk.gray('Pricing:')} prompt \$${m.pricing.prompt}/1M, completion \$${m.pricing.completion}/1M | `
          + `Context: ${m.contextLength} | Caps: ${m.capabilities.join(', ')}`
        );
        console.log();
      }
    } catch (err) {
      console.error(chalk.red('Discovery failed:'), err.message);
      process.exit(1);
    }
  });

// ---- Project commands ----
program
  .command('project <name>')
  .description('Create a new project')
  .option('--budget <amount>', 'Project budget in USD', '50')
  .action(async (name, opts) => {
    try {
      const project = await storage.createProject({ name, budget: parseFloat(opts.budget) });
      console.log(chalk.green(`Project created: ${project.name}`));
      console.log(`  ID: ${project.id}`);
      console.log(`  Budget: $${project.budget}`);
    } catch (err) {
      console.error(chalk.red('Failed:'), err.message);
      process.exit(1);
    }
  });

program
  .command('projects')
  .description('List all projects')
  .action(async () => {
    try {
      const projects = await storage.listProjects();
      console.log(chalk.bold.cyan('\nProjects\n'));
      for (const p of projects) {
        const spend = await costTracker.getProjectSpend(p.id);
        const pct = p.budget > 0 ? ((spend.actual / p.budget) * 100).toFixed(1) : '0';
        console.log(
          `  ${chalk.bold(p.name)} [${p.id.slice(0, 8)}]`
        );
        console.log(
          `    Spend: $${spend.actual.toFixed(2)} / $${p.budget} (${pct}%) | Assets: ${spend.count}`
        );
      }
      console.log();
    } catch (err) {
      console.error(chalk.red('Failed:'), err.message);
    }
  });

// ---- Generate video ----
program
  .command('generate <prompt>')
  .description('Generate a video from a text prompt')
  .requiredOption('--project <id>', 'Project ID')
  .requiredOption('--model <id>', 'OpenRouter model ID (use `harness discover` to list)')
  .option('--duration <seconds>', 'Video duration in seconds', '10')
  .option('--aspect <ratio>', 'Aspect ratio (16:9, 9:16, 1:1)', '16:9')
  .option('--image <path>', 'Source image path for image->video')
  .option('--video <path>', 'Source video path for video->video')
  .option('--seed <number>', 'Seed for reproducibility')
  .action(async (prompt, opts) => {
    try {
      const job = new VideoGenerationJob({
        projectId: opts.project,
        prompt,
        model: opts.model,
        durationSeconds: parseInt(opts.duration, 10),
        aspectRatio: opts.aspect,
        sourceImagePath: opts.image,
        sourceVideoPath: opts.video,
        seed: opts.seed ? parseInt(opts.seed, 10) : null,
      });
      const result = await job.run();
      console.log(chalk.green('\nVideo generation complete!'));
      console.log(`  Job: ${result.jobId}`);
      console.log(`  Asset: ${result.assetId}`);
    } catch (err) {
      console.error(chalk.red('Generation failed:'), err.message);
      process.exit(1);
    }
  });

// ---- Generate image ----
program
  .command('image <prompt>')
  .description('Generate an image from a text prompt')
  .requiredOption('--project <id>', 'Project ID')
  .requiredOption('--model <id>', 'OpenRouter model ID')
  .option('--aspect <ratio>', 'Aspect ratio', '16:9')
  .option('--seed <number>', 'Seed')
  .action(async (prompt, opts) => {
    try {
      const job = new ImageGenerationJob({
        projectId: opts.project,
        prompt,
        model: opts.model,
        aspectRatio: opts.aspect,
        seed: opts.seed ? parseInt(opts.seed, 10) : null,
      });
      const result = await job.run();
      console.log(chalk.green('\nImage generation complete!'));
      console.log(`  Job: ${result.jobId}`);
      console.log(`  Asset: ${result.assetId}`);
    } catch (err) {
      console.error(chalk.red('Generation failed:'), err.message);
      process.exit(1);
    }
  });

// ---- Generate audio ----
program
  .command('audio <prompt>')
  .description('Generate audio (TTS, music, or SFX)')
  .requiredOption('--project <id>', 'Project ID')
  .requiredOption('--model <id>', 'OpenRouter model ID')
  .option('--mode <mode>', 'tts, music, or sfx', 'tts')
  .option('--duration <seconds>', 'Duration in seconds', '30')
  .option('--voice <name>', 'Voice name for TTS')
  .action(async (prompt, opts) => {
    try {
      const job = new AudioGenerationJob({
        projectId: opts.project,
        prompt,
        model: opts.model,
        mode: opts.mode,
        durationSeconds: parseInt(opts.duration, 10),
        voice: opts.voice,
      });
      const result = await job.run();
      console.log(chalk.green(`\n${opts.mode} generation complete!`));
      console.log(`  Job: ${result.jobId}`);
      console.log(`  Asset: ${result.assetId}`);
    } catch (err) {
      console.error(chalk.red('Generation failed:'), err.message);
      process.exit(1);
    }
  });

// ---- Budget / cost ----
program
  .command('budget <projectId>')
  .description('Show budget and spend for a project')
  .action(async (projectId) => {
    try {
      const project = await storage.getProject(projectId);
      const spend = await costTracker.getProjectSpend(projectId);
      const entries = await costTracker.getProjectEntries(projectId);
      const pct = project.budget > 0 ? ((spend.actual / project.budget) * 100).toFixed(1) : '0';

      console.log(chalk.bold.cyan(`\nBudget: ${project.name}`));
      console.log(`  ID: ${project.id}`);
      console.log(`  Budget: $${project.budget}`);
      console.log(`  Spent: $${spend.actual.toFixed(2)} (${pct}%)`);
      console.log(`  Projected: $${spend.projected.toFixed(2)}`);
      console.log(`  Generations: ${spend.count}`);
      console.log();

      if (entries.length > 0) {
        console.log(chalk.gray('Recent entries:'));
        for (const e of entries.slice(-5)) {
          console.log(
            `  ${e.timestamp.slice(0, 16)} | ${e.category.padEnd(7)} | `
            + `$${e.actualUsd?.toFixed(4) ?? e.estimatedUsd.toFixed(4)} | ${e.modelId}`
          );
        }
      }
      console.log();
    } catch (err) {
      console.error(chalk.red('Failed:'), err.message);
      process.exit(1);
    }
  });

// ---- Jobs ----
program
  .command('jobs')
  .description('List recent jobs')
  .action(() => {
    const jobs = jobQueue.list().slice(0, 10);
    console.log(chalk.bold.cyan('\nRecent Jobs\n'));
    for (const j of jobs) {
      const statusColor = j.status === 'completed' ? chalk.green :
                          j.status === 'failed' ? chalk.red :
                          chalk.yellow;
      console.log(
        `  ${j.id.slice(0, 8)} | ${j.type.padEnd(7)} | ${statusColor(j.status)} | ${j.model}`
      );
    }
    console.log();
  });

program.parse(process.argv);
