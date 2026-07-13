import React, { useState } from 'react';
import { 
  Key, 
  UploadCloud, 
  FileText, 
  Trash2, 
  Settings, 
  Database, 
  Sparkles, 
  Eye, 
  EyeOff, 
  Check, 
  BookOpen, 
  Sliders,
  AlertCircle
} from 'lucide-react';

export default function Sidebar({
  apiKey,
  onApiKeyChange,
  documents,
  activeDocId,
  onSelectDoc,
  onDeleteDoc,
  onUploadFile,
  isProcessing,
  processingProgress,
  onLoadDemo,
  ragConfig,
  onConfigChange,
  onClearAll
}) {
  const [showKey, setShowKey] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onUploadFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e) => {
    if (e.target.files && e.target.files[0]) {
      onUploadFile(e.target.files[0]);
    }
  };

  const isKeyValid = apiKey && apiKey.startsWith('AIzaSy');

  return (
    <aside className="w-80 h-full flex flex-col bg-[#111827] border-r border-gray-800 text-gray-200">
      {/* Title Header */}
      <div className="p-6 border-b border-gray-800 flex items-center gap-3">
        <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-lg">
          <BookOpen className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">BuilderSpec AI</h1>
          <p className="text-xs text-gray-400">RAG Chatbot & Analyzer</p>
        </div>
      </div>

      {/* API Key Configuration */}
      <div className="p-6 border-b border-gray-800 flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs font-semibold text-gray-400 uppercase tracking-wider">
          <span className="flex items-center gap-1.5"><Key className="w-3.5 h-3.5 text-indigo-400" /> Gemini API Key</span>
          {isKeyValid ? (
            <span className="text-emerald-400 flex items-center gap-0.5"><Check className="w-3 h-3" /> Active</span>
          ) : (
            <span className="text-amber-500 flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Required</span>
          )}
        </div>
        <div className="relative">
          <input
            type={showKey ? "text" : "password"}
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder="AIzaSy..."
            className={`w-full px-3 py-2 bg-gray-900 border ${isKeyValid ? 'border-indigo-600/30' : 'border-gray-700'} rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500 pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-2.5 text-gray-500 hover:text-gray-300"
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <p className="text-[10px] text-gray-500">
          Key is stored locally in your browser. Get one free from Google AI Studio.
        </p>
      </div>

      {/* Upload Zone */}
      <div className="p-6 border-b border-gray-800 flex flex-col gap-4">
        <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
          Upload Specification
        </div>
        
        <div
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          className={`upload-zone flex flex-col items-center justify-center p-6 border-2 border-dashed ${dragActive ? 'border-indigo-500 bg-indigo-900/10' : 'border-gray-700'} rounded-xl cursor-pointer relative`}
        >
          <input
            type="file"
            accept=".pdf,.txt,.md"
            onChange={handleFileInput}
            className="absolute inset-0 opacity-0 cursor-pointer"
            disabled={!isKeyValid || isProcessing}
          />
          <UploadCloud className={`w-8 h-8 ${isProcessing ? 'text-indigo-400 animate-bounce' : 'text-gray-500'}`} />
          <p className="text-xs text-center font-medium mt-3 text-gray-300">
            {isProcessing ? 'Indexing...' : 'Drag & drop or browse'}
          </p>
          <p className="text-[10px] text-gray-500 mt-1">PDF, TXT, or MD files</p>
          
          {!isKeyValid && (
            <div className="absolute inset-0 bg-gray-950/80 backdrop-blur-[1px] flex flex-col items-center justify-center p-4 rounded-xl text-center">
              <Key className="w-5 h-5 text-gray-500 mb-1" />
              <p className="text-[11px] text-gray-400 font-medium">Configure API Key first to unlock upload</p>
            </div>
          )}
        </div>

        {isProcessing && (
          <div className="bg-indigo-950/30 border border-indigo-900/40 p-3 rounded-lg">
            <div className="flex justify-between items-center text-xs text-indigo-300 mb-1.5 font-medium">
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-ping"></span>
                Indexing Document...
              </span>
              <span>{Math.round((processingProgress.current / processingProgress.total) * 100) || 0}%</span>
            </div>
            <div className="w-full bg-gray-800 h-1 rounded-full overflow-hidden">
              <div 
                className="bg-indigo-500 h-full transition-all duration-300"
                style={{ width: `${(processingProgress.current / processingProgress.total) * 100 || 0}%` }}
              ></div>
            </div>
            <p className="text-[9px] text-indigo-400/80 mt-1 font-mono text-right">
              Chunk {processingProgress.current} of {processingProgress.total}
            </p>
          </div>
        )}
      </div>

      {/* Document List */}
      <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between text-xs font-semibold text-gray-400 uppercase tracking-wider">
          <span>Active Specifications</span>
          <span className="bg-gray-800 text-gray-300 px-1.5 py-0.5 rounded text-[10px]">
            {documents.length}
          </span>
        </div>

        {documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center border border-gray-800/40 rounded-xl bg-gray-900/10 flex-1">
            <FileText className="w-8 h-8 text-gray-600 mb-2" />
            <p className="text-xs text-gray-400">No specifications uploaded yet</p>
            
            <button
              onClick={onLoadDemo}
              className="mt-4 px-3 py-1.5 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-400 text-xs font-medium rounded-lg border border-indigo-500/20 transition duration-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Load Demo Document
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                onClick={() => onSelectDoc(doc.id)}
                className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition duration-150 ${
                  activeDocId === doc.id 
                    ? 'bg-indigo-600/10 border-indigo-500/40 text-white' 
                    : 'bg-gray-900/40 border-gray-800/80 hover:bg-gray-800/40 hover:border-gray-700 text-gray-300'
                }`}
              >
                <div className="flex items-center gap-2.5 overflow-hidden pr-2">
                  <FileText className={`w-4 h-4 flex-shrink-0 ${activeDocId === doc.id ? 'text-indigo-400' : 'text-gray-500'}`} />
                  <div className="text-left overflow-hidden">
                    <p className="text-xs font-medium truncate text-gray-200">{doc.name}</p>
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      {(doc.size / 1024).toFixed(1)} KB • {doc.chunksCount} chunks
                    </p>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteDoc(doc.id);
                  }}
                  className="p-1 hover:bg-gray-800 hover:text-red-400 text-gray-500 rounded transition duration-150"
                  title="Remove document"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Advanced Settings & Clear Database */}
      <div className="mt-auto border-t border-gray-800 p-6 bg-gray-950/20">
        <button
          onClick={() => setShowSettings(!showSettings)}
          className="w-full flex items-center justify-between text-xs font-medium text-gray-400 hover:text-white transition duration-150 mb-3"
        >
          <span className="flex items-center gap-1.5"><Settings className="w-4 h-4 text-indigo-400" /> RAG Parameters</span>
          <Sliders className="w-3 h-3" />
        </button>

        {showSettings && (
          <div className="flex flex-col gap-3 py-2 border-b border-gray-800/50 mb-4 animate-message">
            {/* LLM Model Select */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-gray-400 font-semibold uppercase">LLM Model</label>
              <select
                value={ragConfig.model}
                onChange={(e) => onConfigChange({ ...ragConfig, model: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-gray-900 border border-gray-800 rounded text-xs focus:outline-none focus:border-indigo-500 text-white"
              >
                <option value="gemini-2.5-flash">Gemini 2.5 Flash (Fast)</option>
                <option value="gemini-2.5-pro">Gemini 2.5 Pro (Deep)</option>
              </select>
            </div>

            {/* Top K Chunks */}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between items-center text-[10px] text-gray-400 font-semibold uppercase">
                <span>Context Passages (Top K)</span>
                <span className="text-white font-mono">{ragConfig.topK}</span>
              </div>
              <input
                type="range"
                min="2"
                max="8"
                value={ragConfig.topK}
                onChange={(e) => onConfigChange({ ...ragConfig, topK: parseInt(e.target.value) })}
                className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>
          </div>
        )}

        {documents.length > 0 && (
          <button
            onClick={onClearAll}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-red-500/20 hover:bg-red-500/10 text-red-400 text-xs font-medium rounded-lg transition duration-200 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            Clear All Data
          </button>
        )}
      </div>
    </aside>
  );
}
