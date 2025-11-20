// openai_api.js
// OpenAI API Functions
// Handles all API calls to OpenAI services

// ============================================================
// OPENAI FILE API
// ============================================================

// Upload Excel file to OpenAI → returns File ID (file-xxx)
export async function uploadToOpenAI(buffer, filename, key){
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
export async function createVectorStore(key, fileId){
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
export async function createOrGetAssistant(key, vectorStoreId){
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
export async function createThread(key){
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
export async function sendMessageToThread(key, threadId, content){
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
export async function runAssistant(key, threadId, assistantId){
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
export async function waitForRun(key, threadId, runId){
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
export async function getThreadMessages(key, threadId){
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
// OPENAI CHAT COMPLETIONS API
// ============================================================

// Send chat completion request (fallback when no file uploaded)
export async function sendChatCompletion(key, model, messages){
  try{
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 
        'Content-Type':'application/json', 
        'Authorization': 'Bearer ' + key 
      },
      body: JSON.stringify({ model, messages })
    });
    
    if(!resp.ok){
      const errText = await resp.text();
      throw new Error('OpenAI error ' + resp.status + ': ' + errText);
    }
    
    return await resp.json();
  }catch(err){
    throw new Error('Chat completion error: ' + String(err));
  }
}
