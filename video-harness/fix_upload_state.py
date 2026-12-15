with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Add uploads state after inputs state
old = '''    // Input references per tab: { video: { input1: {...}, input2: {...} }, ... }
    inputs: { video: {}, image: {}, audio: {} },
  },'''

new = '''    // Input references per tab: { video: { input1: {...}, input2: {...} }, ... }
    inputs: { video: {}, image: {}, audio: {} },
    // Uploaded files per tab: { video: { video1: {...} }, image: { image1: {...} } }
    uploads: { video: {}, image: {} },
  },'''

if old in content:
    content = content.replace(old, new, 1)
    with open('src/web/public/app.js', 'w') as f:
        f.write(content)
    print('SUCCESS: Added uploads state')
else:
    print('FAILED: Old string not found')
