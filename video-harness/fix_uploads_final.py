with open('src/web/public/index.html', 'r') as f:
    content = f.read()

# Fix Video Generation Upload Section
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

new_video_upload = '''        <!-- Video Reference Upload Section -->
        <div class="upload-section">
          <h3>📤 Upload Reference Video</h3>
          <div class="form-row">
            <input type="file" id="genVideoFileUpload" accept="video/*">
            <div id="genVideoUploadChips" class="input-chips"></div>
            <input type="hidden" id="genVideoUploadsJson" value="{}">
          </div>
        </div>'''

if old_video_upload in content:
    content = content.replace(old_video_upload, new_video_upload, 1)
    print("Fixed video upload section")
else:
    print("FAILED: Old video upload section not found")

# Fix Image Upload Section
old_image_upload = '''        <div class="upload-section">
          <h3>📤 Upload Reference File</h3>
          <div class="form-row">
            <label for="genImageFileUpload">Upload Image</label>
            <input type="file" id="genImageFileUpload" accept="image/*">
          </div>
        </div>'''

new_image_upload = '''        <!-- Image Reference Upload Section -->
        <div class="upload-section">
          <h3>📤 Upload Reference Image</h3>
          <div class="form-row">
            <input type="file" id="genImageFileUpload" accept="image/*">
            <div id="genImageUploadChips" class="input-chips"></div>
            <input type="hidden" id="genImageUploadsJson" value="{}">
          </div>
        </div>'''

if old_image_upload in content:
    content = content.replace(old_image_upload, new_image_upload, 1)
    print("Fixed image upload section")
else:
    print("FAILED: Old image upload section not found")

with open('src/web/public/index.html', 'w') as f:
    f.write(content)
