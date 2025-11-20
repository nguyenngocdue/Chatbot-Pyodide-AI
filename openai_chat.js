// openai_chat.js
// Handles OpenAI chat UI and logic
// 
// WORKFLOW:
// 
// 1. WHEN USER SENDS REGULAR MESSAGE:
//    - Check if Pyodide preprocessing is enabled (if checkbox is checked)
//    - If Thread exists (file uploaded previously):
//      → Use Assistants API: send message to thread → run assistant → wait for result → display
//    - If no Thread exists:
//      → Use standard Chat Completions API
//
// 2. WHEN USER SENDS EXCEL FILE LINK (.xlsx):
//    Step 1: Fetch file from URL
//    Step 2: Upload entire file to OpenAI File API → receive File ID (file-xxx)
//    Step 3: Wait 3 seconds for OpenAI to process file
//    Step 4: Create Vector Store with File ID → receive Vector Store ID (vs-xxx)
//    Step 5: Wait 3 seconds for vector store to index file
//    Step 6: Create Assistant with file_search tool + Vector Store ID
//    Step 7: Create Thread to start conversation
//    Step 8: Parse file with Pyodide to display preview of first 5 rows
//    → After this, user can ask any questions about the file, AI can read the entire file
//
// 3. APIs USED:
//    - POST /v1/files: Upload file
//    - POST /v1/vector_stores: Create vector store to store and index file
//    - POST /v1/assistants: Create AI assistant with file reading capability
//    - POST /v1/threads: Create conversation thread
//    - POST /v1/threads/{id}/messages: Send message to thread
//    - POST /v1/threads/{id}/runs: Run assistant to process message
//    - GET /v1/threads/{id}/runs/{id}: Check run status
//    - GET /v1/threads/{id}/messages: Get messages from assistant

