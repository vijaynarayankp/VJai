import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { config } from './config.js';

/**
 * Storage manages the local filesystem layout for projects and assets.
 *
 * Layout:
 *   projects/
 *     <sanitized-project-name>[-uuid-suffix]/
 *       project.json        // id (UUID), name, folderName, budget, createdAt, updatedAt
 *       assets/
 *         <asset-id>/
 *           asset.json      // prompt, model, cost, status, file paths
 *           output.mp4 / output.png / output.wav ...
 *       exports/
 *         final.mp4
 *
 * projectId (UUID) is the canonical reference used in APIs and internal code.
 * folderName is the human-readable directory name on disk.
 */

export class Storage {
  constructor(projectsDir = config.paths.projectsDir) {
    this.projectsDir = projectsDir;
  }

  async init() {
    await fs.mkdir(this.projectsDir, { recursive: true });
    await fs.mkdir(config.paths.logsDir, { recursive: true });
  }

  /**
   * Convert a project name into a filesystem-safe folder name.
   * Example: "My Cool Film #1!" -> "my-cool-film-1"
   */
  sanitizeFolderName(name) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'project';
  }

  /**
   * Ensure a folder name is unique within projectsDir by appending a counter
   * if a directory with the same name already exists.
   */
  async uniqueFolderName(baseName) {
    let candidate = baseName;
    let counter = 1;
    while (true) {
      const fullPath = path.join(this.projectsDir, candidate);
      try {
        await fs.access(fullPath);
        candidate = `${baseName}-${counter}`;
        counter += 1;
      } catch {
        return candidate;
      }
    }
  }

  /**
   * Create a new project.
   * The on-disk folder uses a sanitized version of the project name (with collision
   * handling), while the canonical projectId remains a UUID for API/internal use.
   */
  async createProject({ name, budget = config.limits.defaultProjectBudget }) {
    await this.init();
    const projectId = crypto.randomUUID();
    const safeName = this.sanitizeFolderName(name);
    const folderName = await this.uniqueFolderName(safeName);
    const projectDir = path.join(this.projectsDir, folderName);
    const assetsDir = path.join(projectDir, 'assets');
    const exportsDir = path.join(projectDir, 'exports');

    await fs.mkdir(assetsDir, { recursive: true });
    await fs.mkdir(exportsDir, { recursive: true });

    const project = {
      id: projectId,
      name,
      folderName,
      budget,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await fs.writeFile(
      path.join(projectDir, 'project.json'),
      JSON.stringify(project, null, 2)
    );

    return project;
  }

  /**
   * List all projects.
   */
  async listProjects() {
    await this.init();
    const entries = await fs.readdir(this.projectsDir, { withFileTypes: true });
    const projects = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        try {
          const data = await fs.readFile(
            path.join(this.projectsDir, entry.name, 'project.json'),
            'utf-8'
          );
          projects.push(JSON.parse(data));
        } catch {
          // skip malformed project dirs
        }
      }
    }

    return projects.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }

  /**
   * Get a project by ID.
   */
  async getProject(projectId) {
    const data = await fs.readFile(
      path.join(this.projectsDir, projectId, 'project.json'),
      'utf-8'
    );
    return JSON.parse(data);
  }

  /**
   * Update project metadata.
   */
  async updateProject(projectId, updates) {
    const project = await this.getProject(projectId);
    Object.assign(project, updates, { updatedAt: new Date().toISOString() });
    await fs.writeFile(
      path.join(this.projectsDir, projectId, 'project.json'),
      JSON.stringify(project, null, 2)
    );
    return project;
  }

  /**
   * Get the project directory path.
   * Resolves projectId (UUID) to the on-disk folder name by scanning
   * project.json files. Falls back to treating projectId as a folder name
   * for backward compatibility with existing UUID-named folders.
   */
  projectDir(projectId) {
    // Backward compatibility: try UUID as folder name directly
    const directPath = path.join(this.projectsDir, projectId);
    try {
      fsSync.accessSync(directPath);
      return directPath;
    } catch {
      // Not a direct folder; scan for folder whose project.json has matching id
    }

    try {
      const entries = fsSync.readdirSync(this.projectsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          try {
            const data = JSON.parse(
              fsSync.readFileSync(
                path.join(this.projectsDir, entry.name, 'project.json'),
                'utf-8'
              )
            );
            if (data && data.id === projectId) {
              return path.join(this.projectsDir, entry.name);
            }
          } catch {
            // skip malformed project dirs
          }
        }
      }
    } catch {
      // projectsDir may not exist yet
    }

    // Fallback (should not normally be reached)
    return path.join(this.projectsDir, projectId);
  }

  /**
   * Save an asset (video/image/audio) to a project.
   * assetData includes: prompt, model, category, status, fileBuffer or filePath
   */
  async saveAsset(projectId, assetData) {
    const assetId = crypto.randomUUID();
    const assetDir = path.join(this.projectDir(projectId), 'assets', assetId);
    await fs.mkdir(assetDir, { recursive: true });

    // Get project name for unique asset naming
    let projectName = 'project';
    try {
      const project = await this.getProject(projectId);
      projectName = project.name.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
    } catch {
      // use default
    }

    // Count existing assets to generate unique number
    const existingAssets = await this.listAssets(projectId);
    const assetNumber = existingAssets.length + 1;
    const displayName = `${projectName}-${String(assetNumber).padStart(3, '0')}`;

    const asset = {
      id: assetId,
      projectId,
      displayName,
      ...assetData,
      createdAt: new Date().toISOString(),
      status: assetData.status || 'pending',
    };

    // If a file buffer was provided, write it
    if (assetData.fileBuffer) {
      const ext = assetData.extension || 'bin';
      const fileName = `output.${ext}`;
      await fs.writeFile(path.join(assetDir, fileName), assetData.fileBuffer);
      asset.filePath = path.join(assetDir, fileName);
      asset.fileName = fileName;
    }

    // If a source file path was provided, copy it
    if (assetData.sourceFilePath) {
      const ext = path.extname(assetData.sourceFilePath).slice(1) || 'bin';
      const fileName = `source.${ext}`;
      await fs.copyFile(assetData.sourceFilePath, path.join(assetDir, fileName));
      asset.sourceFilePath = path.join(assetDir, fileName);
    }

    await fs.writeFile(
      path.join(assetDir, 'asset.json'),
      JSON.stringify(asset, null, 2)
    );

    return asset;
  }

  /**
   * List assets for a project.
   */
  async listAssets(projectId) {
    const assetsDir = path.join(this.projectDir(projectId), 'assets');
    try {
      const entries = await fs.readdir(assetsDir, { withFileTypes: true });
      const assets = [];

      for (const entry of entries) {
        if (entry.isDirectory()) {
          try {
            const data = await fs.readFile(
              path.join(assetsDir, entry.name, 'asset.json'),
              'utf-8'
            );
            assets.push(JSON.parse(data));
          } catch {
            // skip malformed
          }
        }
      }

      return assets.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } catch {
      return [];
    }
  }

  /**
   * Get a single asset by ID within a project.
   */
  async getAsset(projectId, assetId) {
    const data = await fs.readFile(
      path.join(this.projectDir(projectId), 'assets', assetId, 'asset.json'),
      'utf-8'
    );
    return JSON.parse(data);
  }

  /**
   * Update asset status (e.g., pending -> completed -> failed).
   */
  async updateAsset(projectId, assetId, updates) {
    const asset = await this.getAsset(projectId, assetId);
    Object.assign(asset, updates, { updatedAt: new Date().toISOString() });
    await fs.writeFile(
      path.join(this.projectDir(projectId), 'assets', assetId, 'asset.json'),
      JSON.stringify(asset, null, 2)
    );
    return asset;
  }

  /**
   * Get the full path to an asset file.
   */
  async getAssetFilePath(projectId, assetId) {
    const asset = await this.getAsset(projectId, assetId);
    if (asset.filePath) {
      return path.resolve(asset.filePath);
    }
    // Fallback: look for any media file in the asset dir
    const assetDir = path.join(this.projectDir(projectId), 'assets', assetId);
    const files = await fs.readdir(assetDir);
    const mediaFile = files.find((f) =>
      /\.(mp4|mov|webm|png|jpg|jpeg|wav|mp3)$/i.test(f)
    );
    return mediaFile ? path.join(assetDir, mediaFile) : null;
  }

  /**
   * List export files for a project.
   */
  async listExports(projectId) {
    const exportsDir = path.join(this.projectDir(projectId), 'exports');
    try {
      return await fs.readdir(exportsDir);
    } catch {
      return [];
    }
  }

  /**
   * Delete a project and all its assets.
   */
  async deleteProject(projectId) {
    const projectDir = this.projectDir(projectId);
    await fs.rm(projectDir, { recursive: true, force: true });
    return { success: true };
  }

  /**
   * Rename a project.
   */
  async renameProject(projectId, name) {
    return this.updateProject(projectId, { name });
  }

  /**
   * Delete an asset and its files.
   */
  async deleteAsset(projectId, assetId) {
    const assetDir = path.join(this.projectDir(projectId), 'assets', assetId);
    await fs.rm(assetDir, { recursive: true, force: true });
    return { success: true };
  }

  /**
   * Rename an asset (updates the displayName field).
   */
  async renameAsset(projectId, assetId, name) {
    return this.updateAsset(projectId, assetId, { displayName: name });
  }

  /**
   * Toggle starred status on an asset.
   */
  async toggleStarAsset(projectId, assetId) {
    const asset = await this.getAsset(projectId, assetId);
    const starred = !asset.starred;
    return this.updateAsset(projectId, assetId, { starred });
  }

  /**
   * Add a comment to an asset.
   */
  async addComment(projectId, assetId, commentText) {
    const asset = await this.getAsset(projectId, assetId);
    const comments = asset.comments || [];
    const newComment = {
      id: crypto.randomUUID(),
      text: commentText,
      createdAt: new Date().toISOString(),
    };
    comments.push(newComment);
    return this.updateAsset(projectId, assetId, { comments });
  }

  /**
   * Get comments for an asset.
   */
  async getComments(projectId, assetId) {
    const asset = await this.getAsset(projectId, assetId);
    return asset.comments || [];
  }

  /**
   * Edit a comment on an asset.
   */
  async editComment(projectId, assetId, commentId, newText) {
    const asset = await this.getAsset(projectId, assetId);
    const comments = asset.comments || [];
    const commentIndex = comments.findIndex((c) => c.id === commentId);
    if (commentIndex === -1) {
      throw new Error('Comment not found');
    }
    comments[commentIndex].text = newText;
    comments[commentIndex].editedAt = new Date().toISOString();
    return this.updateAsset(projectId, assetId, { comments });
  }

  /**
   * Delete a comment from an asset.
   */
  async deleteComment(projectId, assetId, commentId) {
    const asset = await this.getAsset(projectId, assetId);
    const comments = (asset.comments || []).filter((c) => c.id !== commentId);
    return this.updateAsset(projectId, assetId, { comments });
  }

  // ============================================================
  // Global Settings (API key, default models)
  // ============================================================

  settingsPath() {
    return path.join(config.paths.logsDir, 'settings.json');
  }

  /**
   * Read .env file for environment defaults.
   */
  getEnvDefaults() {
    try {
      const envContent = fsSync.readFileSync(path.join(process.cwd(), '.env'), 'utf-8');
      const lines = envContent.split('\n');
      const env = {};
      for (const line of lines) {
        const match = line.match(/^([A-Z_]+)=(.*)$/);
        if (match) {
          env[match[1]] = match[2].trim();
        }
      }
      return {
        apiKey: env.OPENROUTER_API_KEY || '',
        defaultModels: {
          video: env.DEFAULT_VIDEO_MODEL || '',
          image: env.DEFAULT_IMAGE_MODEL || '',
          audio: env.DEFAULT_AUDIO_MODEL || '',
          speech: env.DEFAULT_SPEECH_MODEL || '',
          text: env.DEFAULT_TEXT_MODEL || '',
        }
      };
    } catch {
      return { apiKey: '', defaultModels: {} };
    }
  }

  /**
   * Get global settings (API key, default models).
   * Merges saved settings with .env defaults for any missing values.
   */
  async getSettings() {
    await this.init();
    try {
      const data = await fs.readFile(this.settingsPath(), 'utf-8');
      const settings = JSON.parse(data);
      const envDefaults = this.getEnvDefaults();

      // Merge .env defaults for any missing values
      if (!settings.apiKey && envDefaults.apiKey) settings.apiKey = envDefaults.apiKey;
      if (!settings.defaultModels) settings.defaultModels = {};
      if (!settings.defaultModels.video && envDefaults.defaultModels.video) settings.defaultModels.video = envDefaults.defaultModels.video;
      if (!settings.defaultModels.image && envDefaults.defaultModels.image) settings.defaultModels.image = envDefaults.defaultModels.image;
      if (!settings.defaultModels.audio && envDefaults.defaultModels.audio) settings.defaultModels.audio = envDefaults.defaultModels.audio;
      if (!settings.defaultModels.speech && envDefaults.defaultModels.speech) settings.defaultModels.speech = envDefaults.defaultModels.speech;
      if (!settings.defaultModels.text && envDefaults.defaultModels.text) settings.defaultModels.text = envDefaults.defaultModels.text;

      return settings;
    } catch {
      return this.getEnvDefaults();
    }
  }

  /**
   * Save the OpenRouter API key.
   */
  async saveApiKey(apiKey) {
    await this.init();
    const settings = await this.getSettings();
    settings.apiKey = apiKey;
    settings.updatedAt = new Date().toISOString();
    await fs.writeFile(this.settingsPath(), JSON.stringify(settings, null, 2));
    return { success: true };
  }

  /**
   * Save default models per category.
   */
  async saveDefaultModels(defaultModels) {
    await this.init();
    const settings = await this.getSettings();
    settings.defaultModels = defaultModels;
    settings.updatedAt = new Date().toISOString();
    await fs.writeFile(this.settingsPath(), JSON.stringify(settings, null, 2));
    return { success: true };
  }

  // ============================================================
  // Project Settings
  // ============================================================

  projectSettingsPath(projectId) {
    return path.join(this.projectDir(projectId), 'project.settings.json');
  }

  /**
   * Get project-level settings (default models per category, budget, etc.).
   */
  async getProjectSettings(projectId) {
    await this.init();
    try {
      const data = await fs.readFile(this.projectSettingsPath(projectId), 'utf-8');
      return JSON.parse(data);
    } catch {
      return {};
    }
  }

  /**
   * Save project-level settings.
   */
  async saveProjectSettings(projectId, settings) {
    await this.init();
    settings.updatedAt = new Date().toISOString();
    await fs.writeFile(this.projectSettingsPath(projectId), JSON.stringify(settings, null, 2));
    return { success: true };
  }
}

export const storage = new Storage();
