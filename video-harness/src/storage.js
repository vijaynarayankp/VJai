import fs from 'fs/promises';
import path from 'path';
import { config } from './config.js';

/**
 * Storage manages the local filesystem layout for projects and assets.
 *
 * Layout:
 *   projects/
 *     <project-id>/
 *       project.json        // name, budget, createdAt, updatedAt
 *       assets/
 *         <asset-id>/
 *           asset.json      // prompt, model, cost, status, file paths
 *           output.mp4 / output.png / output.wav ...
 *       exports/
 *         final.mp4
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
   * Create a new project.
   */
  async createProject({ name, budget = config.limits.defaultProjectBudget }) {
    await this.init();
    const projectId = crypto.randomUUID();
    const projectDir = path.join(this.projectsDir, projectId);
    const assetsDir = path.join(projectDir, 'assets');
    const exportsDir = path.join(projectDir, 'exports');

    await fs.mkdir(assetsDir, { recursive: true });
    await fs.mkdir(exportsDir, { recursive: true });

    const project = {
      id: projectId,
      name,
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
   */
  projectDir(projectId) {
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
}

export const storage = new Storage();