window.addEventListener('DOMContentLoaded', function(){
console.log('openai_chat.js starting...');

const chatEl = document.getElementById('chat');
const sendBtn = document.getElementById('sendBtn');
const clearBtn = document.getElementById('clearBtn');
const userInput = document.getElementById('userInput');
const apiKeyInput = document.getElementById('apiKey');
const modelSelect = document.getElementById('modelSelect');
const usePyodideCheckbox = document.getElementById('usePyodide');

console.log('Elements found:', {
  chatEl: !!chatEl,
  sendBtn: !!sendBtn,
  clearBtn: !!clearBtn,
  userInput: !!userInput,
  apiKeyInput: !!apiKeyInput,
  modelSelect: !!modelSelect,
  usePyodideCheckbox: !!usePyodideCheckbox
});

let messages = [];
let currentSteps = []; // Store status of currently running steps

// Display progress of each step
function updateStepStatus(stepNum, stepName, status){
  // status: 'running', 'completed', 'error'
  const existing = currentSteps.find(s => s.num === stepNum);
  if(existing){
    existing.status = status;
  } else {
    currentSteps.push({num: stepNum, name: stepName, status});
  }
  renderSteps();
}

function renderSteps(){
  if(currentSteps.length === 0) return;
  
  let stepsHtml = '<div style="border:1px solid #ddd;padding:8px;border-radius:6px;margin:8px 0;background:#f9f9f9">';
  stepsHtml += '<strong>📋 Processing Steps:</strong><br>';
  
  for(const step of currentSteps){
    let icon = '⏳';
    let color = '#666';
    if(step.status === 'completed'){
      icon = '✅';
      color = '#28a745';
    } else if(step.status === 'error'){
      icon = '❌';
      color = '#dc3545';
    } else if(step.status === 'running'){
      icon = '⏳';
      color = '#007bff';
    }
    stepsHtml += `<div style="color:${color};margin:4px 0">${icon} Step ${step.num}: ${step.name}</div>`;
  }
  
  stepsHtml += '</div>';
  
  const lastMsg = chatEl.querySelector('.progress-steps');
  if(lastMsg){
    lastMsg.innerHTML = stepsHtml;
  } else {
    const div = document.createElement('div');
    div.className = 'progress-steps';
    div.innerHTML = stepsHtml;
    chatEl.appendChild(div);
    chatEl.scrollTop = chatEl.scrollHeight;
  }
}

function clearSteps(){
  currentSteps = [];
  const stepsEl = chatEl.querySelector('.progress-steps');
  if(stepsEl) stepsEl.remove();
}

function renderMessages(){
  chatEl.innerHTML = '';
  for(const m of messages){
    const div = document.createElement('div');
    div.className = 'message ' + m.role;
    
    if(m.role === 'user'){
      div.textContent = m.content;
    }else if(m.role === 'assistant'){
      div.textContent = m.content;
    }else{
      div.textContent = m.content;
    }
    chatEl.appendChild(div);
  }
  chatEl.scrollTop = chatEl.scrollHeight;
}

// ============================================================
// HELPER FUNCTIONS
// ============================================================

// Handle local file upload from file input
window.handleLocalFileUpload = async function(buffer, filename){
  const key = (apiKeyInput.value || '').trim();
  if(!key || key.includes('{{')){
    messages.push({role:'system', content: '⚠️ Please enter your OpenAI API key first.'});
    renderMessages();
    return;
  }
  
  messages.push({role:'system', content: '📁 Local file selected: ' + filename});
  renderMessages();
  
  clearSteps();
  try{
    // STEP 1: Upload file
    updateStepStatus(1, 'Uploading local Excel file to OpenAI', 'running');
    const fileData = await uploadToOpenAI(buffer, filename, key);
    window.lastUploadedFileId = fileData.id;
    updateStepStatus(1, `File uploaded (${fileData.id})`, 'completed');
    
    // STEP 2: Wait for processing
    updateStepStatus(2, 'Processing file on OpenAI servers', 'running');
    await new Promise(r => setTimeout(r, 3000));
    updateStepStatus(2, 'File processed successfully', 'completed');
    
    // STEP 3: Create Vector Store
    updateStepStatus(3, 'Creating vector store for file indexing', 'running');
    const vectorStore = await createVectorStore(key, fileData.id);
    
    if(!vectorStore.id || !vectorStore.id.startsWith('vs')){
      updateStepStatus(3, 'Invalid vector store ID', 'error');
      throw new Error('Invalid vector store ID: ' + (vectorStore.id || 'undefined'));
    }
    updateStepStatus(3, `Vector store created (${vectorStore.id})`, 'completed');
    
    // STEP 4: Index file
    updateStepStatus(4, 'Indexing file content in vector store', 'running');
    await new Promise(r => setTimeout(r, 3000));
    updateStepStatus(4, 'File indexed and searchable', 'completed');
    
    // STEP 5: Create Assistant
    updateStepStatus(5, 'Creating AI Assistant with file_search', 'running');
    const assistant = await createOrGetAssistant(key, vectorStore.id);
    window.currentAssistantId = assistant.id;
    updateStepStatus(5, `Assistant created (${assistant.id})`, 'completed');
    
    // STEP 6: Create Thread
    updateStepStatus(6, 'Creating conversation thread', 'running');
    const thread = await createThread(key);
    window.currentThreadId = thread.id;
    updateStepStatus(6, 'Thread ready - you can ask questions!', 'completed');
    
    messages.push({role:'system', content: '✅ Setup complete! You can now ask questions about the Excel file.'});
    renderMessages();
    
  }catch(err){
    updateStepStatus(0, 'Error: ' + String(err), 'error');
    messages.push({role:'system', content: '❌ Error: ' + String(err)});
    renderMessages();
  }
};

// Preprocess text with Pyodide (optional)
async function preprocessWithPyodide(text){
  if(!window.pyodide) return text;
  try{
    pyodide.globals.set('input_text', pyodide.toPy(text));
    const res = await pyodide.runPythonAsync(`
# simple JS-provided text available as input_text
txt = input_text
txt = txt.strip()
txt = txt.replace('\\n\\n','\\n')
txt
`);
    return res.toString();
  }catch(e){
    console.warn('Pyodide preprocess error', e);
    return text;
  } finally{
    try{ await pyodide.runPythonAsync('del input_text'); }catch(e){}
  }
}

// ============================================================
// OPENAI FILE API
// ============================================================

// Upload Excel file to OpenAI → returns File ID (file-xxx)
async function uploadToOpenAI(buffer, filename, key){
  try{
    const formData = new FormData();
    const blob = new Blob([buffer], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    formData.append('file', blob, filename);
    formData.append('purpose', 'assistants');
    
    const resp = await fetch('https://api.openai.com/v1/files', {
      method: 'POST',
      headers: {'Authorization': 'Bearer ' + key},
      body: formData
    });
    
    if(!resp.ok) throw new Error('Upload failed: ' + resp.status);
    const data = await resp.json();
    return data;
  }catch(err){
    throw new Error('OpenAI upload error: ' + String(err));
  }
}

// ============================================================
// OPENAI ASSISTANTS API - VECTOR STORE & ASSISTANT
// ============================================================

// Create Vector Store with File ID → returns Vector Store ID (vs-xxx)
async function createVectorStore(key, fileId){
  try{
    const resp = await fetch('https://api.openai.com/v1/vector_stores', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      },
      body: JSON.stringify({
        name: 'Excel Data Store',
        file_ids: [fileId]
      })
    });
    if(!resp.ok){
      const errText = await resp.text();
      throw new Error('Create vector store failed: ' + resp.status + ' ' + errText);
    }
    return await resp.json();
  }catch(err){
    throw new Error('Vector store error: ' + String(err));
  }
}

// Create Assistant with file_search tool + Vector Store ID
async function createOrGetAssistant(key, vectorStoreId){
  try{
    const resp = await fetch('https://api.openai.com/v1/assistants', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      },
      body: JSON.stringify({
        name: 'Excel Assistant',
        instructions: 'You are a helpful assistant that can read and analyze Excel files. Lists with entries when listing data.',
        model: 'gpt-4.1',
        tools: [{type: 'file_search'}],
        tool_resources: {
          file_search: {
            vector_store_ids: [vectorStoreId]
          }
        }
      })
    });
    if(!resp.ok){
      const errText = await resp.text();
      throw new Error('Create assistant failed: ' + resp.status + ' ' + errText);
    }
    return await resp.json();
  }catch(err){
    throw new Error('Assistant error: ' + String(err));
  }
}

