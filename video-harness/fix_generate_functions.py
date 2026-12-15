with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Update generateVideo to use uploads state instead of direct file input reading
old = '''  async generateVideo() {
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
      // Handle file upload if a video file was selected
      const fileInput = document.getElementById('genVideoFileUpload');
      let uploadedInfo = null;
      if (fileInput && fileInput.files && fileInput.files.length > 0) {
        uploadedInfo = await this.uploadFile(projectId, 'genVideoFileUpload');
      }

      const inputs = this.buildInputsForTab('video', uploadedInfo);'''

new = '''  async generateVideo() {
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
      };'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Updated generateVideo')
else:
    print('FAILED: Old string not found')
    idx = content.find('async generateVideo()')
    if idx >= 0:
        print('Found at', idx)
        print(repr(content[idx:idx+500]))
