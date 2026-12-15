with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Fix the renderUploadChips function - fix the escaping issue
old = '''    chipsContainer.innerHTML = keys.map((key, idx) => {
      const upload = uploads[key];
      const refName = '@' + key;
      return '<div class="input-chip" style="background:#e2e8f0; color:#1e293b;">' +
        '<span>' + refName + '</span>' +
        '<span style="opacity:0.7; font-size:0.75rem;">' + upload.name + '</span>' +
        '<button class="chip-remove" onclick="app.removeUpload('' + tab + '', '' + key + '')">×</button>' +
        '</div>';
    }).join('');'''

new = '''    chipsContainer.innerHTML = keys.map((key, idx) => {
      const upload = uploads[key];
      const refName = '@' + key;
      return '<div class="input-chip" style="background:#e2e8f0; color:#1e293b;">' +
        '<span>' + refName + '</span>' +
        '<span style="opacity:0.7; font-size:0.75rem;">' + upload.name + '</span>' +
        '<button class="chip-remove" onclick="app.removeUpload(\'' + tab + '\', \'' + key + '\')">×</button>' +
        '</div>';
    }).join('');'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Fixed syntax error')
else:
    print('FAILED: Old string not found')
