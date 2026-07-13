import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import DocViewer from './components/DocViewer';
import ChatContainer from './components/ChatContainer';
import { DEMO_SPEC_NAME, DEMO_SPEC_TEXT } from './utils/demoSpec';
import {
  loadDocumentsFromDB,
  loadChunksFromDB,
  saveDocumentToDB,
  deleteDocumentFromDB,
  clearAllFromDB,
  extractTextFromFile,
  chunkText,
  getEmbeddingsInBatches,
  getEmbedding,
  findSimilarChunks,
  generateAnswerStream
} from './utils/ragEngine';

export default function App() {
  const [apiKey, setApiKey] = useState(() => {
    return localStorage.getItem('gemini_api_key') || '';
  });

  const [documents, setDocuments] = useState([]);
  const [allChunks, setAllChunks] = useState([]);
  const [activeDocId, setActiveDocId] = useState('');
  const [activeSources, setActiveSources] = useState([]);
  const [messages, setMessages] = useState(() => {
    const saved = localStorage.getItem('builder_spec_chat_history');
    return saved ? JSON.parse(saved) : [];
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState({ current: 0, total: 0 });
  const [isGenerating, setIsGenerating] = useState(false);
  
  const [ragConfig, setRagConfig] = useState(() => {
    const saved = localStorage.getItem('builder_spec_rag_config');
    return saved ? JSON.parse(saved) : { model: 'gemini-2.5-flash', topK: 4 };
  });

  // Load documents and chunks from IndexedDB on startup
  useEffect(() => {
    const loadFromDB = async () => {
      try {
        const docs = await loadDocumentsFromDB();
        const chunks = await loadChunksFromDB();
        setDocuments(docs);
        setAllChunks(chunks);
        if (docs.length > 0) {
          setActiveDocId(docs[0].id);
        }
      } catch (err) {
        console.error("Failed to load databases:", err);
      }
    };
    loadFromDB();
  }, []);

  // Persist configurations
  useEffect(() => {
    localStorage.setItem('builder_spec_rag_config', JSON.stringify(ragConfig));
  }, [ragConfig]);

  // Persist chat messages
  useEffect(() => {
    localStorage.setItem('builder_spec_chat_history', JSON.stringify(messages));
  }, [messages]);

  const handleApiKeyChange = (newKey) => {
    setApiKey(newKey);
    localStorage.setItem('gemini_api_key', newKey);
  };

  // 1. UPLOAD & INDEX DOCUMENT PIPELINE
  const handleUploadFile = async (file) => {
    if (!apiKey) return;
    setIsProcessing(true);
    setProcessingProgress({ current: 0, total: 0 });

    try {
      // Step A: Extract full text client-side
      const text = await extractTextFromFile(file);
      
      // Step B: Segment into chunks
      const textChunks = chunkText(text);
      setProcessingProgress({ current: 0, total: textChunks.length });

      // Step C: Fetch embeddings from Gemini API
      const embeddings = await getEmbeddingsInBatches(
        textChunks, 
        apiKey, 
        (current, total) => {
          setProcessingProgress({ current, total });
        }
      );

      // Step D: Format structures
      const docId = `doc_${Date.now()}`;
      const newDoc = {
        id: docId,
        name: file.name,
        text: text,
        size: file.size,
        uploadDate: Date.now(),
        chunksCount: textChunks.length
      };

      const formattedChunks = textChunks.map((chunkStr, idx) => ({
        id: `${docId}_chunk_${idx}`,
        docId: docId,
        docName: file.name,
        text: chunkStr,
        index: idx,
        embedding: embeddings[idx]
      }));

      // Step E: Store in local DB (IndexedDB)
      await saveDocumentToDB(newDoc, formattedChunks);

      // Step F: Refresh Application State
      setDocuments(prev => [newDoc, ...prev]);
      setAllChunks(prev => [...formattedChunks, ...prev]);
      setActiveDocId(docId);
    } catch (error) {
      console.error("Error processing document:", error);
      alert(`Error indexing file: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 2. LOAD DEMO SPECIFICATION PIPELINE
  const handleLoadDemo = async () => {
    if (!apiKey) {
      alert("Please configure a Gemini API key first before loading the demo specification.");
      return;
    }
    setIsProcessing(true);
    setProcessingProgress({ current: 0, total: 0 });

    try {
      const textChunks = chunkText(DEMO_SPEC_TEXT);
      setProcessingProgress({ current: 0, total: textChunks.length });

      const embeddings = await getEmbeddingsInBatches(
        textChunks,
        apiKey,
        (current, total) => {
          setProcessingProgress({ current, total });
        }
      );

      const docId = `doc_demo_${Date.now()}`;
      const newDoc = {
        id: docId,
        name: DEMO_SPEC_NAME,
        text: DEMO_SPEC_TEXT,
        size: DEMO_SPEC_TEXT.length,
        uploadDate: Date.now(),
        chunksCount: textChunks.length
      };

      const formattedChunks = textChunks.map((chunkStr, idx) => ({
        id: `${docId}_chunk_${idx}`,
        docId: docId,
        docName: DEMO_SPEC_NAME,
        text: chunkStr,
        index: idx,
        embedding: embeddings[idx]
      }));

      await saveDocumentToDB(newDoc, formattedChunks);

      setDocuments(prev => [newDoc, ...prev]);
      setAllChunks(prev => [...formattedChunks, ...prev]);
      setActiveDocId(docId);
    } catch (error) {
      console.error("Error loading demo:", error);
      alert(`Error loading demo specification: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 3. DELETE DOCUMENT PIPELINE
  const handleDeleteDoc = async (docId) => {
    try {
      await deleteDocumentFromDB(docId);
      
      // Update state
      setDocuments(prev => prev.filter(d => d.id !== docId));
      setAllChunks(prev => prev.filter(c => c.docId !== docId));
      
      if (activeDocId === docId) {
        const remaining = documents.filter(d => d.id !== docId);
        setActiveDocId(remaining.length > 0 ? remaining[0].id : '');
        setActiveSources([]);
      }
    } catch (error) {
      console.error("Error deleting doc:", error);
    }
  };

  // 4. CLEAR ALL DATA PIPELINE
  const handleClearAll = async () => {
    if (!window.confirm("Are you sure you want to delete all uploaded specifications and chat history?")) return;
    
    try {
      await clearAllFromDB();
      setDocuments([]);
      setAllChunks([]);
      setActiveDocId('');
      setActiveSources([]);
      setMessages([]);
      localStorage.removeItem('builder_spec_chat_history');
    } catch (err) {
      console.error("Error clearing DB:", err);
    }
  };

  // 5. CHAT QUERY & RAG PIPELINE
  const handleSendMessage = async (queryText) => {
    if (isGenerating || !apiKey || allChunks.length === 0) return;

    // A. Add user's question to chat log
    const userMsgId = `msg_${Date.now()}_user`;
    const userMessage = {
      id: userMsgId,
      sender: 'user',
      text: queryText
    };
    setMessages(prev => [...prev, userMessage]);
    setIsGenerating(true);

    // Create an empty skeleton response for AI stream
    const aiMsgId = `msg_${Date.now()}_ai`;
    const emptyAiMessage = {
      id: aiMsgId,
      sender: 'ai',
      text: '',
      sources: []
    };
    setMessages(prev => [...prev, emptyAiMessage]);

    try {
      // B. Retrieve embedding of user query
      const queryEmbedding = await getEmbedding(queryText, apiKey);

      // C. Perform Vector Search (Cosine Similarity) on all loaded chunks
      const retrievedSources = findSimilarChunks(queryEmbedding, allChunks, ragConfig.topK);
      
      // D. Update state to highlight these sources in the Document Viewer
      setActiveSources(retrievedSources);
      
      // If the retrieved source has a different document, optionally switch viewing document
      if (retrievedSources.length > 0) {
        const bestMatch = retrievedSources[0];
        setActiveDocId(bestMatch.docId);
      }

      // E. Generate answer from Gemini API (streaming output)
      await generateAnswerStream(
        queryText,
        retrievedSources,
        messages.concat(userMessage),
        apiKey,
        ragConfig.model,
        (streamedText) => {
          // Streaming callback
          setMessages(prev => prev.map(m => 
            m.id === aiMsgId 
              ? { ...m, text: streamedText, sources: retrievedSources }
              : m
          ));
        }
      );

    } catch (error) {
      console.error("RAG Error:", error);
      setMessages(prev => prev.map(m => 
        m.id === aiMsgId 
          ? { ...m, text: `⚠️ Error generating answer: ${error.message}. Please verify your API Key and network connection.` }
          : m
      ));
    } finally {
      setIsGenerating(false);
    }
  };

  // Helper when clicking a source bubble inside the chat message
  const handleSelectDocAndSource = (docId, sources) => {
    setActiveDocId(docId);
    setActiveSources(sources);
  };

  const activeDoc = documents.find(d => d.id === activeDocId);

  return (
    <div className="flex h-screen w-screen bg-[#0b0f19] text-white overflow-hidden">
      {/* Sidebar - Handles Key, Document uploads and list */}
      <Sidebar
        apiKey={apiKey}
        onApiKeyChange={handleApiKeyChange}
        documents={documents}
        activeDocId={activeDocId}
        onSelectDoc={setActiveDocId}
        onDeleteDoc={handleDeleteDoc}
        onUploadFile={handleUploadFile}
        isProcessing={isProcessing}
        processingProgress={processingProgress}
        onLoadDemo={handleLoadDemo}
        ragConfig={ragConfig}
        onConfigChange={setRagConfig}
        onClearAll={handleClearAll}
      />

      {/* Main Panel Content Split */}
      <main className="flex-1 h-full flex flex-col md:flex-row overflow-hidden">
        {/* Document Text Viewer (Left Split) */}
        <DocViewer
          document={activeDoc}
          activeSources={activeSources}
        />

        {/* AI Chat Room Panel (Right Split) */}
        <ChatContainer
          messages={messages}
          onSendMessage={handleSendMessage}
          isGenerating={isGenerating}
          apiKey={apiKey}
          hasDocs={allChunks.length > 0}
          onSelectDocAndSource={handleSelectDocAndSource}
        />
      </main>
    </div>
  );
}