// ============================================================
// OPENAI ASSISTANTS API - THREAD & MESSAGING
// ============================================================

// Create Thread (conversation)
async function createThread(key){
  try{
    const resp = await fetch('https://api.openai.com/v1/threads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      },
      body: JSON.stringify({})
    });
    if(!resp.ok) throw new Error('Create thread failed: ' + resp.status);
    return await resp.json();
  }catch(err){
    throw new Error('Thread creation error: ' + String(err));
  }
}

// Send message to Thread
async function sendMessageToThread(key, threadId, content){
  try{
    const resp = await fetch(`https://api.openai.com/v1/threads/${threadId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      },
      body: JSON.stringify({
        role: 'user',
        content: content
      })
    });
    if(!resp.ok) throw new Error('Send message failed: ' + resp.status);
    return await resp.json();
  }catch(err){
    throw new Error('Message send error: ' + String(err));
  }
}

// Run Assistant to process message in Thread
async function runAssistant(key, threadId, assistantId){
  try{
    const resp = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      },
      body: JSON.stringify({
        assistant_id: assistantId
      })
    });
    if(!resp.ok) throw new Error('Run assistant failed: ' + resp.status);
    return await resp.json();
  }catch(err){
    throw new Error('Run error: ' + String(err));
  }
}

// Wait for Run to complete (polling every second)
async function waitForRun(key, threadId, runId){
  let attempts = 0;
  while(attempts < 60){
    const resp = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs/${runId}`, {
      headers: {
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      }
    });
    if(!resp.ok) throw new Error('Get run status failed: ' + resp.status);
    const run = await resp.json();
    if(run.status === 'completed') return run;
    if(run.status === 'failed' || run.status === 'cancelled' || run.status === 'expired'){
      throw new Error('Run failed with status: ' + run.status);
    }
    await new Promise(r => setTimeout(r, 1000));
    attempts++;
  }
  throw new Error('Run timeout');
}

// Get all messages in Thread
async function getThreadMessages(key, threadId){
  try{
    const resp = await fetch(`https://api.openai.com/v1/threads/${threadId}/messages`, {
      headers: {
        'Authorization': 'Bearer ' + key,
        'OpenAI-Beta': 'assistants=v2'
      }
    });
    if(!resp.ok) throw new Error('Get messages failed: ' + resp.status);
    return await resp.json();
  }catch(err){
    throw new Error('Get messages error: ' + String(err));
  }
}

