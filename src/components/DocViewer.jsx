import React, { useState, useMemo } from 'react';
import { Search, FileText, ChevronLeft, ChevronRight, Bookmark } from 'lucide-react';

export default function DocViewer({ document, activeSources }) {
  const [searchQuery, setSearchQuery] = useState('');
  
  // Escape HTML helper to prevent XSS while allowing styled highlights
  const escapeHtml = (unsafe) => {
    if (!unsafe) return '';
    return unsafe
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  };

  // Helper to escape regex special characters
  const escapeRegExp = (string) => {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  };

  const highlightedContent = useMemo(() => {
    if (!document) return '';
    
    let html = escapeHtml(document.text);

    // Highlight retrieved source chunks
    if (activeSources && activeSources.length > 0) {
      activeSources.forEach((source) => {
        // Only highlight chunks that belong to the currently viewed document
        if (source.docId === document.id) {
          const escapedChunk = escapeHtml(source.text);
          if (html.includes(escapedChunk)) {
            html = html.replaceAll(
              escapedChunk,
              `<mark class="bg-indigo-600/30 border-l-4 border-indigo-500 text-indigo-100 px-1 py-0.5 rounded-r font-medium block my-1 shadow-sm leading-relaxed">${escapedChunk}</mark>`
            );
          } else {
            // Try to match shorter segments if exact large chunk match fails
            const segments = source.text.split('\n').filter(s => s.trim().length > 30);
            segments.forEach(segment => {
              const escapedSegment = escapeHtml(segment.trim());
              if (html.includes(escapedSegment)) {
                html = html.replaceAll(
                  escapedSegment,
                  `<mark class="bg-indigo-600/20 border-b border-indigo-400 text-indigo-200 px-0.5 rounded font-medium">${escapedSegment}</mark>`
                );
              }
            });
          }
        }
      });
    }

    // Highlight search query
    if (searchQuery && searchQuery.trim().length >= 2) {
      try {
        const regex = new RegExp(`(${escapeRegExp(escapeHtml(searchQuery))})`, 'gi');
        html = html.replace(regex, '<mark class="bg-yellow-500/30 border-b-2 border-yellow-500 text-yellow-100 font-bold px-0.5 rounded">$1</mark>');
      } catch (e) {
        console.error("Regex error in highlighter:", e);
      }
    }

    // Replace newlines with HTML breaks
    return html.replace(/\n/g, '<br />');
  }, [document, activeSources, searchQuery]);

  if (!document) {
    return (
      <div className="flex-1 h-full flex flex-col items-center justify-center text-center p-8 bg-[#0b0f19] border-r border-gray-800 text-gray-400">
        <FileText className="w-16 h-16 text-gray-700 mb-4 animate-pulse" />
        <h2 className="text-xl font-semibold text-gray-300">No Document Selected</h2>
        <p className="text-sm text-gray-500 max-w-sm mt-2">
          Select an active specification file from the sidebar, or load the demo document to view details here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 h-full flex flex-col bg-[#0b0f19] border-r border-gray-800 overflow-hidden">
      {/* Header with Search and Info */}
      <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-gray-900/20">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="p-1.5 bg-indigo-500/10 text-indigo-400 rounded">
            <FileText className="w-4 h-4" />
          </div>
          <div className="overflow-hidden text-left">
            <h2 className="text-sm font-semibold text-white truncate" title={document.name}>
              {document.name}
            </h2>
            <p className="text-[10px] text-gray-500">
              {(document.text.length / 1000).toFixed(1)}k characters • {document.chunksCount} chunks
            </p>
          </div>
        </div>

        {/* Local Search Input */}
        <div className="relative w-48 sm:w-64">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search document text..."
            className="w-full pl-8 pr-3 py-1.5 bg-gray-900 border border-gray-800 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20"
          />
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2.5" />
        </div>
      </div>

      {/* RAG Context Notification */}
      {activeSources && activeSources.some(s => s.docId === document.id) && (
        <div className="bg-indigo-650/10 border-b border-indigo-500/10 px-4 py-2 flex items-center gap-2 text-xs text-indigo-300">
          <Bookmark className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
          <span>
            Highlighting <strong>{activeSources.filter(s => s.docId === document.id).length} passages</strong> referenced in the chatbot's response.
          </span>
        </div>
      )}

      {/* Main Document Content */}
      <div className="flex-1 overflow-y-auto p-6 font-mono text-xs leading-relaxed text-gray-300 select-text">
        <div 
          className="max-w-3xl mx-auto bg-gray-900/10 border border-gray-800/30 p-6 sm:p-8 rounded-xl shadow-inner whitespace-pre-wrap selection:bg-indigo-500/30 selection:text-white"
          dangerouslySetInnerHTML={{ __html: highlightedContent }}
        />
      </div>
    </div>
  );
}
