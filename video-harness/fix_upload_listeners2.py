with open('src/web/public/app.js', 'r') as f:
    content = f.read()

old2 = '''  setupModelFilter() {
    const select = document.getElementById('modelCategoryFilter');
    if (!select) return;
    select.addEventListener('change', (e) => {
      this.state.selectedModelCategory = e.target.value;
      this.loadModels();
    });
  },

  renderModels(models) {'''

new2 = '''  setupModelFilter() {
    const select = document.getElementById('modelCategoryFilter');
    if (!select) return;
    select.addEventListener('change', (e) => {
      this.state.selectedModelCategory = e.target.value;
      this.loadModels();
    });
  },

  setupUploadListeners() {
    const videoInput = document.getElementById('genVideoFileUpload');
    if (videoInput) {
      videoInput.addEventListener('change', () => this.addUpload('video', 'genVideoFileUpload'));
    }
    const imageInput = document.getElementById('genImageFileUpload');
    if (imageInput) {
      imageInput.addEventListener('change', () => this.addUpload('image', 'genImageFileUpload'));
    }
  },

  renderModels(models) {'''

if old2 in content:
    content = content.replace(old2, new2, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Added setupUploadListeners')
else:
    print('FAILED: Old string not found')
