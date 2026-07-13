import { GoogleGenerativeAI } from "@google/generative-ai";

// 1. DATABASE SETUP (IndexedDB)
const DB_NAME = 'SpecificationRAG_DB';
const DB_VERSION = 1;

export const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        const chunkStore = db.createObjectStore('chunks', { keyPath: 'id' });
        chunkStore.createIndex('docId', 'docId', { unique: false });
      }
    };
    
    request.onsuccess = (event) => {
      resolve(event.target.result);
    };
    
    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
};

export const saveDocumentToDB = async (doc, chunks) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    const docStore = tx.objectStore('documents');
    const chunkStore = tx.objectStore('chunks');
    
    docStore.put(doc);
    chunks.forEach(chunk => {
      chunkStore.put(chunk);
    });
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const loadDocumentsFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('documents', 'readonly');
    const store = tx.objectStore('documents');
    const request = store.getAll();
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const loadChunksFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chunks', 'readonly');
    const store = tx.objectStore('chunks');
    const request = store.getAll();
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const deleteDocumentFromDB = async (docId) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    const docStore = tx.objectStore('documents');
    const chunkStore = tx.objectStore('chunks');
    
    docStore.delete(docId);
    
    const index = chunkStore.index('docId');
    const request = index.openCursor(IDBKeyRange.only(docId));
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const clearAllFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    tx.objectStore('documents').clear();
    tx.objectStore('chunks').clear();
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

// 2. FILE PARSING (PDF + TXT/MD)
export const extractTextFromFile = async (file) => {
  const extension = file.name.split('.').pop().toLowerCase();
  
  if (extension === 'txt' || extension === 'md') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = (err) => reject(err);
      reader.readAsText(file);
    });
  } else if (extension === 'pdf') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const typedarray = new Uint8Array(reader.result);
          
          // Lazy load PDFJS from CDN to bypass Vite bundler worker issues
          if (!window.pdfjsLib) {
            await new Promise((res, rej) => {
              const script = document.createElement('script');
              script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js';
              script.onload = () => {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
                res();
              };
              script.onerror = rej;
              document.head.appendChild(script);
            });
          }

          const pdf = await window.pdfjsLib.getDocument({ data: typedarray }).promise;
          let fullText = '';
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += `[Page ${i}]\n${pageText}\n\n`;
          }
          resolve(fullText.trim());
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  } else {
    throw new Error('Unsupported file format. Please upload PDF, TXT or MD files.');
  }
};

// 3. CHUNKING
export const chunkText = (text, chunkSize = 1000, overlap = 150) => {
  const chunks = [];
  let index = 0;
  
  if (text.length <= chunkSize) {
    return [text.trim()];
  }
  
  while (index < text.length) {
    let end = index + chunkSize;
    
    // Adjust splitting boundaries to avoid cut-off sentences/words
    if (end < text.length) {
      const searchRegion = text.substring(end - overlap, end);
      const lastSentenceBound = searchRegion.lastIndexOf('.');
      const lastNewline = searchRegion.lastIndexOf('\n');
      const lastSpace = searchRegion.lastIndexOf(' ');
      
      if (lastNewline !== -1) {
        end = index + (end - overlap) + lastNewline + 1;
      } else if (lastSentenceBound !== -1) {
        end = index + (end - overlap) + lastSentenceBound + 1;
      } else if (lastSpace !== -1) {
        end = index + (end - overlap) + lastSpace + 1;
      }
    }
    
    const chunk = text.substring(index, end).trim();
    if (chunk.length > 10) {
      chunks.push(chunk);
    }
    index = end - overlap;
    
    if (index >= text.length || end >= text.length) {
      break;
    }
  }
  
  return chunks;
};

// 4. EMBEDDINGS (Gemini)
export const getEmbedding = async (text, apiKey) => {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: "text-embedding-004" });
  const result = await model.embedContent(text);
  return result.embedding.values;
};

export const getEmbeddingsInBatches = async (texts, apiKey, onProgress) => {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: "text-embedding-004" });
  
  const embeddings = [];
  const total = texts.length;
  
  for (let i = 0; i < total; i++) {
    try {
      const result = await model.embedContent(texts[i]);
      embeddings.push(result.embedding.values);
      if (onProgress) {
        onProgress(i + 1, total);
      }
      // Small throttle to avoid hitting model rate limits
      await new Promise(r => setTimeout(r, 60));
    } catch (error) {
      console.error(`Error embedding chunk ${i}:`, error);
      throw new Error(`Failed during vector indexing at chunk ${i + 1}: ${error.message}`);
    }
  }
  return embeddings;
};

// 5. VECTOR SEARCH
export const cosineSimilarity = (vecA, vecB) => {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
};

export const findSimilarChunks = (queryEmbedding, allChunks, topK = 4) => {
  const ranked = allChunks.map(chunk => {
    const score = cosineSimilarity(queryEmbedding, chunk.embedding);
    return { ...chunk, similarity: score };
  });
  
  // Sort by similarity descending
  ranked.sort((a, b) => b.similarity - a.similarity);
  return ranked.slice(0, topK);
};

// 6. GENERATION (STREAMING)
export const generateAnswerStream = async (
  query, 
  contextChunks, 
  chatHistory, 
  apiKey, 
  modelName = 'gemini-2.5-flash', 
  onChunk
) => {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ 
    model: modelName,
    systemInstruction: `You are an expert AI assistant specialized in analyzing construction specification documents for home builders. 
Your goal is to answer the user's questions with maximum precision, relying ONLY on the provided document excerpts.

If the answer is found in the excerpts:
1. Provide a detailed, professional answer.
2. Quote exact numbers, grades, materials, or brands specified in the context.
3. Reference the source file name and pages when answering (e.g. "as specified in [Ex-SpecDocument, Page 5]").
4. Be clear, concise, and structured. Use bullet points where appropriate.

If the answer cannot be found in the provided excerpts:
1. State clearly: "I cannot find this detail in the provided specification document."
2. Suggest what related sections or terms they might look for (e.g., "Please check the plumbing fixtures section or structural drawings").
3. Do NOT make up information, assume details, or hallucinate. Use only the given context.`
  });

  const formattedContext = contextChunks.map((chunk, index) => {
    return `[Excerpt ${index + 1} - File: ${chunk.docName}]:\n${chunk.text}\n---\n`;
  }).join('\n');

  // Format history to match Gemini SDK API: { role: 'user'|'model', parts: [{ text: ... }] }
  const history = chatHistory.slice(-6).map(msg => ({
    role: msg.sender === 'user' ? 'user' : 'model',
    parts: [{ text: msg.text }]
  }));

  const chat = model.startChat({
    history: history,
  });

  const prompt = `Here are the relevant excerpts from the specification document:
${formattedContext}

Question: ${query}`;

  const result = await chat.sendMessageStream(prompt);
  let text = '';
  for await (const chunk of result.stream) {
    const chunkText = chunk.text();
    text += chunkText;
    if (onChunk) {
      onChunk(text);
    }
  }
  return text;
};
