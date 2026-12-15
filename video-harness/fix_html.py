with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Read the HTML file
with open('src/web/public/index.html', 'r') as f:
    html_content = f.read()

# Replace the video upload section
old_video_upload = '''        <!-- File Upload Section -->
        <div class="upload-section">
          <h3>📤 Upload Reference File</h3>
          <div class="form-row">
            <label for="genVideoFileUpload">Upload Video (for video→video)</label>
            <input type="file" id="genVideoFileUpload" accept="video/*">
            <div class="upload-hint">Upload a video file to use as a reference for video→video generation.</div>
          </div>
          <div class="form-row">
            <label for="genVideoImage">Source Image (optional, for image→video)</label>
            <input type="file" id="genVideoImage" accept="image/*">
          </div>
        </div>'''

new_video_upload = '''        <!-- Image Upload Section -->
        <div class="upload-section">
          <h3>📤 Upload Reference Image</h3>
          <div class="form-row">
            <label for="genVideoFileUpload">Upload Image</label>
            <input type="file" id="genVideoFileUpload" accept="image/*">
            <div class="upload-hint">Upload an image file to use as a reference for video→video generation.</div>
          </div>
        </div>'''

if old_video_upload in content:
    content = content.replace(old_video_upload, new_video_upload, 1)
    print("Fixed video upload section")
else:
    print("FAILED: Old video upload section not found")

with open('src/web/public/app.js', 'w') as f:
    f.write(content)
