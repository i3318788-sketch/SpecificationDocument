import React, { useState, useRef, useEffect } from 'react';
import { 
  Send, 
  Bot, 
  User, 
  Bookmark, 
  Sparkles, 
  Copy, 
  Check, 
  AlertCircle,
  BookOpen,
  ArrowRight
} from 'lucide-react';

export default function ChatContainer({
  messages,
  onSendMessage,
  isGenerating,
  apiKey,
  hasDocs,
  onSelectDocAndSource
}) {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const chatEndRef = useRef(null);

  const isKeyValid = apiKey && apiKey.startsWith('AIzaSy');

  // Auto-scroll to bottom of chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || isGenerating || !isKeyValid || !hasDocs) return;
    
    onSendMessage(input.trim());
    setInput('');
  };

  const handleCopy = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const sampleQuestions = [
    "What concrete grade and mix is specified for foundations?",
    "What are the wall insulation requirements and R-values?",
    "Are there any specific plumbing pipe materials or brands mentioned?",
    "What flooring finishes are specified for living areas and bedrooms?"
  ];

  return (
    <div className="w-full md:w-[450px] lg:w-[500px] h-full flex flex-col bg-[#0f172a] overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-gray-900/40">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-indigo-500/10 text-indigo-400 rounded-lg">
            <Bot className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">AI Specification Assistant</h2>
            <p className="text-[10px] text-gray-500">Retrieval-Augmented Chatbot</p>
          </div>
        </div>
      </div>

      {/* Message Area */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 my-auto select-none">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-4 animate-bounce">
              <Sparkles className="w-6 h-6" />
            </div>
            
            <h3 className="text-base font-semibold text-white mb-2">How can I help you today?</h3>
            <p className="text-xs text-gray-400 max-w-xs mb-6">
              Ask any question about concrete mix, brand specifications, thickness, finishes, or electrical schedules in your uploaded document.
            </p>

            {!isKeyValid ? (
              <div className="w-full max-w-sm bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 mb-6 flex items-start gap-3 text-left">
                <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-amber-400">API Key Required</p>
                  <p className="text-[10px] text-amber-500/90 mt-1 leading-relaxed">
                    Please paste your Gemini API Key in the settings sidebar. A key is required to create embeddings and generate answers.
                  </p>
                </div>
              </div>
            ) : !hasDocs ? (
              <div className="w-full max-w-sm bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-4 mb-6 flex items-start gap-3 text-left">
                <BookOpen className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-indigo-400">Upload Specification</p>
                  <p className="text-[10px] text-indigo-300/80 mt-1 leading-relaxed">
                    Upload a specification PDF/TXT file, or click "Load Demo Document" in the sidebar to populate the system.
                  </p>
                </div>
              </div>
            ) : (
              <div className="w-full max-w-sm flex flex-col gap-2">
                <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider text-left pl-1">Suggested Questions</p>
                {sampleQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    onClick={() => onSendMessage(q)}
                    className="w-full p-2.5 text-left text-xs bg-gray-900/60 hover:bg-indigo-600/10 border border-gray-800/80 hover:border-indigo-500/30 rounded-lg text-gray-300 hover:text-white transition duration-150 flex items-center justify-between group cursor-pointer"
                  >
                    <span className="truncate pr-4">{q}</span>
                    <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-indigo-400 transition-opacity flex-shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div 
                  key={msg.id} 
                  className={`flex flex-col gap-1.5 max-w-[85%] animate-message ${
                    isUser ? 'ml-auto items-end' : 'mr-auto items-start'
                  }`}
                >
                  {/* Sender Name/Icon */}
                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 font-semibold uppercase tracking-wider px-1">
                    {isUser ? (
                      <>
                        <span>You</span>
                        <User className="w-3 h-3 text-gray-400" />
                      </>
                    ) : (
                      <>
                        <Bot className="w-3 h-3 text-indigo-400" />
                        <span>AI Assistant</span>
                      </>
                    )}
                  </div>

                  {/* Message Bubble */}
                  <div 
                    className={`relative p-3.5 rounded-2xl text-xs leading-relaxed selection:bg-indigo-500/30 ${
                      isUser 
                        ? 'bg-indigo-600 text-white rounded-tr-none' 
                        : 'bg-gray-900/60 border border-gray-800 text-gray-200 rounded-tl-none shadow-md'
                    }`}
                  >
                    {/* Copy Button for AI Messages */}
                    {!isUser && (
                      <button
                        onClick={() => handleCopy(msg.id, msg.text)}
                        className="absolute right-2.5 top-2.5 p-1 bg-gray-800/80 hover:bg-gray-800 text-gray-400 hover:text-white rounded border border-gray-700/50 transition duration-150"
                        title="Copy message"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    )}

                    {/* Styled Paragraphs */}
                    <div className="whitespace-pre-wrap font-sans pr-4">
                      {msg.text}
                    </div>

                    {/* Retrieved Sources for AI Messages */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-gray-800/60 flex flex-col gap-2">
                        <div className="flex items-center gap-1 text-[9px] font-semibold text-gray-500 uppercase tracking-wider">
                          <Bookmark className="w-3 h-3 text-indigo-400" />
                          <span>Cited Sources ({msg.sources.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.sources.map((src, sIdx) => (
                            <button
                              key={sIdx}
                              onClick={() => onSelectDocAndSource(src.docId, msg.sources)}
                              className="px-2 py-1 bg-gray-800/50 border border-gray-800 hover:border-indigo-500/40 text-gray-400 hover:text-indigo-300 rounded text-[9px] font-mono flex items-center gap-1 transition duration-150 cursor-pointer"
                              title="Click to view and highlight in document viewer"
                            >
                              <span className="truncate max-w-[80px]">{src.docName}</span>
                              <span className="text-[8px] bg-gray-900 text-indigo-400 px-1 rounded font-sans">
                                {Math.round(src.similarity * 100)}%
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            
            {/* Loading/Streaming indicator */}
            {isGenerating && (
              <div className="flex flex-col gap-1.5 max-w-[85%] mr-auto items-start">
                <div className="flex items-center gap-1.5 text-[10px] text-gray-500 font-semibold uppercase tracking-wider px-1">
                  <Bot className="w-3 h-3 text-indigo-400 animate-spin" />
                  <span>Thinking...</span>
                </div>
                <div className="bg-gray-900/60 border border-gray-800 p-4 rounded-2xl rounded-tl-none flex items-center gap-1">
                  <div className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce"></div>
                  <div className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:0.2s]"></div>
                  <div className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:0.4s]"></div>
                </div>
              </div>
            )}
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Input Box */}
      <div className="p-4 border-t border-gray-800 bg-gray-950/20">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isGenerating || !isKeyValid || !hasDocs}
            placeholder={
              !isKeyValid 
                ? "Enter API Key to start chatting..." 
                : !hasDocs 
                  ? "Upload a document to start chatting..." 
                  : "Ask about concrete mix, brand, insulation, etc..."
            }
            className="flex-1 px-4 py-2.5 bg-gray-900 border border-gray-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20 rounded-xl text-xs text-white focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!input.trim() || isGenerating || !isKeyValid || !hasDocs}
            className="p-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition duration-150 disabled:opacity-50 disabled:hover:bg-indigo-600 disabled:cursor-not-allowed cursor-pointer flex-shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
