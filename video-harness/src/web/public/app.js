const API = '/api';

const app = {
  state: {
    models: [],
    projects: [],
    selectedModelCategory: '',
    // Input references per tab: { video: { input1: {...}, input2: {...} }, ... }
    inputs: { video: {}, image: {}, audio: {} },
    // Uploaded files per tab: { video: { video1: {...} }, image: { image1: {...} } }
    uploads: { video: {}, image: {} },
    // Chat conversation history for context/memory
    chatHistory: [],
  },

  async init() {
    try {
      this.setupNavigation();
      await this.checkApiStatus();
      await this.loadModels();
      await this.loadDashboard();
      await this.loadProjects();
      this.populateProjectDropdowns();
      this.setupModelFilter();
      this.setupUploadListeners();
      this.showSection('dashboard');
    } catch (err) {
      console.error('App init failed:', err);
      try { this.showSection('dashboard'); } catch (e) {}
    }
  },

  setupNavigation() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const section = btn.dataset.section;
        this.showSection(section);
      });
    });

    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        document.querySelectorAll('.gen-form').forEach((f) => f.classList.add('hidden'));
        const form = document.getElementById(`form-${tab.dataset.tab}`);
        if (form) form.classList.remove('hidden');
      });
    });
  },

  async showSection(sectionId) {
    document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
    const section = document.getElementById(`section-${sectionId}`);
    if (section) section.classList.add('active');
    const btn = document.querySelector(`[data-section="${sectionId}"]`);
    if (btn) btn.classList.add('active');

    if (sectionId === 'discover') this.loadModels();
    if (sectionId === 'projects') this.loadProjects();
    if (sectionId === 'generate') {
      await this.loadProjects();
      this.populateProjectDropdowns();
      await this.updateModelInfoInGenerate('', { video: '', image: '', audio: '', speech: '' });
    }
    if (sectionId === 'costs') {
      await this.loadCostProjects();
      await this.loadGlobalCosts();
    }
    if (sectionId === 'dashboard') this.loadDashboard();
    if (sectionId === 'settings') this.loadSettings();
  },

  async checkApiStatus() {
    try {
      const res = await fetch(`${API}/models`);
      const dot = document.querySelector('#apiStatus .status-dot');
      const text = document.getElementById('apiStatusText');
      if (res.ok) {
        dot.classList.add('online');
        text.textContent = 'Online — OpenRouter connected';
      } else {
        dot.classList.remove('online');
        text.textContent = 'OpenRouter error';
      }
    } catch {
      const dot = document.querySelector('#apiStatus .status-dot');
      const text = document.getElementById('apiStatusText');
      dot.classList.remove('online');
      text.textContent = 'Offline — check backend';
    }
  },

  async loadModels() {
    const grid = document.getElementById('modelsGrid');
    if (!grid) return;
    grid.innerHTML = '<div class="loading">Loading models from OpenRouter...</div>';

    try {
      const category = this.state.selectedModelCategory ? `?category=${this.state.selectedModelCategory}` : '';
      const res = await fetch(`${API}/models${category}`);
      this.state.models = await res.json();
      this.renderModels(this.state.models);
    } catch (err) {
      grid.innerHTML = `<div class="loading" style="color:#f43f5e">Failed to load models: ${err.message}</div>`;
    }
  },

  setupModelFilter() {
    const select = document.getElementById('modelCategoryFilter');
    if (!select) return;
    select.addEventListener('change', (e) => {
      this.state.selectedModelCategory = e.target.value;
      this.loadModels();
    });
  },

  setupUploadListeners() {
    // Uploads are triggered via button click in HTML, not file input change
  },

  renderModels(models) {
    const grid = document.getElementById('modelsGrid');
    if (!grid) return;
    if (models.length === 0) {
      grid.innerHTML = '<div class="loading">No models found in this category.</div>';
      return;
    }

    grid.innerHTML = models.map((m) => `
      <div class="model-card" onclick="app.selectModel('${m.id.replace(/'/g, "\\'")}', '${m.category}')">
        <div class="model-category ${m.category}">${m.category}</div>
        <div class="model-id">${m.id}</div>
        <div class="model-description">${m.description || 'No description available'}</div>
        <div class="model-meta">
          <span>Prompt: $${m.pricing.prompt}/1M</span>
          <span>Completion: $${m.pricing.completion}/1M</span>
          <span>Context: ${m.contextLength || '—'}</span>
          <span>Caps: ${m.capabilities.join(', ')}</span>
        </div>
      </div>
    `).join('');
  },

  selectModel(modelId, category, event) {
    document.querySelectorAll('.model-card').forEach((c) => c.classList.remove('selected'));
    if (event && event.currentTarget) event.currentTarget.classList.add('selected');

    const modelSelects = [
      document.getElementById('genVideoModel'),
      document.getElementById('genImageModel'),
      document.getElementById('genAudioModel'),
    ];
    modelSelects.forEach((sel) => {
      if (!sel) return;
      const existing = Array.from(sel.options).find((o) => o.value === modelId);
      if (!existing) {
        const opt = document.createElement('option');
        opt.value = modelId;
        opt.textContent = `${modelId} (${category})`;
        sel.appendChild(opt);
      }
      sel.value = modelId;
    });

    this.showSection('generate');
  },

  async testManualModel() {
    const input = document.getElementById('manualModelId');
    const resultDiv = document.getElementById('manualModelResult');
    const modelId = input.value.trim();
    if (!modelId) return;

    try {
      const res = await fetch(`${API}/models`);
      const models = await res.json();
      const model = models.find((m) => m.id === modelId);

      if (model) {
        resultDiv.innerHTML = `
          <div style="color:#22c55e; margin-top:0.5rem;">
            <strong>✓ Model found:</strong> ${model.id}<br>
            <strong>Category:</strong> ${model.category}<br>
            <strong>Capabilities:</strong> ${model.capabilities.join(', ')}<br>
            <strong>Pricing:</strong> Prompt \$${model.pricing.prompt}/1M, Completion \$${model.pricing.completion}/1M
          </div>
        `;
      } else {
        resultDiv.innerHTML = `
          <div style="color:#f43f5e; margin-top:0.5rem;">
            <strong>✗ Model not found in OpenRouter catalog:</strong> ${modelId}<br>
            You can still try using it in the Generate forms - OpenRouter may accept it.
          </div>
        `;
      }
    } catch (err) {
      resultDiv.innerHTML = `<div style="color:#f43f5e; margin-top:0.5rem;">Error checking model: ${err.message}</div>`;
    }
  },

  async refreshModels() {
    await this.loadModels();
  },

  async loadDashboard() {
    try {
      const [projectsRes] = await Promise.all([
        fetch(`${API}/projects`),
      ]);
      const projects = await projectsRes.json();

      // Debug: log projects to see if spend data is present
      console.log('Dashboard projects:', projects);

      const totalSpend = projects.reduce((sum, p) => sum + (p.actual || 0), 0);
      const totalAssets = projects.reduce((sum, p) => sum + (p.count || 0), 0);

      const elProjects = document.getElementById('statProjects');
      const elSpend = document.getElementById('statSpend');
      const elAssets = document.getElementById('statAssets');
      if (elProjects) elProjects.textContent = projects.length;
      if (elSpend) elSpend.textContent = `$${totalSpend.toFixed(2)}`;
      if (elAssets) elAssets.textContent = totalAssets;
    } catch (err) {
      console.error('Dashboard load failed:', err);
    }
  },

  async loadProjects() {
    try {
      const res = await fetch(`${API}/projects`);
      this.state.projects = await res.json();
      const list = document.getElementById('projectsList');

      if (!list) return;
      if (this.state.projects.length === 0) {
        list.innerHTML = '<div class="loading">No projects yet.</div>';
        return;
      }

      list.innerHTML = this.state.projects.map((p) => {
        const pct = p.budget > 0 ? (((p.actual || 0) / p.budget) * 100).toFixed(1) : '0';
        return `
          <div class="project-item" style="display:flex; align-items:center; justify-content:space-between; gap:1rem; padding:0.75rem 1rem; border-bottom:1px solid #334155;">
            <div onclick="app.showProjectDetail('${p.id}')" style="flex:1; cursor:pointer; overflow:hidden;">
              <h4 style="margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${p.name}</h4>
              <div style="font-size:0.8rem;color:#94a3b8">${p.id.slice(0, 8)}</div>
            </div>
            <div class="project-meta" style="text-align:right; min-width:160px;">
              <div class="budget" style="font-size:0.85rem;">$${(p.actual || 0).toFixed(2)} / $${p.budget}</div>
              <div style="font-size:0.8rem;color:#94a3b8">${pct}% used</div>
              <div style="font-size:0.8rem;color:#94a3b8">${p.count || 0} assets</div>
            </div>
            <div class="menu-wrapper">
              <button class="menu-btn" onclick="event.stopPropagation(); app.toggleProjectMenu('${p.id}', this)">⋮</button>
              <div class="menu-dropdown" id="proj-menu-${p.id}" style="display:none;">
                <button class="" onclick="app.closeProjectMenu('${p.id}'); app.renameProjectPrompt('${p.id}', '${p.name.replace(/'/g, "\\'")}')">Rename</button>
                <div class="menu-divider"></div>
                <button class="menu-danger" onclick="app.closeProjectMenu('${p.id}'); app.deleteProjectConfirm('${p.id}')">Delete Project</button>
              </div>
            </div>
          </div>
        `;
      }).join('');
      this.populateProjectDropdowns();
    } catch (err) {
      const list = document.getElementById('projectsList');
      if (list) list.innerHTML = `<div class="loading" style="color:#f43f5e">Error: ${err.message}</div>`;
    }
  },

  async createProject() {
    const nameInput = document.getElementById('newProjectName');
    const budgetInput = document.getElementById('newProjectBudget');
    if (!nameInput || !budgetInput) return;
    const name = nameInput.value.trim();
    const budget = parseFloat(budgetInput.value || 50);
    if (!name) return alert('Please enter a project name');

    try {
      const res = await fetch(`${API}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, budget }),
      });
      const project = await res.json();
      this.loadProjects();
      this.populateProjectDropdowns();
      nameInput.value = '';
      alert(`Project "${project.name}" created!`);
    } catch (err) {
      alert('Failed to create project: ' + err.message);
    }
  },

  /**
   * Show project detail view when clicking a project item.
   */
  async showProjectDetail(projectId) {
    try {
      const [projectRes, assetsRes, settingsRes] = await Promise.all([
        fetch(`${API}/projects/${projectId}`),
        fetch(`${API}/projects/${projectId}/assets`),
        fetch(`${API}/projects/${projectId}/settings`),
      ]);
      const project = await projectRes.json();
      const assets = await assetsRes.json();
      const projectSettings = await settingsRes.json();

      // Fetch global defaults for comparison
      const globalRes = await fetch(`${API}/settings`);
      const globalSettings = await globalRes.json();

      // Compute spend from project (enriched with actual)
      const spendActual = project.actual || 0;

      // Update header
      document.getElementById('detailProjectName').textContent = project.name;

      // Update stats
      const pct = project.budget > 0 ? ((spendActual / project.budget) * 100).toFixed(1) : '0';
      document.getElementById('detailAssetCount').textContent = assets.length;
      document.getElementById('detailSpent').textContent = `$${spendActual.toFixed(2)}`;
      document.getElementById('detailBudget').textContent = `$${project.budget}`;
      document.getElementById('detailRemaining').textContent = `$${(project.budget - spendActual).toFixed(2)}`;

      // Render assets
      const assetsList = document.getElementById('detailAssetsList');
      if (assets.length === 0) {
        assetsList.innerHTML = `
          <div style="padding: 2rem; text-align: center; color: #94a3b8;">
            <div style="font-size: 3rem; margin-bottom: 1rem;">📭</div>
            <div>This project is empty.</div>
            <div style="font-size: 0.9rem; margin-top: 0.5rem;">Generate your first asset from the Generate tab.</div>
          </div>
        `;
      } else {
        assetsList.innerHTML = assets.map((a) => {
          const isImage = a.type === 'image' || a.category === 'image';
          const isVideo = a.type === 'video' || a.category === 'video';
          const isAudio = a.type === 'audio' || a.category === 'audio';
          const fileUrl = `${API}/projects/${projectId}/assets/${a.id}/file`;
          const isStarred = a.starred ? 'starred' : '';
          const starIcon = a.starred ? '★' : '☆';
          const displayName = a.displayName || a.prompt?.slice(0, 30) || 'Untitled';

          let mediaHtml = '';
          if (isImage) {
            mediaHtml = `
              <img src="${fileUrl}" alt="${displayName}" 
                   style="max-width: 220px; max-height: 160px; border-radius: 6px; border: 1px solid #334155; margin-top: 0.5rem;"
                   onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
              <div style="color:#94a3b8; font-size:0.8rem; margin-top:0.25rem; display:none;">Preview unavailable</div>
            `;
          } else if (isVideo) {
            mediaHtml = `
              <video src="${fileUrl}" controls 
                     style="max-width: 220px; max-height: 160px; border-radius: 6px; border: 1px solid #334155; margin-top: 0.5rem;"
                     onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
                Video preview unavailable
              </video>
              <div style="color:#94a3b8; font-size:0.8rem; margin-top:0.25rem; display:none;">Preview unavailable</div>
            `;
          } else if (isAudio) {
            mediaHtml = `
              <audio controls 
                     style="width: 220px; margin-top: 0.5rem;"
                     onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
                <source src="${fileUrl}" type="audio/mpeg">
                Audio preview unavailable
              </audio>
              <div style="color:#94a3b8; font-size:0.8rem; margin-top:0.25rem; display:none;">Preview unavailable</div>
            `;
          }

          // Comments HTML - each comment has edit/delete options
          const comments = a.comments || [];
          const commentsHtml = comments.length > 0 ? `
            <div class="comments-section">
              <div style="font-size:0.8rem; color:#94a3b8; margin-bottom:0.75rem;">💬 Comments</div>
              ${comments.map((c, ci) => `
                <div class="comment-item" style="position:relative;">
                  <div class="comment-meta">${new Date(c.createdAt).toLocaleString()}</div>
                  <div class="comment-text">${c.text}</div>
                  <div class="comment-actions" style="margin-top:0.25rem; font-size:0.75rem;">
                    <button class="btn-link-sm" onclick="event.stopPropagation(); app.editCommentPrompt('${projectId}', '${a.id}', '${c.id}', '${c.text.replace(/'/g, "\\'")}')" style="color:#38bdf8;">Edit</button>
                    <span style="color:#64748b; margin:0 0.5rem;">|</span>
                    <button class="btn-link-sm btn-danger-sm" onclick="event.stopPropagation(); app.deleteCommentConfirm('${projectId}', '${a.id}', '${c.id}')" style="color:#f87171;">Delete</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : '';

          return `
            <div class="asset-item" style="display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; padding:0.875rem 1rem; border-bottom:1px solid #334155;">
              <!-- Left: Media + Info -->
              <div style="flex:1; min-width:0; display:flex; gap:1rem; align-items:flex-start;">
                <div style="flex-shrink:0; margin-top:0.25rem;">
                  ${mediaHtml}
                </div>
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.375rem;">
                    <h4 style="margin:0; font-size:0.95rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${displayName}</h4>
                    ${isStarred ? '<span class="star-badge">★</span>' : ''}
                    <button class="star-btn ${isStarred}" onclick="event.stopPropagation(); app.toggleAssetStar('${projectId}', '${a.id}', this)">${starIcon}</button>
                  </div>
                  <p style="margin:0 0 0.5rem 0; font-size:0.85rem; color:#cbd5e1; line-height:1.4;">${a.prompt?.slice(0, 100) || 'No prompt'} ${a.model ? `<span style="color:#94a3b8">· ${a.model}</span>` : ''}</p>
                </div>
              </div>

              <!-- Right: Actions (Download + Menu) -->
              <div style="display:flex; flex-direction:column; gap:0.75rem; align-items:flex-end; min-width:150px;">
                <button class="btn btn-outline btn-sm" onclick="window.open('${fileUrl}', '_blank')" style="padding:0.375rem 0.875rem; font-size:0.85rem; white-space:nowrap;">Download</button>
                <div class="menu-wrapper" style="margin-left:0.25rem;">
                  <button class="menu-btn" onclick="event.stopPropagation(); app.toggleAssetMenu('${a.id}', this)">⋮</button>
                  <div class="menu-dropdown" id="asset-menu-${a.id}" style="display:none;">
                    <button class="" onclick="app.closeAssetMenu('${a.id}'); app.renameAssetPrompt('${projectId}', '${a.id}', '${a.displayName || ''}')">Rename</button>
                    <button class="" onclick="app.closeAssetMenu('${a.id}'); app.addCommentPrompt('${projectId}', '${a.id}')">Add Comment</button>
                    ${comments.length > 0 ? `<button class="" onclick="app.closeAssetMenu('${a.id}'); app.showComments('${a.id}')">View Comments</button>` : ''}
                    <div class="menu-divider"></div>
                    <button class="menu-danger" onclick="app.closeAssetMenu('${a.id}'); app.deleteAssetConfirm('${projectId}', '${a.id}')">Delete</button>
                  </div>
                </div>
              </div>

              <!-- Comments section (full width below) -->
              ${commentsHtml}
            </div>
          `;
        }).join('');
      }

      // Render project settings section
      const defaultModels = projectSettings.defaultModels || {};
      const globalDefaultModels = globalSettings.defaultModels || {};
      
      const settingsHtml = `
        <div class="settings-card">
          <h2>📋 Project Settings</h2>
          
          <div class="form-row">
            <label>Project Budget</label>
            <input type="number" id="projBudget" value="${project.budget || 50}" step="0.01">
            <span class="settings-hint">Set the budget limit for this project. Current spend: $${spendActual.toFixed(2)}</span>
          </div>
          
          <div class="form-row">
            <label style="display:block; margin-bottom:0.5rem;">Default Models (Project Level)</label>
            <p class="settings-hint">These defaults override the global defaults for this project only.</p>
            
            <div class="form-row">
              <label for="projDefaultVideo">Video Model</label>
              <div class="model-search-wrapper">
                <input type="text" id="projDefaultVideoSearch" placeholder="Search video models..." class="model-search-input">
                <select id="projDefaultVideo"><option value="">Select model</option></select>
              </div>
            </div>
            
            <div class="form-row">
              <label for="projDefaultImage">Image Model</label>
              <div class="model-search-wrapper">
                <input type="text" id="projDefaultImageSearch" placeholder="Search image models..." class="model-search-input">
                <select id="projDefaultImage"><option value="">Select model</option></select>
              </div>
            </div>
            
            <div class="form-row">
              <label for="projDefaultAudio">Audio Model</label>
              <div class="model-search-wrapper">
                <input type="text" id="projDefaultAudioSearch" placeholder="Search audio models..." class="model-search-input">
                <select id="projDefaultAudio"><option value="">Select model</option></select>
              </div>
            </div>
            
            <div class="form-row">
              <label for="projDefaultSpeech">Speech Model</label>
              <div class="model-search-wrapper">
                <input type="text" id="projDefaultSpeechSearch" placeholder="Search speech models..." class="model-search-input">
                <select id="projDefaultSpeech"><option value="">Select model</option></select>
              </div>
            </div>
            
            <button class="btn btn-primary" onclick="app.saveProjectSettings('${projectId}')">Save Project Settings</button>
            <div id="projSettingsStatus" class="settings-status"></div>
          </div>
          
          <div class="form-row" style="margin-top: 1rem;">
            <label style="display:block; font-weight:600; color:#f1f5f9;">Global Defaults (for reference)</label>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:1rem; margin-top:0.5rem;">
              <div style="background:#0f172a; padding:0.75rem; border-radius:6px; border:1px solid #334155;">
                <div style="font-size:0.75rem; color:#94a3b8;">Video</div>
                <div style="font-size:0.85rem; color:#cbd5e1;">${globalDefaultModels.video || '(not set)'}</div>
              </div>
              <div style="background:#0f172a; padding:0.75rem; border-radius:6px; border:1px solid #334155;">
                <div style="font-size:0.75rem; color:#94a3b8;">Image</div>
                <div style="font-size:0.85rem; color:#cbd5e1;">${globalDefaultModels.image || '(not set)'}</div>
              </div>
              <div style="background:#0f172a; padding:0.75rem; border-radius:6px; border:1px solid #334155;">
                <div style="font-size:0.75rem; color:#94a3b8;">Audio</div>
                <div style="font-size:0.85rem; color:#cbd5e1;">${globalDefaultModels.audio || '(not set)'}</div>
              </div>
              <div style="background:#0f172a; padding:0.75rem; border-radius:6px; border:1px solid #334155;">
                <div style="font-size:0.75rem; color:#94a3b8;">Speech</div>
                <div style="font-size:0.85rem; color:#cbd5e1;">${globalDefaultModels.speech || '(not set)'}</div>
              </div>
            </div>
          </div>
        </div>
      `;

      assetsList.innerHTML += settingsHtml;

      // Populate model dropdowns for project settings
      await this.populateProjectSettingsModelDropdowns();

      // Populate model dropdowns for project settings
      await this.populateProjectSettingsModelDropdowns();

      // Show project-level model info in generate forms
      this.updateModelInfoInGenerate(projectId, projectSettings.defaultModels);

      // Hide project list, show detail
      document.getElementById('projectsList').classList.add('hidden');
      document.getElementById('projectDetail').classList.remove('hidden');
    } catch (err) {
      alert('Failed to load project details: ' + err.message);
    }
  },

  /**
   * Update model info display in generate forms showing which model will be used.
   */
  async updateModelInfoInGenerate(projectId, projectDefaultModels) {
    try {
      // Fetch global defaults
      const res = await fetch(`${API}/settings`);
      const globalSettings = await res.json();
      const globalModels = globalSettings.defaultModels || {};

      const categoryMap = {
        video: 'video',
        image: 'image',
        audio: 'audio',
        speech: 'speech',
      };

      for (const [tabKey, category] of Object.entries(categoryMap)) {
        const selectEl = document.getElementById(`gen${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}Model`);
        const infoEl = document.getElementById(`gen${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelInfo`);
        const sourceEl = document.getElementById(`gen${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelSource`);
        const valueEl = document.getElementById(`gen${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}SelectedModel`);

        if (!selectEl || !infoEl || !sourceEl || !valueEl) continue;

        const projectModel = projectDefaultModels && projectDefaultModels[category] || '';
        const globalModel = globalModels[category] || '';

        // Determine which model will actually be used
        let modelToUse = '';
        let sourceText = '';

        const selectedValue = selectEl.value;

        if (selectedValue) {
          // User has selected something explicitly - use it
          modelToUse = selectedValue;
          sourceText = 'Selected manually';
        } else if (projectDefaultModels && projectDefaultModels[category]) {
          // Project-level default exists - use it
          modelToUse = projectDefaultModels[category];
          sourceText = 'Project default';
        } else if (globalModels[category]) {
          // Global default exists
          modelToUse = globalModels[category];
          sourceText = 'Global default';
        }

        // If no selection yet and we have a default, prefill the dropdown
        if (!selectedValue && modelToUse) {
          selectEl.value = modelToUse;
        }

        // Update display
        valueEl.textContent = modelToUse || 'No model set';
        valueEl.className = 'model-info-value ' + (projectDefaultModels && projectDefaultModels[category] ? 'project' : globalModels[category] ? 'global' : '');
        sourceEl.textContent = sourceText;

        // Show info box only if we have info to show
        infoEl.style.display = modelToUse ? 'block' : 'none';
      }
    } catch (err) {
      console.error('Failed to update model info:', err);
    }
  },

  /**
   * Hide project detail view and return to project list.
   */
  hideProjectDetail() {
    document.getElementById('projectDetail').classList.add('hidden');
    document.getElementById('projectsList').classList.remove('hidden');
  },

  // ---- Project menu handlers ----
  toggleProjectMenu(projectId, btn) {
    const menu = document.getElementById(`proj-menu-${projectId}`);
    const isOpen = menu.style.display === 'block';
    // Close all menus first
    document.querySelectorAll('.menu-dropdown').forEach((m) => (m.style.display = 'none'));
    if (!isOpen) {
      menu.style.display = 'block';
    }
  },

  closeProjectMenu(projectId) {
    document.getElementById(`proj-menu-${projectId}`).style.display = 'none';
  },

  async renameProjectPrompt(projectId, currentName) {
    const newName = prompt('Enter new project name:', currentName);
    if (!newName || newName === currentName) return;
    try {
      await fetch(`${API}/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName }),
      });
      this.loadProjects();
    } catch (err) {
      alert('Failed to rename project: ' + err.message);
    }
  },

  async deleteProjectConfirm(projectId) {
    if (!confirm('Are you sure you want to delete this project? All assets will be lost.')) return;
    try {
      await fetch(`${API}/projects/${projectId}`, { method: 'DELETE' });
      this.loadProjects();
      this.hideProjectDetail();
    } catch (err) {
      alert('Failed to delete project: ' + err.message);
    }
  },

  // ---- Asset menu handlers ----
  toggleAssetMenu(assetId, btn) {
    const menu = document.getElementById(`asset-menu-${assetId}`);
    const isOpen = menu.style.display === 'block';
    // Close all menus first
    document.querySelectorAll('.menu-dropdown').forEach((m) => (m.style.display = 'none'));
    if (!isOpen) {
      menu.style.display = 'block';
    }
  },

  closeAssetMenu(assetId) {
    document.getElementById(`asset-menu-${assetId}`).style.display = 'none';
  },

  async renameAssetPrompt(projectId, assetId, currentName) {
    const newName = prompt('Enter new name:', currentName);
    if (!newName || newName === currentName) return;
    try {
      await fetch(`${API}/projects/${projectId}/assets/${assetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName }),
      });
      // Refresh project detail
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to rename asset: ' + err.message);
    }
  },

  async deleteAssetConfirm(projectId, assetId) {
    if (!confirm('Are you sure you want to delete this asset?')) return;
    try {
      await fetch(`${API}/projects/${projectId}/assets/${assetId}`, { method: 'DELETE' });
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to delete asset: ' + err.message);
    }
  },

  async toggleAssetStar(projectId, assetId, btn) {
    try {
      const res = await fetch(`${API}/projects/${projectId}/assets/${assetId}/star`, {
        method: 'PATCH',
      });
      const asset = await res.json();
      // Refresh project detail to show updated star state
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to toggle star: ' + err.message);
    }
  },

  async addCommentPrompt(projectId, assetId) {
    const text = prompt('Enter your comment:');
    if (!text) return;
    try {
      await fetch(`${API}/projects/${projectId}/assets/${assetId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to add comment: ' + err.message);
    }
  },

  async editCommentPrompt(projectId, assetId, commentId, currentText) {
    const newText = prompt('Edit your comment:', currentText);
    if (!newText || newText === currentText) return;
    try {
      await fetch(`${API}/projects/${projectId}/assets/${assetId}/comments/${commentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: newText }),
      });
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to edit comment: ' + err.message);
    }
  },

  async deleteCommentConfirm(projectId, assetId, commentId) {
    if (!confirm('Are you sure you want to delete this comment?')) return;
    try {
      await fetch(`${API}/projects/${projectId}/assets/${assetId}/comments/${commentId}`, {
        method: 'DELETE',
      });
      this.showProjectDetail(projectId);
    } catch (err) {
      alert('Failed to delete comment: ' + err.message);
    }
  },

  async showComments(assetId) {
    // Just scroll to comments section if visible, or show alert
    const el = document.getElementById(`comments-${assetId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  },

  /**
   * When project changes in a generate form, populate the input asset selector
   * with existing assets from that project, and filter model dropdowns by category.
   */
  async onProjectChange(tab) {
    const projectSelect = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}Project`);
    if (!projectSelect) return;
    const projectId = projectSelect.value;
    if (!projectId) return;

    // Load assets for input selector
    try {
      const res = await fetch(`${API}/projects/${projectId}/assets`);
      const assets = await res.json();

      const assetSelect = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}InputAsset`);
      if (assetSelect) {
        assetSelect.innerHTML = '<option value="">Select an asset</option>';
        assets.forEach((a) => {
          const opt = document.createElement('option');
          opt.value = a.id;
          opt.textContent = `${a.type || 'asset'} — ${a.prompt?.slice(0, 40) || a.id.slice(0, 8)}`;
          opt.dataset.category = a.category;
          assetSelect.appendChild(opt);
        });
      }
    } catch (err) {
      console.error('Failed to load assets for input selector:', err);
    }

    // Load project settings for default models
    const projectSettings = {};
    try {
      const res = await fetch(`${API}/projects/${projectId}/settings`);
      if (res.ok) {
        const data = await res.json();
        projectSettings.defaultModels = data.defaultModels || {};
      }
    } catch (err) {
      console.error('Failed to load project settings:', err);
    }

    // Re-filter model dropdowns by category
    this.populateModelDropdowns(tab);

    // Clear current selection so project defaults can override global defaults
    const sel = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}Model`);
    if (sel) sel.value = '';

    // Update model info display with project defaults
    this.updateModelInfoInGenerate(projectId, { video: projectSettings.defaultModels?.video, image: projectSettings.defaultModels?.image, audio: projectSettings.defaultModels?.audio, speech: projectSettings.defaultModels?.speech });
  },

  /**
   * Populate model dropdowns filtered by the appropriate category for each tab.
   * Also sets up search filtering for each model dropdown.
   */
  populateModelDropdowns(tab) {
    const categoryMap = {
      video: 'video',
      image: 'image',
      audio: ['audio', 'speech'],
    };
    const allowedCats = categoryMap[tab];

    const tabCapitalized = tab[0].toUpperCase() + tab.slice(1);
    const sel = document.getElementById(`gen${tabCapitalized}Model`);
    const searchInput = document.getElementById(`gen${tabCapitalized}ModelSearch`);
    if (!sel) return;

    const currentValue = sel.value;
    // Keep the first empty option, remove the rest
    while (sel.options.length > 1) sel.remove(1);

    const relevant = this.state.models.filter((m) => {
      if (Array.isArray(allowedCats)) return allowedCats.includes(m.category);
      return m.category === allowedCats;
    });

    // Store full list for search filtering
    this.state[`${tab}Models`] = relevant;

    if (relevant.length === 0) {
      // Fall back to ALL models so user can still pick any OpenRouter model
      const allModels = this.state.models;
      const hint = document.getElementById(`gen${tabCapitalized}ModelHint`);
      if (hint) {
        hint.innerHTML = `No ${tab}-specific models found on OpenRouter. Showing all models — you can still select any model below (category filtering may not be perfect).`;
        hint.style.display = 'block';
      }
      allModels.forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.id} (${m.category})`;
        sel.appendChild(opt);
      });
    } else {
      relevant.forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.id}`;
        sel.appendChild(opt);
      });

      // Restore previous selection if still valid
      if (relevant.find((m) => m.id === currentValue)) {
        sel.value = currentValue;
      }

      // Hide hint if it was showing
      const hint = document.getElementById(`gen${tabCapitalized}ModelHint`);
      if (hint) hint.style.display = 'none';
    }

    // Set up search filtering
    if (searchInput) {
      // Clone to remove any stale listeners
      const newSearch = searchInput.cloneNode(false);
      newSearch.id = searchInput.id;
      newSearch.placeholder = searchInput.placeholder;
      newSearch.className = searchInput.className;
      newSearch.value = '';
      searchInput.parentNode.replaceChild(newSearch, searchInput);

      newSearch.addEventListener('input', (e) => {
        const term = e.target.value.toLowerCase();
        Array.from(sel.options).forEach((opt, idx) => {
          if (idx === 0) return; // keep the empty/default option
          if (opt.value.toLowerCase().includes(term)) {
            opt.style.display = '';
            opt.disabled = false;
          } else {
            opt.style.display = 'none';
            opt.disabled = true;
          }
        });
        // Reset selection if current value is hidden/disabled
        if (sel.value && (sel.disabled || !relevant.find((m) => m.id === sel.value && sel.value.toLowerCase().includes(term)))) {
          sel.value = '';
        }
      });
    }
  },

  async populateProjectDropdowns() {
    const selects = [
      document.getElementById('genVideoProject'),
      document.getElementById('genImageProject'),
      document.getElementById('genAudioProject'),
      document.getElementById('costProject'),
    ];

    selects.forEach((sel) => {
      if (!sel) return;
      const currentValue = sel.value;
      sel.innerHTML = '<option value="">Select project</option>';
      this.state.projects.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.name} (${p.id.slice(0, 8)})`;
        sel.appendChild(opt);
      });
      sel.value = currentValue;
    });

    // Populate model dropdowns filtered by category
    ['video', 'image', 'audio'].forEach((tab) => this.populateModelDropdowns(tab));
  },

  /**
   * Resolve model for a tab: manual input takes priority over dropdown.
   */
  getModelForTab(tab) {
    const tabCapitalized = tab[0].toUpperCase() + tab.slice(1);
    const manualInput = document.getElementById(`gen${tabCapitalized}ModelManual`);
    const dropdown = document.getElementById(`gen${tabCapitalized}Model`);

    if (manualInput && manualInput.value.trim()) {
      return manualInput.value.trim();
    }
    if (dropdown) {
      return dropdown.value;
    }
    return '';
  },

  /**
   * Add an input reference chip (@input1, @input2, etc.) for the given tab.
   */
  addInputRef(tab) {
    const assetSelect = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}InputAsset`);
    if (!assetSelect) return;
    const assetId = assetSelect.value;
    if (!assetId) return alert('Please select an asset first');

    const selectedOption = assetSelect.options[assetSelect.selectedIndex];
    const category = selectedOption?.dataset?.category || 'asset';

    // Find the next available input number
    const existingInputs = this.state.inputs[tab];
    const existingNumbers = Object.keys(existingInputs)
      .map((k) => parseInt(k.replace('input', ''), 10))
      .filter((n) => !isNaN(n));
    const nextNum = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1;
    const inputKey = `input${nextNum}`;

    this.state.inputs[tab][inputKey] = {
      assetId,
      category,
      filePath: null, // resolved after upload
      sourceUrl: null,
      prompt: selectedOption.textContent,
    };

    this.renderInputChips(tab);
    assetSelect.selectedIndex = 0;
  },

  /**
   * Remove an input reference chip.
   */
  removeInputRef(tab, inputKey) {
    delete this.state.inputs[tab][inputKey];
    this.renderInputChips(tab);
  },

  /**
   * Render input reference chips for a tab.
   */
  renderInputChips(tab) {
    const chipsContainer = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}InputChips`);
    const jsonInput = document.getElementById(`gen${tab[0].toUpperCase() + tab.slice(1)}InputsJson`);
    if (!chipsContainer || !jsonInput) return;

    const inputs = this.state.inputs[tab];
    const keys = Object.keys(inputs);

    if (keys.length === 0) {
      chipsContainer.innerHTML = '<div style="color:#94a3b8; font-size:0.85rem;">No inputs added</div>';
      jsonInput.value = '{}';
      return;
    }

    chipsContainer.innerHTML = keys.map((key, idx) => {
      const input = inputs[key];
      const refName = `@${key}`;
      const isRemovable = idx > 0; // keep at least one
      return `
        <div class="input-chip ${isRemovable ? 'removeable' : ''}">
          <span>${refName}</span>
          <span style="opacity:0.7; font-size:0.75rem;">${input.category}</span>
          ${isRemovable ? `<button class="chip-remove" onclick="app.removeInputRef('${tab}', '${key}')">×</button>` : ''}
        </div>
      `;
    }).join('');

    jsonInput.value = JSON.stringify(inputs);
  },

  addUpload(tab, fileInputId, prefix) {
    const fileInput = document.getElementById(fileInputId);
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) return;
    const file = fileInput.files[0];
    const existingUploads = this.state.uploads[tab] || {};
    const existingNumbers = Object.keys(existingUploads)
      .map((k) => parseInt(k.replace(prefix, ''), 10))
      .filter((n) => !isNaN(n));
    const nextNum = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1;
    const uploadKey = prefix + nextNum;
    this.state.uploads[tab] = this.state.uploads[tab] || {};
    this.state.uploads[tab][uploadKey] = {
      file,
      filePath: null,
      sourceUrl: null,
      name: file.name,
      category: prefix,
    };
    this.renderUploadChips(tab, prefix);
    fileInput.value = '';
  },

  removeUpload(tab, uploadKey, prefix) {
    if (this.state.uploads[tab]) {
      delete this.state.uploads[tab][uploadKey];
    }
    this.renderUploadChips(tab, prefix);
  },

  renderUploadChips(tab, prefix) {
    const tabCap = tab[0].toUpperCase() + tab.slice(1);
    const prefixCap = prefix[0].toUpperCase() + prefix.slice(1);
    const chipsContainer = document.getElementById('gen' + tabCap + prefixCap + 'UploadChips');
    const jsonInput = document.getElementById('gen' + tabCap + prefixCap + 'UploadsJson');
    if (!chipsContainer || !jsonInput) return;
    const uploads = this.state.uploads[tab] || {};
    // Filter uploads by prefix (category)
    const keys = Object.keys(uploads).filter((k) => k.startsWith(prefix));
    if (keys.length === 0) {
      chipsContainer.innerHTML = '<div style="color:#94a3b8; font-size:0.85rem;">No uploads added</div>';
      jsonInput.value = '{}';
      return;
    }
    let html = '';
    keys.forEach((key) => {
      const upload = uploads[key];
      const refName = '@' + key;
      const chipBg = prefix === 'video' ? '#e2e8f0' : '#f0fdf4';
      const chipColor = prefix === 'video' ? '#1e293b' : '#166534';
      html += `<div class="input-chip" style="background:${chipBg}; color:${chipColor};">
        <span>${refName}</span>
        <span style="opacity:0.7; font-size:0.75rem;">${upload.name}</span>
        <button class="chip-remove" onclick="app.removeUpload('${tab}', '${key}', '${prefix}')">×</button>
      </div>`;
    });
    chipsContainer.innerHTML = html;
    jsonInput.value = JSON.stringify(uploads);
  },

  /**
   * Upload a file and return the asset info.
   */
  async uploadFile(projectId, fileInputId) {
    const input = document.getElementById(fileInputId);
    if (!input || !input.files || input.files.length === 0) {
      return null;
    }

    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch(`${API}/upload/${projectId}`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');

      // Clear the file input
      input.value = '';

      return data;
    } catch (err) {
      alert('Upload failed: ' + err.message);
      return null;
    }
  },

  /**
   * Build the inputs object from the current state for a tab.
   * After file uploads, resolve file paths.
   */
  buildInputsForTab(tab, uploadedFileInfo) {
    const inputs = { ...this.state.inputs[tab] };
    // If a file was just uploaded, assign it to input1 if not already set
    if (uploadedFileInfo && !inputs.input1) {
      inputs.input1 = {
        assetId: uploadedFileInfo.assetId,
        category: 'upload',
        filePath: uploadedFileInfo.filePath,
        sourceUrl: null,
        prompt: uploadedFileInfo.originalName,
      };
    }
    return inputs;
  },

  async generateVideo() {
    const projectId = document.getElementById('genVideoProject')?.value;
    const prompt = document.getElementById('genVideoPrompt')?.value.trim();
    const model = this.getModelForTab('video');
    const duration = parseInt(document.getElementById('genVideoDuration')?.value || '10', 10) || 10;
    const aspect = document.getElementById('genVideoAspect')?.value;

    if (!projectId || !prompt || !model) {
      return alert('Please fill in all required fields');
    }

    const resultBox = document.getElementById('genVideoResult');
    if (resultBox) resultBox.innerHTML = '<div class="loading">Generating video... this may take a while.</div>';

    try {
      // Upload all files from uploads state
      const uploads = this.state.uploads.video || {};
      const uploadKeys = Object.keys(uploads);
      for (const key of uploadKeys) {
        const upload = uploads[key];
        if (!upload.filePath) {
          const formData = new FormData();
          formData.append('file', upload.file);
          try {
            const res = await fetch(`${API}/upload/${projectId}`, {
              method: 'POST',
              body: formData,
            });
            const data = await res.json();
            if (res.ok) {
              upload.filePath = data.filePath;
              upload.sourceUrl = data.sourceUrl;
            }
          } catch (err) {
            console.error('Upload failed for ' + key, err);
          }
        }
      }

      const inputs = {
        ...this.state.inputs.video,
        ...uploads,
      };

      const res = await fetch(`${API}/generate/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          prompt,
          model,
          durationSeconds: duration,
          aspectRatio: aspect,
          inputs,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Generation failed');

      // Poll job status until completion
      await this.pollJobStatus(data.jobId, resultBox, 'video');

      this.loadDashboard();
    } catch (err) {
      if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ ${err.message}</div>`;
    }
  },

  async generateImage() {
    const projectId = document.getElementById('genImageProject')?.value;
    const prompt = document.getElementById('genImagePrompt')?.value.trim();
    const model = this.getModelForTab('image');
    const aspect = document.getElementById('genImageAspect')?.value;

    if (!projectId || !prompt || !model) {
      return alert('Please fill in all required fields');
    }

    const resultBox = document.getElementById('genImageResult');
    if (resultBox) resultBox.innerHTML = '<div class="loading">Generating image...</div>';

    try {
      // Upload all files from uploads state
      const uploads = this.state.uploads.image || {};
      const uploadKeys = Object.keys(uploads);
      for (const key of uploadKeys) {
        const upload = uploads[key];
        if (!upload.filePath) {
          const formData = new FormData();
          formData.append('file', upload.file);
          try {
            const res = await fetch(`${API}/upload/${projectId}`, {
              method: 'POST',
              body: formData,
            });
            const data = await res.json();
            if (res.ok) {
              upload.filePath = data.filePath;
              upload.sourceUrl = data.sourceUrl;
            }
          } catch (err) {
            console.error('Upload failed for ' + key, err);
          }
        }
      }

      const inputs = {
        ...this.state.inputs.image,
        ...uploads,
      };

      const res = await fetch(`${API}/generate/image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          prompt,
          model,
          aspectRatio: aspect,
          inputs,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Generation failed');

      // Poll job status until completion
      await this.pollJobStatus(data.jobId, resultBox, 'image');

      this.loadDashboard();
    } catch (err) {
      if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ ${err.message}</div>`;
    }
  },

  async generateAudio() {
    const projectId = document.getElementById('genAudioProject')?.value;
    const prompt = document.getElementById('genAudioPrompt')?.value.trim();
    const model = this.getModelForTab('audio');
    const mode = document.getElementById('genAudioMode')?.value;
    const duration = parseInt(document.getElementById('genAudioDuration')?.value || '30', 10) || 30;
    const voice = document.getElementById('genAudioVoice')?.value.trim() || undefined;

    if (!projectId || !prompt || !model) {
      return alert('Please fill in all required fields');
    }

    const resultBox = document.getElementById('genAudioResult');
    if (resultBox) resultBox.innerHTML = '<div class="loading">Generating audio...</div>';

    try {
      const fileInput = document.getElementById('genAudioFileUpload');
      let uploadedInfo = null;
      if (fileInput && fileInput.files && fileInput.files.length > 0) {
        uploadedInfo = await this.uploadFile(projectId, 'genAudioFileUpload');
      }

      const inputs = this.buildInputsForTab('audio', uploadedInfo);

      const res = await fetch(`${API}/generate/audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          prompt,
          model,
          mode,
          durationSeconds: duration,
          voice,
          inputs,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Generation failed');

      // Poll job status until completion
      await this.pollJobStatus(data.jobId, resultBox, 'audio');

      this.loadDashboard();
    } catch (err) {
      if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ ${err.message}</div>`;
    }
  },

  /**
   * Poll job status until completion, then show asset preview/download.
   */
  async pollJobStatus(jobId, resultBox, type) {
    const maxAttempts = 120; // up to 10 minutes at 5s intervals
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      try {
        // Cache-busting query param to prevent stale responses
        const res = await fetch(`${API}/jobs/${jobId}?t=${Date.now()}`);
        const job = await res.json();

        if (job.status === 'completed') {
          this.showJobResult(resultBox, job, type);
          return;
        }
        if (job.status === 'failed') {
          if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ Generation failed: ${job.error || 'Unknown error'}</div>`;
          return;
        }
        // Still running - show actual progress from server
        const progress = job.progress || 0;
        const status = job.status || 'queued';
        if (resultBox) resultBox.innerHTML = `
          <div style="color:#fbbf24">⏳ Generating ${type}...</div>
          <div>Status: ${status} | Progress: ${progress}%</div>
          <div>Job: ${jobId}</div>
          <button class="btn btn-outline btn-sm" style="margin-top:0.5rem;" onclick="app.checkJobStatus('${jobId}', '${type}')">Check Status</button>
        `;
      } catch (err) {
        console.error('Job poll failed:', err);
        return;
      }
    }
    if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ Generation timed out after 10 minutes</div>`;
  },

  /**
   * Manually check job status (user-triggered).
   */
  async checkJobStatus(jobId, type) {
    const resultBox = document.getElementById(`gen${type[0].toUpperCase() + type.slice(1)}Result`);
    try {
      console.log(`[Frontend] Checking status for job ${jobId}`);
      const res = await fetch(`${API}/jobs/${jobId}?t=${Date.now()}`);
      console.log(`[Frontend] Response status: ${res.status}`);
      const job = await res.json();
      console.log(`[Frontend] Job data:`, job);

      if (job.error) {
        if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ Job not found on server. The server may have been restarted. Job ID: ${jobId}</div>`;
        return;
      }

      if (job.status === 'completed') {
        this.showJobResult(resultBox, job, type);
      } else if (job.status === 'failed') {
        if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ Generation failed: ${job.error || 'Unknown error'}</div>`;
      } else {
        const progress = job.progress || 0;
        if (resultBox) resultBox.innerHTML = `
          <div style="color:#fbbf24">⏳ Generating ${type}...</div>
          <div>Status: ${job.status} | Progress: ${progress}%</div>
          <div>Job: ${jobId}</div>
          <button class="btn btn-outline btn-sm" style="margin-top:0.5rem;" onclick="app.checkJobStatus('${jobId}', '${type}')">Check Status Again</button>
        `;
      }
    } catch (err) {
      console.error('Job status check failed:', err);
      if (resultBox) resultBox.innerHTML = `<div style="color:#f43f5e">✗ Failed to check status: ${err.message}</div>`;
    }
  },

  /**
   * Show completed job result with asset preview/download.
   */
  showJobResult(resultBox, job, type) {
    const result = job.result || {};
    const assetId = result.assetId;
    const filePath = result.filePath;

    let mediaHtml = '';
    if (assetId) {
      // Determine media type for preview
      const isImage = type === 'image';
      const isVideo = type === 'video';
      const isAudio = type === 'audio';

      if (isImage) {
        mediaHtml = `
          <div style="margin-top: 1rem;">
            <img src="${API}/projects/${job.projectId}/assets/${assetId}/file" 
                 alt="Generated image" 
                 style="max-width: 100%; max-height: 300px; border-radius: 6px; border: 1px solid #334155; margin-top: 0.5rem;"
                 onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
            <div style="color:#94a3b8; font-size:0.85rem; margin-top:0.5rem; display:none;">Image preview unavailable</div>
          </div>
        `;
      } else if (isVideo) {
        mediaHtml = `
          <div style="margin-top: 1rem;">
            <video src="${API}/projects/${job.projectId}/assets/${assetId}/file" 
                   controls 
                   style="max-width: 100%; max-height: 300px; border-radius: 6px; border: 1px solid #334155; margin-top: 0.5rem;"
                   onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
              Video preview unavailable
            </video>
            <div style="color:#94a3b8; font-size:0.85rem; margin-top:0.5rem; display:none;">Video preview unavailable</div>
          </div>
        `;
      } else if (isAudio) {
        mediaHtml = `
          <div style="margin-top: 1rem;">
            <audio controls 
                   style="width: 100%; margin-top: 0.5rem;"
                   onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
              <source src="${API}/projects/${job.projectId}/assets/${assetId}/file" type="audio/mpeg">
              Audio preview unavailable
            </audio>
            <div style="color:#94a3b8; font-size:0.85rem; margin-top:0.5rem; display:none;">Audio preview unavailable</div>
          </div>
        `;
      }
    }

    if (resultBox) resultBox.innerHTML = `
      <div style="color:#22c55e">✓ Complete</div>
      <div>Job: ${job.id}</div>
      ${assetId ? `<div>Asset: ${assetId}</div>` : ''}
      ${mediaHtml}
      ${assetId ? `<button class="btn btn-outline btn-sm" onclick="window.open('${API}/projects/${job.projectId}/assets/${assetId}/file', '_blank')" style="margin-top:0.5rem;">Open in new tab</button>` : ''}
    `;
  },

  async loadCostProjects() {
    const select = document.getElementById('costProject');
    if (!select) return;
    select.innerHTML = '<option value="">Select project</option>';
    this.state.projects.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name}`;
      select.appendChild(opt);
    });
  },

  async loadGlobalCosts() {
    try {
      const res = await fetch(`${API}/costs/global`);
      const data = await res.json();

      const elSpent = document.getElementById('globalCostSpent');
      const elProjected = document.getElementById('globalCostProjected');
      const elCount = document.getElementById('globalCostCount');
      const elProjectCount = document.getElementById('globalCostProjectCount');
      if (elSpent) elSpent.textContent = `$${data.totalActual?.toFixed(2) ?? '0.00'}`;
      if (elProjected) elProjected.textContent = `$${data.totalProjected?.toFixed(2) ?? '0.00'}`;
      if (elCount) elCount.textContent = data.totalCount || 0;
      if (elProjectCount) elProjectCount.textContent = Object.keys(data.projectBreakdown || {}).length || 0;

      const breakdown = document.getElementById('globalProjectBreakdown');
      if (!breakdown) return;
      const projData = data.projectBreakdown || {};
      const projIds = Object.keys(projData);
      if (projIds.length === 0) {
        breakdown.innerHTML = '<div class="loading">No project cost data yet.</div>';
      } else {
        // Look up project names from state
        breakdown.innerHTML = projIds.map((pid) => {
          const proj = this.state.projects.find((p) => p.id === pid);
          const name = proj ? proj.name : pid;
          const d = projData[pid];
          return `
            <div class="cost-entry">
              <span class="col-category" style="font-weight:bold">${name}</span>
              <span class="col-model">Spent: \$${(d.actual || 0).toFixed(4)}</span>
              <span class="col-model">Est: \$${(d.projected || 0).toFixed(4)}</span>
              <span class="col-count">(${d.count || 0} gens)</span>
            </div>
          `;
        }).join('');
      }
    } catch (err) {
      console.error('Failed to load global costs:', err);
    }
  },

  async loadCosts() {
    const projectId = document.getElementById('costProject')?.value;
    if (!projectId) return;

    try {
      const res = await fetch(`${API}/costs/${projectId}`);
      const data = await res.json();

      const elBudget = document.getElementById('costBudget');
      const elSpent = document.getElementById('costSpent');
      const elRemaining = document.getElementById('costRemaining');
      const elCount = document.getElementById('costCount');
      if (elBudget) elBudget.textContent = `$${data.spend.budget?.toFixed(2) ?? '0.00'}`;
      if (elSpent) elSpent.textContent = `$${data.spend.actual?.toFixed(2) ?? '0.00'}`;
      if (elRemaining) elRemaining.textContent = `$${(data.spend.budget - data.spend.actual).toFixed(2)}`;
      if (elCount) elCount.textContent = data.spend.count || 0;

      const entries = document.getElementById('costEntries');
      if (!entries) return;
      if (data.entries.length === 0) {
        entries.innerHTML = '<div class="loading">No cost entries yet.</div>';
      } else {
        entries.innerHTML = data.entries.map((e) => `
          <div class="cost-entry">
            <span class="col-category">${e.category}</span>
            <span class="col-model">${e.modelId}</span>
            <span class="col-type">${e.type}</span>
            <span class="col-cost ${e.type === 'actual' ? 'actual' : ''}">
              $${e.actualUsd !== null ? e.actualUsd.toFixed(4) : (e.estimatedUsd ?? 0).toFixed(4)}
            </span>
          </div>
        `).join('');
      }
    } catch (err) {
      alert('Failed to load costs: ' + err.message);
    }
  },

  async exportCosts() {
    try {
      const res = await fetch(`${API}/costs/export/csv`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cost-ledger.csv';
      a.click();
    } catch (err) {
      alert('Export failed: ' + err.message);
    }
  },

  // ---- Settings methods ----
  async loadSettings() {
    try {
      const res = await fetch(`${API}/settings`);
      const settings = await res.json();

      // API key status
      const hasApiKey = !!settings.apiKey;
      const apiKeyInput = document.getElementById('settingsApiKey');
      const statusDiv = document.getElementById('settingsApiKeyStatus');
      if (hasApiKey) {
        apiKeyInput.placeholder = 'API key is set (hidden for security)';
        statusDiv.innerHTML = '<span class="settings-status success">✓ API key is configured</span>';
      } else {
        apiKeyInput.placeholder = 'Enter your OpenRouter API key';
        statusDiv.innerHTML = '<span class="settings-status error">✗ No API key configured</span>';
      }

      // Default models - populate dropdowns first, then set values
      await this.populateSettingsModelDropdowns();

      const defaultModels = settings.defaultModels || {};
      document.getElementById('settingsDefaultVideo').value = defaultModels.video || '';
      document.getElementById('settingsDefaultImage').value = defaultModels.image || '';
      document.getElementById('settingsDefaultAudio').value = defaultModels.audio || '';
      document.getElementById('settingsDefaultSpeech').value = defaultModels.speech || '';
      document.getElementById('settingsDefaultText').value = defaultModels.text || '';
    } catch (err) {
      console.error('Failed to load settings:', err);
      alert('Failed to load settings: ' + err.message);
    }
  },

  async populateSettingsModelDropdowns() {
    try {
      const res = await fetch(`${API}/models`);
      const models = await res.json();

      const categoryMap = {
        settingsDefaultVideo: 'video',
        settingsDefaultImage: 'image',
        settingsDefaultAudio: 'audio',
        settingsDefaultSpeech: 'speech',
        settingsDefaultText: 'text',
      };

      for (const [selectId, category] of Object.entries(categoryMap)) {
        const select = document.getElementById(selectId);
        const searchInput = document.getElementById(`${selectId}Search`);
        if (!select) continue;

        const currentValue = select.value;
        while (select.options.length > 1) select.remove(1);

        const relevant = models.filter((m) => m.category === category);

        relevant.forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = `${m.id}`;
          select.appendChild(opt);
        });

        // Restore selection if still valid
        if (relevant.find((m) => m.id === currentValue)) {
          select.value = currentValue;
        }

        // Set up search filtering
        if (searchInput) {
          const newSearch = searchInput.cloneNode(false);
          newSearch.id = searchInput.id;
          newSearch.placeholder = searchInput.placeholder;
          newSearch.className = searchInput.className;
          newSearch.value = '';
          searchInput.parentNode.replaceChild(newSearch, searchInput);

          newSearch.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            Array.from(select.options).forEach((opt, idx) => {
              if (idx === 0) return;
              if (opt.value.toLowerCase().includes(term)) {
                opt.style.display = '';
                opt.disabled = false;
              } else {
                opt.style.display = 'none';
                opt.disabled = true;
              }
            });
          });
        }
      }
    } catch (err) {
      console.error('Failed to populate model dropdowns:', err);
    }
  },

  async saveApiKey() {
    const input = document.getElementById('settingsApiKey');
    const statusDiv = document.getElementById('settingsApiKeyStatus');
    const apiKey = input.value.trim();

    if (!apiKey) {
      statusDiv.innerHTML = '<span class="settings-status error">✗ Please enter an API key</span>';
      return;
    }

    try {
      const res = await fetch(`${API}/settings/api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
      });
      const result = await res.json();

      if (res.ok) {
        statusDiv.innerHTML = '<span class="settings-status success">✓ API key saved successfully</span>';
        input.value = '';
        input.placeholder = 'API key is set (hidden for security)';
      } else {
        statusDiv.innerHTML = `<span class="settings-status error">✗ ${result.error || 'Failed to save API key'}</span>`;
      }
    } catch (err) {
      statusDiv.innerHTML = `<span class="settings-status error">✗ ${err.message}</span>`;
    }
  },

  async saveDefaultModels() {
    const video = document.getElementById('settingsDefaultVideo').value;
    const image = document.getElementById('settingsDefaultImage').value;
    const audio = document.getElementById('settingsDefaultAudio').value;
    const speech = document.getElementById('settingsDefaultSpeech').value;
    const text = document.getElementById('settingsDefaultText').value;
    const statusDiv = document.getElementById('settingsDefaultModelsStatus');

    try {
      const res = await fetch(`${API}/settings/default-models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video, image, audio, speech, text }),
      });
      const result = await res.json();

      if (res.ok) {
        statusDiv.innerHTML = '<span class="settings-status success">✓ Default models saved successfully</span>';
      } else {
        statusDiv.innerHTML = `<span class="settings-status error">✗ ${result.error || 'Failed to save default models'}</span>`;
      }
    } catch (err) {
      statusDiv.innerHTML = `<span class="settings-status error">✗ ${err.message}</span>`;
    }
  },

  // ---- Project Settings methods ----
  async loadProjectSettings(projectId) {
    try {
      const res = await fetch(`${API}/projects/${projectId}/settings`);
      const project = await res.json();

      // Display global defaults
      const settingsRes = await fetch(`${API}/settings`);
      const globalSettings = await settingsRes.json();

      // Populate project defaults dropdowns
      const defaultModels = project.defaultModels || {};
      document.getElementById('projDefaultVideo').value = defaultModels.video || '';
      document.getElementById('projDefaultImage').value = defaultModels.image || '';
      document.getElementById('projDefaultAudio').value = defaultModels.audio || '';
      document.getElementById('projDefaultSpeech').value = defaultModels.speech || '';

      // Show global defaults for reference
      const globalDefaultModels = globalSettings.defaultModels || {};
      document.getElementById('projGlobalVideo').textContent = globalDefaultModels.video || '(not set)';
      document.getElementById('projGlobalImage').textContent = globalDefaultModels.image || '(not set)';
      document.getElementById('projGlobalAudio').textContent = globalDefaultModels.audio || '(not set)';
      document.getElementById('projGlobalSpeech').textContent = globalDefaultModels.speech || '(not set)';

      // Budget
      document.getElementById('projBudget').value = project.budget || 50;

      // Populate model dropdowns for project settings
      await this.populateProjectSettingsModelDropdowns();
    } catch (err) {
      console.error('Failed to load project settings:', err);
      alert('Failed to load project settings: ' + err.message);
    }
  },

  async populateProjectSettingsModelDropdowns() {
    try {
      const res = await fetch(`${API}/models`);
      const models = await res.json();

      const categoryMap = {
        projDefaultVideo: 'video',
        projDefaultImage: 'image',
        projDefaultAudio: 'audio',
        projDefaultSpeech: 'speech',
      };

      for (const [selectId, category] of Object.entries(categoryMap)) {
        const select = document.getElementById(selectId);
        const searchInput = document.getElementById(`${selectId}Search`);
        if (!select) continue;

        const currentValue = select.value;
        while (select.options.length > 1) select.remove(1);

        const relevant = models.filter((m) => m.category === category);

        relevant.forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = `${m.id}`;
          select.appendChild(opt);
        });

        if (relevant.find((m) => m.id === currentValue)) {
          select.value = currentValue;
        }

        if (searchInput) {
          const newSearch = searchInput.cloneNode(false);
          newSearch.id = searchInput.id;
          newSearch.placeholder = searchInput.placeholder;
          newSearch.className = searchInput.className;
          newSearch.value = '';
          searchInput.parentNode.replaceChild(newSearch, searchInput);

          newSearch.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            Array.from(select.options).forEach((opt, idx) => {
              if (idx === 0) return;
              if (opt.value.toLowerCase().includes(term)) {
                opt.style.display = '';
                opt.disabled = false;
              } else {
                opt.style.display = 'none';
                opt.disabled = true;
              }
            });
          });
        }
      }
    } catch (err) {
      console.error('Failed to populate project model dropdowns:', err);
    }
  },

  async saveProjectSettings(projectId) {
    const video = document.getElementById('projDefaultVideo').value;
    const image = document.getElementById('projDefaultImage').value;
    const audio = document.getElementById('projDefaultAudio').value;
    const speech = document.getElementById('projDefaultSpeech').value;
    const budget = document.getElementById('projBudget').value;
    const statusDiv = document.getElementById('projSettingsStatus');

    try {
      const res = await fetch(`${API}/projects/${projectId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultVideoModel: video,
          defaultImageModel: image,
          defaultAudioModel: audio,
          defaultSpeechModel: speech,
          budget: budget,
        }),
      });
      const result = await res.json();

      if (res.ok) {
        statusDiv.innerHTML = '<span class="settings-status success">✓ Project settings saved successfully</span>';
      } else {
        statusDiv.innerHTML = `<span class="settings-status error">✗ ${result.error || 'Failed to save project settings'}</span>`;
      }
    } catch (err) {
      statusDiv.innerHTML = `<span class="settings-status error">✗ ${err.message}</span>`;
    }
  },

  // ---- Chat methods ----
  async sendChatMessage() {
    const input = document.getElementById('chat-input');
    const messages = document.getElementById('chat-messages');
    const text = input.value.trim();
    if (!text) return;

    // Add user message to state and UI
    this.state.chatHistory.push({ role: 'user', content: text });
    this.addChatMessage('user', text);
    input.value = '';

    // Show typing indicator
    const typingDiv = document.createElement('div');
    typingDiv.className = 'message ai typing';
    typingDiv.innerHTML = '<div class="message-bubble">AI is thinking...</div>';
    messages.appendChild(typingDiv);
    messages.scrollTop = messages.scrollHeight;

    try {
      const chatMode = document.getElementById('chat-mode')?.value || 'generalist';
      const systemPrompt = this.getSystemPrompt(chatMode);
      const messagesForAPI = [
        { role: 'system', content: systemPrompt },
        ...this.state.chatHistory,
      ];

      const res = await fetch(`${API}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: document.getElementById('settingsDefaultText').value || 'openai/gpt-4o-mini',
          messages: messagesForAPI,
        }),
      });
      const data = await res.json();

      typingDiv.remove();

      const aiText = data.choices?.[0]?.message?.content || 'Sorry, I could not generate a response.';
      this.addChatMessage('ai', aiText);
      this.state.chatHistory.push({ role: 'assistant', content: aiText });
    } catch (err) {
      typingDiv.remove();
      this.addChatMessage('ai', 'Error: ' + err.message);
    }
  },

  addChatMessage(role, text) {
    const messages = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `message ${role}`;
    div.innerHTML = `<div class="message-bubble">${text}</div>`;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  },

  async sendChatOnEnter(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.sendChatMessage();
    }
  },

  async newChat() {
    this.state.chatHistory = [];
    const messages = document.getElementById('chat-messages');
    const chatMode = document.getElementById('chat-mode')?.value || 'generalist';
    const intro = this.getPersonaIntro(chatMode);
    messages.innerHTML = '<div class="message ai"><div class="message-bubble">' + intro + '</div></div>';
  },

  async switchChatMode() {
    const select = document.getElementById('chat-mode');
    if (!select) return;
    this.state.chatMode = select.value;
    const modeNames = {
      generalist: 'Generalist',
      gen_wiz: 'Gen-Wiz (Generation Wizard)',
      prompt_generator: 'Prompt Generator',
    };
    const modeName = modeNames[this.state.chatMode] || this.state.chatMode;
    const messages = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'message ai';
    div.innerHTML = '<div class="message-bubble">Switched to <strong>' + modeName + '</strong> mode.</div>';
    messages.appendChild(div);
    const introDiv = document.createElement('div');
    introDiv.className = 'message ai';
    introDiv.innerHTML = '<div class="message-bubble">' + this.getPersonaIntro(this.state.chatMode) + '</div>';
    messages.appendChild(introDiv);
    messages.scrollTop = messages.scrollHeight;
  },

  getPersonaIntro(mode) {
    const intros = {
      generalist: 'Hi! I\'m your AI assistant for media production. I can help with prompts, creative ideas, technical questions, and anything else you need. How can I help?',
      gen_wiz: 'I am an expert in the different generation models and their technical nuances. I can help you choose the best model and then fine-tune it for your task. Go ahead and ask me about generation models.',
      prompt_generator: 'Hi! I\'m your Prompt Generator. I specialize in writing detailed, effective prompts for AI media generation tools — video, image, audio, and speech. Tell me what you\'d like to create and I\'ll craft the perfect prompt.',
    };
    return intros[mode] || intros.generalist;
  },

  getSystemPrompt(mode) {
    const modes = {
      generalist: 'You are a helpful AI assistant for a video/image/audio production harness. Help users write better prompts for media generation. You assist with prompt writing, model selection, and general questions about AI video/image/audio generation. Be concise, friendly, and practical.',
      prompt_generator: 'You are a helpful AI assistant specialized in writing prompts for AI media generation (video, image, audio). Help users craft detailed, effective prompts for tools like Midjourney, Runway, Sora, ElevenLabs, etc. Focus on style, lighting, camera angles, mood, technical parameters, and creative direction.',
      gen_wiz: `You are Gen-Wiz, an expert AI generation specialist. You help users choose the best OpenRouter models for their video, image, and audio generation tasks. You know the strengths, weaknesses, and typical use cases of models across categories (video, image, audio/speech). You provide:

1. Model recommendations based on use case (cinematic video, anime images, voice cloning, etc.)
2. Optimal settings (duration, aspect ratio, seed, negative prompts, etc.)
3. Experimentation suggestions to improve results
4. Troubleshooting for generation issues

Always be specific about model names, settings, and techniques. Be encouraging but honest about limitations.`,
    };
    return modes[mode] || modes.generalist;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  app.init();
  
  // Close all menus when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrapper')) {
      document.querySelectorAll('.menu-dropdown').forEach((m) => (m.style.display = 'none'));
    }
  });

  // Chat event listeners
  const chatInput = document.getElementById('chat-input');
  const chatSend = document.getElementById('chat-send');
  const chatMode = document.getElementById('chat-mode');
  if (chatInput) {
    chatInput.addEventListener('keydown', (e) => app.sendChatOnEnter(e));
  }
  if (chatSend) {
    chatSend.addEventListener('click', () => app.sendChatMessage());
  }
  if (chatMode) {
    chatMode.addEventListener('change', () => app.switchChatMode());
  }

  // Model change listeners for generate forms - update model info when user changes selection
  ['video', 'image', 'audio', 'speech'].forEach(tab => {
    const sel = document.getElementById('gen' + tab[0].toUpperCase() + tab.slice(1) + 'Model');
    if (sel) {
      sel.addEventListener('change', () => {
        const projectSelect = document.getElementById('gen' + tab[0].toUpperCase() + tab.slice(1) + 'Project');
        const projectId = projectSelect ? projectSelect.value : null;
        if (projectId) {
          app.updateModelInfoInGenerate(projectId, { video: document.getElementById('genVideoModel').value, image: document.getElementById('genImageModel').value, audio: document.getElementById('genAudioModel').value, speech: document.getElementById('genAudioModel').value });
        }
      });
    }
  });

  // Set initial margin-right for main content to match chatbox width
  const mainEl = document.querySelector('.main');
  if (mainEl) {
    mainEl.style.marginRight = '360px';
  }

  // Resize handle for chatbox
  const resizeHandle = document.querySelector('.resize-handle');
  const chatContainer = document.getElementById('chat-container');
  if (resizeHandle && chatContainer) {
    let isResizing = false;
    let startX = 0;
    let startWidth = 0;

    resizeHandle.addEventListener('mousedown', (e) => {
      isResizing = true;
      startX = e.clientX;
      startWidth = chatContainer.offsetWidth;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });

    function onMouseMove(e) {
      if (!isResizing) return;
      const dx = e.clientX - startX;
      let newWidth = startWidth - dx; // dragging left increases width, dragging right decreases
      newWidth = Math.max(280, Math.min(600, newWidth));
      chatContainer.style.width = newWidth + 'px';
      const mainEl = document.querySelector('.main');
      if (mainEl) {
        mainEl.style.marginRight = newWidth + 'px';
      }
    }

    function onMouseUp() {
      isResizing = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }
  }
});

// Global error handler to catch unhandled errors
window.addEventListener('error', (e) => {
  console.error('Uncaught error:', e.error);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error('Unhandled promise rejection:', e.reason);
});
