with open('src/web/public/app.js', 'r') as f:
    content = f.read()

old = '''  // Resize handle for chatbox
  const resizeHandle = document.querySelector('.resize-handle');'''

new = '''  // Model change listeners for generate forms - update model info when user changes selection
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

  // Resize handle for chatbox
  const resizeHandle = document.querySelector('.resize-handle');'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Model change listeners added')
else:
    print('FAILED: Old string not found')
    idx = content.find('// Resize handle for chatbox')
    if idx >= 0:
        print('Found resize-handle comment at index', idx)
        print(repr(content[idx:idx+100]))
