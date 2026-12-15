with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Fix 1: showSection('generate') - await populateProjectDropdowns() and call updateModelInfoInGenerate
old1 = '''    if (sectionId === 'generate') {
      await this.loadProjects();
      this.populateProjectDropdowns();
    }'''

new1 = '''    if (sectionId === 'generate') {
      await this.loadProjects();
      await this.populateProjectDropdowns();
      await this.updateModelInfoInGenerate('', { video: '', image: '', audio: '', speech: '' });
    }'''

if old1 in content:
    content = content.replace(old1, new1, 1)
    print("Fixed showSection for generate")
else:
    print("FAILED: Old string not found for showSection generate")
    # Debug
    idx = content.find('if (sectionId === \'generate\')')
    if idx >= 0:
        print('Found at index', idx)
        print(repr(content[idx:idx+300]))

with open('src/web/public/app.js', 'w') as f:
    f.write(content)
