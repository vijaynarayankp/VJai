with open('src/web/public/app.js', 'r') as f:
    content = f.read()

old = '''  async generateImage() {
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
      const fileInput = document.getElementById('genImageFileUpload');
      let uploadedInfo = null;
      if (fileInput && fileInput.files && fileInput.files.length > 0) {
        uploadedInfo = await this.uploadFile(projectId, 'genImageFileUpload');
      }

      const inputs = this.buildInputsForTab('image', uploadedInfo);'''

new = '''  async generateImage() {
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
      };'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Updated generateImage')
else:
    print('FAILED: Old string not found')