// ============================================================
// MAIN: HANDLE WHEN USER SENDS MESSAGE
// ============================================================
async function sendMessage(){
  console.log('sendMessage called');
  const raw = (userInput.value || '').trim();
  console.log('raw input:', raw);
  if(!raw) return;
  let content = raw;

  // STEP 1: Check if preprocessing with Pyodide is needed
  if(usePyodideCheckbox.checked){
    content = await preprocessWithPyodide(content);
  }
  console.log('content after preprocess:', content);

  // STEP 2: If user sends .xlsx link → Start upload & create Assistant process
  const xlsxMatch = content.match(/https?:\/\/\S+\.xlsx(\?\S*)?/i);
  if(xlsxMatch && typeof window.handleArrayBuffer === 'function'){
    const url = xlsxMatch[0];
    messages.push({role:'user', content});
    messages.push({role:'system', content: 'Fetching Excel file: ' + url});
    renderMessages();
    try {
      // STEP 2.1: Fetch file from URL
      const resp = await fetch(url);
      if(!resp.ok) throw new Error('Fetch failed: ' + resp.status);
      const buffer = await resp.arrayBuffer();
      
      // STEP 2.2: Upload file to OpenAI and create Assistant
      const key = (apiKeyInput.value || '').trim();
      if(key && !key.includes('{{')){
        clearSteps();
        try{
          const filename = url.split('/').pop().split('?')[0] || 'file.xlsx';
          
          // STEP 1: Upload file
          updateStepStatus(1, 'Uploading Excel file to OpenAI', 'running');
          const fileData = await uploadToOpenAI(buffer, filename, key);
          window.lastUploadedFileId = fileData.id;
          updateStepStatus(1, `File uploaded (${fileData.id})`, 'completed');
          
          // STEP 2: Wait for file processing
          updateStepStatus(2, 'Processing file on OpenAI servers', 'running');
          await new Promise(r => setTimeout(r, 3000));
          updateStepStatus(2, 'File processed successfully', 'completed');
          
          // STEP 3: Create Vector Store
          updateStepStatus(3, 'Creating vector store for file indexing', 'running');
          const vectorStore = await createVectorStore(key, fileData.id);
          console.log('Vector store response:', vectorStore);
          
          if(!vectorStore.id || !vectorStore.id.startsWith('vs')){
            updateStepStatus(3, 'Invalid vector store ID', 'error');
            throw new Error('Invalid vector store ID: ' + (vectorStore.id || 'undefined'));
          }
          updateStepStatus(3, `Vector store created (${vectorStore.id})`, 'completed');
          
          // STEP 4: Index file in vector store
          updateStepStatus(4, 'Indexing file content in vector store', 'running');
          await new Promise(r => setTimeout(r, 3000));
          updateStepStatus(4, 'File indexed and searchable', 'completed');
          
          // STEP 5: Create AI Assistant
          updateStepStatus(5, 'Creating AI Assistant with file_search', 'running');
          const assistant = await createOrGetAssistant(key, vectorStore.id);
          window.currentAssistantId = assistant.id;
          updateStepStatus(5, `Assistant created (${assistant.id})`, 'completed');
          
          // STEP 6: Create Thread
          updateStepStatus(6, 'Creating conversation thread', 'running');
          const thread = await createThread(key);
          window.currentThreadId = thread.id;
          updateStepStatus(6, 'Thread ready - you can ask questions!', 'completed');
          
          messages.push({role:'system', content: '✅ Setup complete! You can now ask questions about the Excel file.'});
          renderMessages();
          
        }catch(uploadErr){
          updateStepStatus(0, 'Error: ' + String(uploadErr), 'error');
          messages.push({role:'system', content: '❌ Error: ' + String(uploadErr)});
          renderMessages();
        }
      }
      
      // STEP 2.3: Parse file with Pyodide to display preview (5 rows)
      await window.handleArrayBuffer(buffer);
      if(window.lastExcelRows){
        const dataStr = JSON.stringify(window.lastExcelRows, null, 2);
        messages.push({role:'system', content: 'Preview (first 5 rows):\n' + dataStr});
      }
      
      renderMessages();
    } catch(e) {
      messages.push({role:'system', content: 'Error fetching Excel: ' + String(e)});
      renderMessages();
    }
    userInput.value = '';
    return;
  }

  messages.push({role:'user', content});
  renderMessages();
  userInput.value = '';

  const key = (apiKeyInput.value || '').trim();
  console.log('API key exists:', !!key, 'has placeholder:', key.includes('{{'));
  if(!key || key.includes('{{')){ 
    alert('Please enter a valid OpenAI API key (key appears empty or placeholder)'); 
    return; 
  }

  // STEP 3: If Thread exists (file uploaded) → Use Assistants API
  console.log('Thread ID:', window.currentThreadId, 'Assistant ID:', window.currentAssistantId);
  if(window.currentThreadId && window.currentAssistantId){
    clearSteps();
    try{
      // STEP 1: Send message to Thread
      updateStepStatus(1, 'Sending your question to AI', 'running');
      await sendMessageToThread(key, window.currentThreadId, content);
      updateStepStatus(1, 'Question sent', 'completed');
      
      // STEP 2: Run Assistant
      updateStepStatus(2, 'AI is analyzing the file', 'running');
      const run = await runAssistant(key, window.currentThreadId, window.currentAssistantId);
      
      // STEP 3: Wait for Assistant to finish processing
      updateStepStatus(3, 'AI is searching and processing', 'running');
      await waitForRun(key, window.currentThreadId, run.id);
      updateStepStatus(3, 'Processing completed', 'completed');
      
      // STEP 4: Retrieve response
      updateStepStatus(4, 'Retrieving response', 'running');
      const threadMessages = await getThreadMessages(key, window.currentThreadId);
      const lastMessage = threadMessages.data[0];
      if(lastMessage && lastMessage.role === 'assistant'){
        const assistantContent = lastMessage.content[0].text.value;
        updateStepStatus(4, 'Response ready', 'completed');
        messages.push({role:'assistant', content: assistantContent});
        renderMessages();
        setTimeout(clearSteps, 2000); // Clear steps after 2 seconds
      }
    }catch(err){
      updateStepStatus(0, 'Error: ' + String(err), 'error');
      messages.push({role:'system', content: '❌ Error: ' + String(err)});
      renderMessages();
    }
    return;
  }

  // STEP 4: Fallback - Use Chat Completions API (if no file uploaded)
  console.log('Using Chat Completions API');
  const model = modelSelect.value || 'gpt-4o-mini';
  console.log('Model:', model);
  
  // Filter out system messages (status messages) - only send user/assistant messages
  const apiMessages = messages.filter(m => m.role === 'user' || m.role === 'assistant');
  console.log('Filtered messages:', apiMessages.length, 'of', messages.length);
  const payload = { model, messages: apiMessages };

  try{
    console.log('Sending request to OpenAI...');
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type':'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify(payload)
    });
    console.log('Response status:', resp.status);
    if(!resp.ok){
      const errText = await resp.text();
      console.error('OpenAI error:', errText);
      throw new Error('OpenAI error ' + resp.status + ': ' + errText);
    }
    const data = await resp.json();
    console.log('Response data:', data);
    const assistant = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content ? data.choices[0].message.content : JSON.stringify(data);
    messages.push({role:'assistant', content: assistant});
    renderMessages();
  }catch(err){
    console.error('Error in sendMessage:', err);
    messages.push({role:'system', content: '❌ Error: ' + String(err)});
    renderMessages();
  }
}

