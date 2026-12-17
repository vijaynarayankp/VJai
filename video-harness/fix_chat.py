with open('src/web/public/app.js', 'r') as f:
    content = f.read()

# Find the chat section to replace
start_marker = "  async sendChatMessage() {"
start_idx = content.find(start_marker)
if start_idx == -1:
    print("FAILED: Could not find start marker")
    exit(1)

# Find end of sendChatOnEnter function (ends with "}," before document.addEventListener)
end_idx = content.find("document.addEventListener('DOMContentLoaded'", start_idx)
if end_idx == -1:
    print("FAILED: Could not find end marker")
    exit(1)

new_section = '''  async sendChatMessage() {
    const input = document.getElementById('chat-input');
    const messages = document.getElementById('chat-messages');
    const text = input.value.trim();
    if (!text) return;

    // Add user message to state and UI
    this.state.chatHistory.push({ role: 'user', content: text });
    this.addChatMessage('user', text);
    input.value = '';

    // Show typing indicator
    const typingDiv = document.createElement('div');
    typingDiv.className = 'message ai typing';
    typingDiv.innerHTML = '<div class="message-bubble">AI is thinking...</div>';
    messages.appendChild(typingDiv);
    messages.scrollTop = messages.scrollHeight;

    try {
      const chatMode = document.getElementById('chat-mode')?.value || 'generalist';
      const systemPrompt = this.getSystemPrompt(chatMode);
      const messagesForAPI = [
        { role: 'system', content: systemPrompt },
        ...this.state.chatHistory,
      ];

      const res = await fetch(`${API}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: document.getElementById('settingsDefaultText').value || 'openai/gpt-4o-mini',
          messages: messagesForAPI,
        }),
      });
      const data = await res.json();

      typingDiv.remove();

      const aiText = data.choices?.[0]?.message?.content || 'Sorry, I could not generate a response.';
      this.addChatMessage('ai', aiText);
      this.state.chatHistory.push({ role: 'assistant', content: aiText });
    } catch (err) {
      typingDiv.remove();
      this.addChatMessage('ai', 'Error: ' + err.message);
    }
  },

  addChatMessage(role, text) {
    const messages = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `message ${role}`;
    div.innerHTML = `<div class="message-bubble">${text}</div>`;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  },

  async sendChatOnEnter(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.sendChatMessage();
    }
  },

  async newChat() {
    this.state.chatHistory = [];
    const messages = document.getElementById('chat-messages');
    messages.innerHTML = '<div class="message ai"><div class="message-bubble">Hi! I\'m your AI assistant. I can help with prompts, creative ideas, technical questions, or anything else you need. How can I help?</div></div>';
  },

  async switchChatMode() {
    const select = document.getElementById('chat-mode');
    if (!select) return;
    this.state.chatMode = select.value;
    const modeNames = {
      generalist: 'Generalist',
      gen_wiz: 'Gen-Wiz (Generation Wizard)',
      prompt_generator: 'Prompt Generator',
    };
    const modeName = modeNames[this.state.chatMode] || this.state.chatMode;
    const messages = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'message ai';
    div.innerHTML = '<div class="message-bubble">Switched to <strong>' + modeName + '</strong> mode. How can I help?</div>';
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  },

  getSystemPrompt(mode) {
    const modes = {
      generalist: 'You are a helpful AI assistant for a video/image/audio production harness. Help users write better prompts for media generation. You assist with prompt writing, model selection, and general questions about AI video/image/audio generation. Be concise, friendly, and practical.',
      prompt_generator: 'You are a helpful AI assistant specialized in writing prompts for AI media generation (video, image, audio). Help users craft detailed, effective prompts for tools like Midjourney, Runway, Sora, ElevenLabs, etc. Focus on style, lighting, camera angles, mood, technical parameters, and creative direction.',
      gen_wiz: 'You are Gen-Wiz, an expert AI generation specialist. You help users choose the best OpenRouter models for their video, image, and audio generation tasks. You know the strengths, weaknesses, and typical use cases of models across categories (video, image, audio/speech). You provide:\n1. Model recommendations based on use case (cinematic video, anime images, voice cloning, etc.)\n2. Optimal settings (duration, aspect ratio, seed, negative prompts, etc.)\n3. Experimentation suggestions to improve results\n4. Troubleshooting for generation issues\n\nAlways be specific about model names, settings, and techniques. Be encouraging but honest about limitations.',
    };
    return modes[mode] || modes.generalist;
  },
'''

new_content = content[:start_idx] + new_section + content[end_idx:]

with open('src/web/public/app.js', 'w') as f:
    f.write(new_content)

print('SUCCESS: Chat functions updated')