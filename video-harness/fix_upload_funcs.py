with open('src/web/public/app.js', 'r') as f:
    content = f.read()

old = '''    jsonInput.value = JSON.stringify(inputs);
  },

  /**
   * Upload a file and return the asset info.
   */'''

new = '''    jsonInput.value = JSON.stringify(inputs);
  },

  addUpload(tab, fileInputId) {
    const fileInput = document.getElementById(fileInputId);
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) return;
    const file = fileInput.files[0];
    const existingUploads = this.state.uploads[tab] || {};
    const prefix = tab === 'video' ? 'video' : 'image';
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
      category: tab,
    };
    this.renderUploadChips(tab);
    fileInput.value = '';
  },

  removeUpload(tab, uploadKey) {
    if (this.state.uploads[tab]) {
      delete this.state.uploads[tab][uploadKey];
    }
    this.renderUploadChips(tab);
  },

  renderUploadChips(tab) {
    const tabCap = tab[0].toUpperCase() + tab.slice(1);
    const chipsContainer = document.getElementById('gen' + tabCap + 'UploadChips');
    const jsonInput = document.getElementById('gen' + tabCap + 'UploadsJson');
    if (!chipsContainer || !jsonInput) return;
    const uploads = this.state.uploads[tab] || {};
    const keys = Object.keys(uploads);
    if (keys.length === 0) {
      chipsContainer.innerHTML = '<div style="color:#94a3b8; font-size:0.85rem;">No uploads added</div>';
      jsonInput.value = '{}';
      return;
    }
    chipsContainer.innerHTML = keys.map((key, idx) => {
      const upload = uploads[key];
      const refName = '@' + key;
      return '<div class="input-chip" style="background:#e2e8f0; color:#1e293b;">' +
        '<span>' + refName + '</span>' +
        '<span style="opacity:0.7; font-size:0.75rem;">' + upload.name + '</span>' +
        '<button class="chip-remove" onclick="app.removeUpload(\'' + tab + '\', \'' + key + '\')">×</button>' +
        '</div>';
    }).join('');
    jsonInput.value = JSON.stringify(uploads);
  },

  /**
   * Upload a file and return the asset info.
   */'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS')
else:
    print('FAILED')
    idx = content.find('jsonInput.value = JSON.stringify(inputs)')
    if idx >= 0:
        print('Found at', idx)
        print(repr(content[idx:idx+200]))