// ============================================================
// EVENT LISTENERS
// ============================================================
// Expose sendMessage globally for debugging/fallbacks
try{
  window.sendMessage = sendMessage;
}catch(e){
  // ignore if sendMessage not yet defined
}

// Fallback delegated click handler: ensures clicks on #sendBtn trigger sendMessage
document.addEventListener('click', function(e){
  try{
    const t = e.target;
    if(!t) return;
    if(t.id === 'sendBtn' || (t.closest && t.closest('#sendBtn'))){
      console.log('Fallback handler: sendBtn clicked via delegation');
      if(typeof window.sendMessage === 'function') window.sendMessage();
    }
  }catch(err){ console.warn('Fallback click handler error', err); }
});
console.log('Setting up event listeners...');
console.log('sendBtn:', sendBtn);
console.log('userInput:', userInput);
console.log('clearBtn:', clearBtn);

if(sendBtn){
  sendBtn.addEventListener('click', function(e){
    console.log('Send button clicked!');
    sendMessage();
  });
  console.log('Send button listener attached');
} else {
  console.error('sendBtn element not found!');
}

if(userInput){
  userInput.addEventListener('keydown', (e)=>{ 
    if(e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ 
      console.log('Ctrl+Enter pressed');
      sendMessage(); 
    }
  });
  console.log('User input listener attached');
} else {
  console.error('userInput element not found!');
}

if(clearBtn){
  clearBtn.addEventListener('click', ()=>{ 
    console.log('Clear button clicked');
    messages = []; 
    renderMessages(); 
  });
  console.log('Clear button listener attached');
} else {
  console.error('clearBtn element not found!');
}

console.log('openai_chat.js loaded successfully');

}); // End of DOMContentLoaded
