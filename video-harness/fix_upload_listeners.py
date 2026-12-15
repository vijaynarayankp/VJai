with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Add event listeners for file inputs after populateProjectDropdowns() in init
old = '''      this.populateProjectDropdowns();
      this.setupModelFilter();
      this.showSection('dashboard');'''

new = '''      this.populateProjectDropdowns();
      this.setupModelFilter();
      this.setupUploadListeners();
      this.showSection('dashboard');'''

if old in content:
    content = content.replace(old, new, 1)
    print('Added setupUploadListeners call to init')
else:
    print('FAILED: Old string not found')

# Add setupUploadListeners method after setupModelFilter
old2 = '''  setupModelFilter() {
    const filter = document.getElementById('modelCategoryFilter');
    if (!filter) return;
    filter.addEventListener('change', (e) => {
      this.state.selectedModelCategory = e.target.value;
      this.renderModels(this.state.models);
    });
  }'''

new2 = '''  setupModelFilter() {
    const filter = document.getElementById('modelCategoryFilter');
    if (!filter) return;
    filter.addEventListener('change', (e) => {
      this.state.selectedModelCategory = e.target.value;
      this.renderModels(this.state.models);
    });
  },

  setupUploadListeners() {
    // Video file upload
    const videoInput = document.getElementById('genVideoFileUpload');
    if (videoInput) {
      videoInput.addEventListener('change', () => this.addUpload('video', 'genVideoFileUpload'));
    }
    // Image file upload
    const imageInput = document.getElementById('genImageFileUpload');
    if (imageInput) {
      imageInput.addEventListener('change', () => this.addUpload('image', 'genImageFileUpload'));
    }
  }'''

if old2 in content:
    content = content.replace(old2, new2, 1)
    print('Added setupUploadListeners method')
else:
    print('FAILED: Old string for setupModelFilter not found')

with open('src/web/public/app.js', 'w') as f:
    f.write(content)
