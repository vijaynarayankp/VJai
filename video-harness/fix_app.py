with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Find and replace the updateModelInfoInGenerate function
old_func = '''  async updateModelInfoInGenerate(projectId, projectDefaultModels) {
    try {
      const res = await fetch(`\${API}/settings`);
      const globalSettings = await res.json();
      const globalModels = globalSettings.defaultModels || {};

      const categoryMap = {
        video: 'genVideo',
        image: 'genImage',
        audio: 'genAudio',
        speech: 'genAudio',
      };

      for (const [tabKey, category] of Object.entries(categoryMap)) {
        const selectEl = document.getElementById(`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}Model\`);
        const infoEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelInfo\`);
        const sourceEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelSource\`);
        const valueEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}SelectedModel\`);

        if (!selectEl || !infoEl || !sourceEl || !valueEl) continue;

        const selectedValue = selectEl.value;

        let modelToUse = '';
        let sourceText = '';

        if (selectedValue) {
          modelToUse = selectedValue;
          sourceText = 'Selected manually';
        } else if (projectDefaultModels && projectDefaultModels[category]) {
          modelToUse = projectDefaultModels[category];
          sourceText = 'Project default';
        } else if (globalModels[category]) {
          modelToUse = globalModels[category];
          sourceText = 'Global default';
        }

        // If no selection yet but we have a default model, prefill the dropdown
        if (!selectedValue && modelToUse) {
          const optExists = Array.from(selectEl.options).some(opt => opt.value === modelToUse);
          if (optExists) {
            selectEl.value = modelToUse;
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }

        valueEl.textContent = modelToUse || 'No model set';
        valueEl.className = 'model-info-value ' + (projectDefaultModels && projectDefaultModels[category] ? 'project' : globalModels[category] ? 'global' : '');
        sourceEl.textContent = sourceText;

        infoEl.style.display = modelToUse ? 'block' : 'none';
      }
    } catch (err) {
      console.error('Failed to update model info:', err);
    }
  },'''

new_func = '''  async updateModelInfoInGenerate(projectId, projectDefaultModels) {
    try {
      const res = await fetch(\`\${API}/settings\`);
      const globalSettings = await res.json();
      const globalModels = globalSettings.defaultModels || {};

      const categoryMap = {
        video: 'genVideo',
        image: 'genImage',
        audio: 'genAudio',
        speech: 'genAudio',
      };

      for (const [tabKey, category] of Object.entries(categoryMap)) {
        const selectEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}Model\`);
        const infoEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelInfo\`);
        const sourceEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}ModelSource\`);
        const valueEl = document.getElementById(\`gen\${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}SelectedModel\`);

        if (!selectEl || !infoEl || !sourceEl || !valueEl) continue;

        const selectedValue = selectEl.value;

        let modelToUse = '';
        let sourceText = '';

        if (selectedValue) {
          modelToUse = selectedValue;
          sourceText = 'Selected manually';
        } else if (projectDefaultModels && projectDefaultModels[category]) {
          modelToUse = projectDefaultModels[category];
          sourceText = 'Project default';
        } else if (globalModels[category]) {
          modelToUse = globalModels[category];
          sourceText = 'Global default';
        }

        // If no selection yet but we have a default model, prefill the dropdown
        if (!selectedValue && modelToUse) {
          const optExists = Array.from(selectEl.options).some(opt => opt.value === modelToUse);
          if (optExists) {
            selectEl.value = modelToUse;
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }

        valueEl.textContent = modelToUse || 'No model set';
        valueEl.className = 'model-info-value ' + (projectDefaultModels && projectDefaultModels[category] ? 'project' : globalModels[category] ? 'global' : '');
        sourceEl.textContent = sourceText;

        infoEl.style.display = modelToUse ? 'block' : 'none';
      }
    } catch (err) {
      console.error('Failed to update model info:', err);
    }
  },'''

if old_func in content:
    content = content.replace(old_func, new_func, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS')
else:
    print('FAILED: Old string not found')
    # Debug
    idx = content.find('async updateModelInfoInGenerate')
    if idx >= 0:
        print('Found at index', idx)
        print(repr(content[idx:idx+300]))
