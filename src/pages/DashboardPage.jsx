import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import SettingsModal from '../components/SettingsModal';
import DocViewer from '../components/DocViewer';
import ChatContainer from '../components/ChatContainer';
import { DEMO_SPEC_NAME, DEMO_SPEC_TEXT } from '../utils/demoSpec';
import {
  loadDocumentsFromDB, loadChunksFromDB, saveDocumentToDB,
  deleteDocumentFromDB, clearAllFromDB, extractTextFromFile,
  chunkText, getEmbeddingsInBatches, getEmbedding,
  findSimilarChunks, generateAnswerStream, extractViaGeminiFiles,
  getUnsupportedFormatInfo, isLegacyOfficeFormat, checkConversionBackend, convertLegacyOfficeFile,
  scopeHistoryToDocument, deriveChatTitle,
  EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, DEFAULT_GENERATION_MODEL
} from '../utils/ragEngine';
import {
  Settings, Upload, FileText, Building2, LogOut,
  ChevronDown, Sun, Moon, User, X, Check, Mail,
  BarChart3, Edit3, Save, Trash2, Layers, Menu, MessageSquarePlus, MessageSquare, AlertCircle
} from 'lucide-react';

const API_KEY_STORAGE_KEY = 'specbot_api_key';
const CHATS_STORAGE_KEY = 'specbot_chats';
const ACTIVE_CHAT_STORAGE_KEY = 'specbot_active_chat_id';
const ACTIVE_UPLOAD_STAGES = ['queued', 'converting', 'extracting', 'indexing'];

const createEmptyChat = (seed = {}) => ({
  id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  title: 'New Chat',
  messages: [],
  activeDocId: seed.activeDocId || '',
  retrievalScope: seed.retrievalScope === 'all' ? 'all' : 'active',
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

// Resolves the chat list + which one is active on first load. Prefers the
// new multi-chat storage; if that's empty but the old single-chat storage
// (from before chats existed) has content, migrates it into one chat rather
// than silently discarding a returning user's conversation.
const loadInitialChatState = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(CHATS_STORAGE_KEY) || 'null');
    if (Array.isArray(stored) && stored.length > 0) {
      const savedActiveId = localStorage.getItem(ACTIVE_CHAT_STORAGE_KEY);
      const active = stored.find(c => c.id === savedActiveId) || stored[0];
      return { chats: stored, activeChatId: active.id };
    }
  } catch { /* fall through to migration/fresh-start below */ }

  try {
    const legacyMessages = JSON.parse(localStorage.getItem('specbot_chat_history') || '[]');
    if (Array.isArray(legacyMessages) && legacyMessages.length > 0) {
      const legacyScope = localStorage.getItem('specbot_retrieval_scope') === 'all' ? 'all' : 'active';
      const migrated = {
        ...createEmptyChat({ retrievalScope: legacyScope }),
        title: deriveChatTitle(legacyMessages),
        messages: legacyMessages,
      };
      return { chats: [migrated], activeChatId: migrated.id };
    }
  } catch { /* fall through to fresh-start below */ }

  const fresh = createEmptyChat();
  return { chats: [fresh], activeChatId: fresh.id };
};

// Profile Modal Component
function ProfileModal({ user, documents, messages, onClose, updateProfile }) {
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(user?.name || '');
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    if (nameValue.trim() && updateProfile) {
      updateProfile(nameValue.trim());
      setEditingName(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  };

  const cardBg = 'var(--white)';
  const borderColor = 'var(--gray-200)';
  const textPrimary = 'var(--gray-900)';
  const textSecondary = 'var(--gray-500)';
  const inputBg = 'var(--gray-50)';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      {/* Backdrop */}
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'var(--backdrop)', backdropFilter: 'blur(4px)' }} />

      {/* Modal Card */}
      <div className="animate-message" style={{
        background: cardBg,
        borderRadius: '20px',
        width: '100%',
        maxWidth: '480px',
        boxShadow: '0 24px 64px rgba(0,0,0,0.25)',
        border: `1px solid ${borderColor}`,
        overflow: 'hidden',
        position: 'relative',
        zIndex: 10,
      }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: `1px solid ${borderColor}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--grad-blue-soft)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px', height: '36px', borderRadius: '10px',
              background: 'var(--primary-100)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <User size={18} color="var(--primary-600)" />
            </div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--primary-900)', margin: 0 }}>
              My Profile
            </h2>
          </div>
          <button onClick={onClose} style={{
            width: '32px', height: '32px', borderRadius: '8px',
            background: 'var(--surface-hover)',
            border: `1px solid ${borderColor}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: textSecondary,
          }}>
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Avatar + Name */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'var(--primary-500)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--on-accent)', fontSize: '24px', fontWeight: 700,
              flexShrink: 0,
              boxShadow: '0 8px 20px rgba(106,168,176,0.4)',
            }}>
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div style={{ flex: 1 }}>
              {editingName ? (
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    value={nameValue}
                    onChange={e => setNameValue(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSave()}
                    autoFocus
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1.5px solid var(--primary-400)',
                      background: inputBg,
                      color: textPrimary,
                      fontSize: '15px',
                      fontWeight: 600,
                      outline: 'none',
                    }}
                  />
                  <button onClick={handleSave} style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'var(--primary-500)',
                    border: 'none',
                    color: 'var(--on-accent)',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '4px',
                    fontSize: '12px', fontWeight: 600,
                  }}>
                    <Save size={13} />
                    Save
                  </button>
                  <button onClick={() => { setEditingName(false); setNameValue(user?.name || ''); }} style={{
                    padding: '8px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: `1px solid ${borderColor}`,
                    color: textSecondary,
                    cursor: 'pointer',
                  }}>
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '18px', fontWeight: 700, color: textPrimary }}>{user?.name || 'User'}</span>
                  {saved && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--success)', fontWeight: 600 }}>
                      <Check size={12} /> Saved
                    </span>
                  )}
                  <button onClick={() => setEditingName(true)} style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: textSecondary, display: 'flex', padding: '2px',
                    borderRadius: '4px',
                  }}>
                    <Edit3 size={14} />
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', color: textSecondary, fontSize: '13px' }}>
                <Mail size={13} />
                {user?.email || 'user@specbot.ai'}
              </div>
            </div>
          </div>

          {/* Divider */}
          <div style={{ height: '1px', background: borderColor }} />

          {/* Stats */}
          <div>
            <h3 style={{ fontSize: '11px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '16px' }}>
              Workspace Statistics
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              {[
                { label: 'Documents Scanned', value: documents.length, icon: FileText, color: 'var(--primary-500)' },
                { label: 'Queries Made', value: messages.filter(m => m.sender === 'user').length, icon: BarChart3, color: 'var(--primary-700)' },
                { label: 'AI Responses', value: messages.filter(m => m.sender === 'ai').length, icon: Building2, color: 'var(--success)' },
              ].map(stat => (
                <div key={stat.label} style={{
                  background: 'var(--surface-hover)',
                  border: `1px solid ${borderColor}`,
                  borderRadius: '12px',
                  padding: '14px',
                  textAlign: 'center',
                }}>
                  <stat.icon size={18} color={stat.color} style={{ marginBottom: '8px' }} />
                  <div style={{ fontSize: '22px', fontWeight: 800, color: textPrimary, marginBottom: '4px' }}>
                    {stat.value}
                  </div>
                  <div style={{ fontSize: '10px', color: textSecondary, lineHeight: 1.3 }}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Account info row */}
          <div style={{ height: '1px', background: borderColor }} />
          <div style={{
            display: 'flex', alignItems: 'center', gap: '10px',
            padding: '12px 16px',
            borderRadius: '10px',
            background: 'var(--primary-50)',
            border: `1px solid ${'var(--primary-200)'}`,
          }}>
            <div style={{
              width: '28px', height: '28px', borderRadius: '50%',
              background: 'var(--primary-100)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Check size={13} color="var(--primary-600)" />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--primary-700)' }}>
                Gemini API Connected
              </div>
              <div style={{ fontSize: '11px', color: textSecondary }}>
                Using Gemini for embedding & generation
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage({ theme, toggleTheme }) {
  const { user, logout, updateProfile } = useAuth();
  const isDark = theme === 'dark';

  const [documents, setDocuments] = useState([]);
  const [allChunks, setAllChunks] = useState([]);
  const [isDocSwitcherOpen, setIsDocSwitcherOpen] = useState(false);

  // --- Multi-chat state ---
  // Document vectors (documents/allChunks above) are shared across every
  // chat — only which document a given chat is scoped to lives per-chat.
  // messages/activeDocId/retrievalScope stay as their own hooks (rather than
  // being derived from `chats` on every read) so the rest of the component
  // — handleSendMessage, the doc switcher, etc. — didn't need rewriting;
  // an effect below syncs their live values into the active chat's record.
  const initialChatState = useState(loadInitialChatState)[0];
  const [chats, setChats] = useState(initialChatState.chats);
  const [activeChatId, setActiveChatId] = useState(initialChatState.activeChatId);
  const initialActiveChat = initialChatState.chats.find(c => c.id === initialChatState.activeChatId) || initialChatState.chats[0];

  const [activeDocId, setActiveDocId] = useState(initialActiveChat?.activeDocId || '');
  const [retrievalScope, setRetrievalScope] = useState(initialActiveChat?.retrievalScope === 'all' ? 'all' : 'active');
  const [messages, setMessages] = useState(initialActiveChat?.messages || []);

  useEffect(() => { localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(chats)); }, [chats]);
  useEffect(() => { if (activeChatId) localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, activeChatId); }, [activeChatId]);

  // Keeps the active chat's saved record in sync with whatever's live on
  // screen — the actual persistence point for messages/activeDocId/scope.
  useEffect(() => {
    if (!activeChatId) return;
    setChats(prev => prev.map(c => c.id === activeChatId
      ? {
          ...c,
          messages,
          activeDocId,
          retrievalScope,
          title: c.title && c.title !== 'New Chat' ? c.title : deriveChatTitle(messages),
          updatedAt: Date.now(),
        }
      : c
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, activeDocId, retrievalScope, activeChatId]);

  // One entry per file in the current upload batch, each carrying its own
  // AbortController so cancelling one file can never touch another's
  // in-flight conversion/extraction/embedding work. `isProcessing` is
  // derived rather than separate state, so it can't drift out of sync with
  // what's actually still running.
  const [uploadQueue, setUploadQueue] = useState([]);
  const isProcessing = uploadQueue.some(q => ACTIVE_UPLOAD_STAGES.includes(q.stage));
  const [isGenerating, setIsGenerating] = useState(false);

  // Uploads that failed to parse — kept in memory only (not IndexedDB) so
  // "Retry with AI extraction" can re-process the original File without
  // asking the user to re-select it. Cleared on reload, which is fine since
  // these aren't real content yet.
  const [failedUploads, setFailedUploads] = useState([]);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDocViewerOpen, setIsDocViewerOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => localStorage.getItem('specbot_sidebar_open') !== 'false');
  useEffect(() => { localStorage.setItem('specbot_sidebar_open', String(isSidebarOpen)); }, [isSidebarOpen]);
  const [hoveredChatId, setHoveredChatId] = useState(null);

  const [apiKey, setApiKey] = useState(() => localStorage.getItem(API_KEY_STORAGE_KEY) || '');
  useEffect(() => {
    if (apiKey) localStorage.setItem(API_KEY_STORAGE_KEY, apiKey);
    else localStorage.removeItem(API_KEY_STORAGE_KEY);
  }, [apiKey]);

  const fileInputRef = useRef(null);
  const isGeneratingRef = useRef(false);

  // Dead models a returning user's localStorage might still have: the whole
  // gemini-2.5-* family (retired for new API keys, 404s) and any "-latest"
  // alias (Google can repoint these to a different, lower-quota model at any
  // time — that's what caused the 2.5-flash-lite default to break). A custom
  // model the user typed in Settings that doesn't match either pattern is
  // left alone.
  const isDeadModel = (model) => !model || /^gemini-2\.5-/.test(model) || /-latest$/.test(model);
  const [ragConfig, setRagConfig] = useState(() => {
    const fallback = { model: DEFAULT_GENERATION_MODEL, topK: 4 };
    try {
      const stored = JSON.parse(localStorage.getItem('specbot_rag_config') || 'null') || fallback;
      if (isDeadModel(stored.model)) {
        stored.model = fallback.model;
      }
      return stored;
    } catch { return fallback; }
  });

  // A document's stored vectors are only usable if they came from the current
  // embedding model at the current dimensionality; anything else (older docs
  // embedded with the retired text-embedding-004, or a partial chunk) is stale.
  const isDocFresh = (doc) => doc.embeddingModel === EMBEDDING_MODEL && doc.embeddingDims === EMBEDDING_DIMENSIONS;
  const isChunkFresh = (chunk) => Array.isArray(chunk.embedding) && chunk.embedding.length === EMBEDDING_DIMENSIONS;

  useEffect(() => {
    const load = async () => {
      try {
        const docs = await loadDocumentsFromDB();
        const chunks = await loadChunksFromDB();
        const freshChunks = chunks.filter(c => {
          const doc = docs.find(d => d.id === c.docId);
          return doc && isDocFresh(doc) && isChunkFresh(c);
        });
        setDocuments(docs);
        setAllChunks(freshChunks);
        // Preserve the active chat's restored document scope if it still
        // refers to a loaded doc; only fall back to the first doc if there
        // was no scope yet (e.g. a chat that never had a doc, or a doc that
        // was since deleted).
        setActiveDocId(prev => (prev && docs.some(d => d.id === prev)) ? prev : (docs[0]?.id || ''));
        if (docs.length > 0) setIsDocViewerOpen(true);

        // Can't re-embed without a key; these stay stale until one is added
        // and the user retriggers indexing (e.g. by re-uploading).
        const staleDocs = docs.filter(d => !isDocFresh(d) && d.text);
        if (apiKey) {
          for (const doc of staleDocs) {
            await reindexDocument(doc);
          }
        }
      } catch (e) { console.error('DB load error:', e); }
    };
    load();
  }, []);

  // Re-embeds a document's stored text with the current model and replaces
  // its chunks, used both for stale (old-model) docs found on load and for
  // any doc a user explicitly asks to re-index.
  const reindexDocument = async (doc) => {
    try {
      const textChunks = chunkText(doc.text);
      const { embeddings, failures } = await getEmbeddingsInBatches(textChunks, apiKey);
      const formattedChunks = textChunks
        .map((str, idx) => ({ id: `${doc.id}_chunk_${idx}_${Date.now()}`, docId: doc.id, docName: doc.name, text: str, index: idx, embedding: embeddings[idx] }))
        .filter(c => Array.isArray(c.embedding));

      if (formattedChunks.length === 0) {
        console.error(`Re-index failed for ${doc.name}: no chunks could be embedded.`);
        return;
      }

      const updatedDoc = { ...doc, chunksCount: formattedChunks.length, embeddingModel: EMBEDDING_MODEL, embeddingDims: EMBEDDING_DIMENSIONS };
      await deleteDocumentFromDB(doc.id);
      await saveDocumentToDB(updatedDoc, formattedChunks);
      setDocuments(prev => prev.map(d => d.id === doc.id ? updatedDoc : d));
      setAllChunks(prev => [...prev.filter(c => c.docId !== doc.id), ...formattedChunks]);

      if (failures.length > 0) {
        console.warn(`Re-indexed ${doc.name} with ${failures.length} chunk(s) skipped:`, failures);
      }
    } catch (e) {
      console.error(`Re-index error for ${doc.name}:`, e);
    }
  };

  useEffect(() => { localStorage.setItem('specbot_rag_config', JSON.stringify(ragConfig)); }, [ragConfig]);

  // Above this many chunks, warn about the API-call/quota cost before firing
  // hundreds of embedding requests unannounced (e.g. a large scanned PDF or a
  // multi-sheet spreadsheet dump).
  const LARGE_CHUNK_WARNING_THRESHOLD = 150;

  // Shared by every upload path (single file, batch upload, demo load): turns
  // already-extracted text into chunks, embeds them, and persists the doc.
  // Keeping this in one place is what lets multi-file upload and the demo
  // button share identical indexing behavior instead of two copies of it.
  // Persistence (IndexedDB write + documents/allChunks state) happens in one
  // shot at the very end, after every chunk has embedded — never
  // incrementally per-chunk. That's what makes cancellation clean: bailing
  // out of the embedding loop early (below) simply means this function
  // returns before ever reaching that write, so a cancelled file leaves
  // zero trace in IndexedDB or app state. There is no separate "remove
  // partial chunks" step because there are never any partial chunks to remove.
  const embedAndSaveDocument = async ({ docIdPrefix, name, type, text, size, signal, onProgress }) => {
    const textChunks = chunkText(text);

    if (textChunks.length > LARGE_CHUNK_WARNING_THRESHOLD) {
      const proceed = window.confirm(
        `"${name}" produced ${textChunks.length} chunks — that's ${textChunks.length} embedding API calls, which may take a while and use a meaningful share of your free-tier quota.\n\nContinue indexing this file?`
      );
      if (!proceed) return { status: 'skipped', name };
    }
    if (signal?.aborted) return { status: 'cancelled', name };

    if (onProgress) onProgress(0, textChunks.length);
    let embeddings, failures;
    try {
      ({ embeddings, failures } = await getEmbeddingsInBatches(textChunks, apiKey, onProgress, signal));
    } catch (e) {
      // signal.aborted, not e.name === 'AbortError': the Gemini SDK's abort
      // rejection is named "GoogleGenerativeAIAbortError", confirmed directly.
      if (signal?.aborted) return { status: 'cancelled', name };
      throw e;
    }
    if (signal?.aborted) return { status: 'cancelled', name };

    const docId = `${docIdPrefix}_${Date.now()}`;
    const formattedChunks = textChunks
      .map((str, idx) => ({ id: `${docId}_chunk_${idx}`, docId, docName: name, text: str, index: idx, embedding: embeddings[idx] }))
      .filter(c => Array.isArray(c.embedding));

    if (formattedChunks.length === 0) {
      return { status: 'failed', name, message: 'All chunks failed to embed. Check your API key and try again.' };
    }

    const newDoc = {
      id: docId, name, type, text, size, uploadDate: Date.now(),
      chunksCount: formattedChunks.length,
      embeddingModel: EMBEDDING_MODEL, embeddingDims: EMBEDDING_DIMENSIONS,
    };
    await saveDocumentToDB(newDoc, formattedChunks);
    setDocuments(prev => [newDoc, ...prev]);
    setAllChunks(prev => [...formattedChunks, ...prev]);
    setActiveDocId(docId);
    setIsDocViewerOpen(true);

    if (failures.length > 0) {
      return { status: 'partial', name, failedCount: failures.length, totalCount: textChunks.length };
    }
    return { status: 'indexed', name, chunkCount: formattedChunks.length };
  };

  const formatUploadResultLine = (r) => {
    if (r.status === 'indexed') return `✓ ${r.name} — ${r.chunkCount} chunks`;
    if (r.status === 'partial') return `⚠ ${r.name} — ${r.totalCount - r.failedCount}/${r.totalCount} chunks embedded (${r.failedCount} failed)`;
    if (r.status === 'skipped') return `– ${r.name} — skipped`;
    return `✕ ${r.name} — failed: ${r.message}`;
  };

  const uploadStageLabel = (item) => {
    switch (item.stage) {
      case 'queued': return 'Queued…';
      case 'converting': return 'Converting document…';
      case 'extracting': return 'Extracting text…';
      case 'indexing': return item.progress.total > 0 ? `Indexing (${item.progress.current}/${item.progress.total} chunks)…` : 'Indexing…';
      case 'cancelling': return 'Cancelling…';
      case 'cancelled': return 'Cancelled';
      case 'done': return 'Indexed';
      case 'failed': return 'Failed';
      default: return '';
    }
  };

  // Indexes every selected file into the same session sequentially (so
  // per-file progress and the quota-size confirm stay meaningful). One bad
  // file never aborts the batch: failures are routed to failedUploads (shown
  // inline in Settings with a reason + suggested fix + AI-extraction retry),
  // while every other file still gets indexed normally.
  const handleUploadFiles = async (fileList) => {
    if (!apiKey) {
      alert('Add your Gemini API key in Settings before uploading a document.');
      setIsSettingsOpen(true);
      return;
    }
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // Each file gets its own AbortController — cancelling one can never
    // reach into another's in-flight conversion/extraction/embedding work,
    // since they don't share a signal.
    const batchStamp = Date.now();
    const queueItems = files.map((file, i) => ({
      id: `upload_${batchStamp}_${i}`,
      file,
      name: file.name,
      index: i + 1,
      total: files.length,
      stage: 'queued',
      progress: { current: 0, total: 0 },
      controller: new AbortController(),
    }));
    setUploadQueue(prev => [...prev, ...queueItems]);

    const partialNotices = [];
    for (const item of queueItems) {
      const { file, id, controller } = item;
      const extension = file.name.split('.').pop().toLowerCase();
      const patchItem = (patch) => setUploadQueue(prev => prev.map(q => q.id === id ? { ...q, ...patch } : q));

      // Cancelled before its turn even came up (queued behind an earlier file).
      if (controller.signal.aborted) {
        patchItem({ stage: 'cancelled' });
        continue;
      }

      try {
        // Legacy binary formats (.doc, .ppt) have no in-browser parser and
        // Gemini's API rejects them outright — convert via the local
        // LibreOffice backend first, so the rest of the pipeline sees a
        // normal .docx/.pptx it already knows how to read.
        let fileToExtract = file;
        if (isLegacyOfficeFormat(extension)) {
          patchItem({ stage: 'converting' });
          const backendStatus = await checkConversionBackend();
          if (!backendStatus.available) {
            const info = getUnsupportedFormatInfo(extension);
            const err = new Error(`"${file.name}" (.${extension}) can't be read locally: ${info.reason}`);
            err.unsupportedFormat = { extension, ...info };
            throw err;
          }
          try {
            fileToExtract = await convertLegacyOfficeFile(file, extension, controller.signal);
          } catch (convErr) {
            if (convErr.name === 'AbortError' || controller.signal.aborted) throw convErr;
            const err = new Error(`Conversion failed for "${file.name}": ${convErr.message}`);
            err.unsupportedFormat = {
              extension,
              reason: convErr.message,
              suggestion: 'Check the file isn\'t corrupted or password-protected, or open it in Word/PowerPoint and Save As → .docx/.pptx.',
              canRetryWithAI: false, // Gemini rejects the raw MIME type too — confirmed, not worth offering.
            };
            throw err;
          }
        }

        patchItem({ stage: 'extracting' });
        const text = await extractTextFromFile(fileToExtract, apiKey, controller.signal);

        patchItem({ stage: 'indexing' });
        const result = await embedAndSaveDocument({
          docIdPrefix: 'doc', name: file.name, type: extension, text, size: file.size,
          signal: controller.signal,
          onProgress: (c, t) => patchItem({ progress: { current: c, total: t } }),
        });

        if (result.status === 'cancelled') {
          patchItem({ stage: 'cancelled' });
        } else if (result.status === 'failed') {
          setFailedUploads(prev => [{
            id: `failed_${Date.now()}_${item.index}`, name: file.name, extension, size: file.size,
            reason: result.message,
            suggestion: 'This looks like an API key or quota issue rather than a file-format problem — check Settings and try uploading again.',
            canRetryWithAI: false, retrying: false, file,
          }, ...prev]);
          patchItem({ stage: 'failed' });
        } else {
          if (result.status === 'partial') partialNotices.push(formatUploadResultLine(result));
          patchItem({ stage: 'done' });
        }
      } catch (e) {
        if (e?.name === 'AbortError' || controller.signal.aborted) {
          patchItem({ stage: 'cancelled' });
          continue;
        }
        console.error('Upload error:', e);
        const info = e.unsupportedFormat || {
          reason: e.message,
          suggestion: 'Check the file isn\'t corrupted or password-protected, or try converting it to PDF, DOCX, or plain text.',
          canRetryWithAI: true,
        };
        setFailedUploads(prev => [{
          id: `failed_${Date.now()}_${item.index}`, name: file.name, extension, size: file.size,
          reason: info.reason, suggestion: info.suggestion, canRetryWithAI: info.canRetryWithAI,
          retrying: false, file,
        }, ...prev]);
        patchItem({ stage: 'failed' });
      }
    }

    // Leave terminal rows (done/cancelled/failed) visible briefly so their
    // final state actually registers, then clear just this batch — a
    // concurrently-started second batch's own rows are untouched.
    const batchIds = new Set(queueItems.map(q => q.id));
    setTimeout(() => {
      setUploadQueue(prev => prev.filter(q => !batchIds.has(q.id) || ACTIVE_UPLOAD_STAGES.includes(q.stage)));
    }, 3000);

    if (partialNotices.length > 0) {
      alert(`Indexed, but some chunks were skipped:\n\n${partialNotices.join('\n')}`);
    }
  };

  // Aborting here ripples through: convertLegacyOfficeFile's fetch rejects
  // (and the server kills its LibreOffice child on the resulting disconnect
  // — see server/index.js), extractTextFromFile's OCR loop stops between
  // pages, and getEmbeddingsInBatches stops between chunks. The 'cancelling'
  // stage is purely a same-tick UI acknowledgment; the loop in
  // handleUploadFiles sets the real terminal 'cancelled' stage once its
  // current await actually unwinds.
  const handleCancelUpload = (id) => {
    setUploadQueue(prev => prev.map(q => {
      if (q.id !== id) return q;
      if (ACTIVE_UPLOAD_STAGES.includes(q.stage)) q.controller.abort();
      return ACTIVE_UPLOAD_STAGES.includes(q.stage) ? { ...q, stage: 'cancelling' } : q;
    }));
  };

  // Re-processes a failed upload through the Gemini Files API instead of the
  // local parser. Meaningfully more quota than local parsing (a file upload
  // plus a generation call), so this always confirms with the user first.
  const handleRetryWithAI = async (failedId) => {
    const entry = failedUploads.find(f => f.id === failedId);
    if (!entry) return;

    const proceed = window.confirm(
      `AI extraction uploads "${entry.name}" to Gemini and asks it to transcribe the content. This uses meaningfully more API quota than local parsing (a file upload plus a generation call), and isn't guaranteed to work for every format.\n\nContinue?`
    );
    if (!proceed) return;

    setFailedUploads(prev => prev.map(f => f.id === failedId ? { ...f, retrying: true } : f));
    try {
      const text = await extractViaGeminiFiles(entry.file, apiKey);
      const result = await embedAndSaveDocument({ docIdPrefix: 'doc', name: entry.name, type: entry.extension, text, size: entry.size });
      if (result.status === 'indexed' || result.status === 'partial') {
        setFailedUploads(prev => prev.filter(f => f.id !== failedId));
        if (result.status === 'partial') {
          alert(formatUploadResultLine(result));
        }
      } else {
        setFailedUploads(prev => prev.map(f => f.id === failedId
          ? { ...f, retrying: false, reason: result.message, canRetryWithAI: false }
          : f));
      }
    } catch (e) {
      console.error('AI extraction retry failed:', e);
      setFailedUploads(prev => prev.map(f => f.id === failedId
        ? { ...f, retrying: false, reason: `AI extraction also failed: ${e.message}`, canRetryWithAI: false }
        : f));
    }
  };

  const handleDismissFailedUpload = (failedId) => {
    setFailedUploads(prev => prev.filter(f => f.id !== failedId));
  };

  const handleLoadDemo = async () => {
    if (!apiKey) {
      alert('Add your Gemini API key in Settings before loading the demo.');
      setIsSettingsOpen(true);
      return;
    }
    const id = `upload_demo_${Date.now()}`;
    const controller = new AbortController();
    const patchItem = (patch) => setUploadQueue(prev => prev.map(q => q.id === id ? { ...q, ...patch } : q));
    setUploadQueue(prev => [...prev, {
      id, name: DEMO_SPEC_NAME, index: 1, total: 1, stage: 'indexing',
      progress: { current: 0, total: 0 }, controller,
    }]);
    try {
      const result = await embedAndSaveDocument({
        docIdPrefix: 'doc_demo', name: DEMO_SPEC_NAME, type: 'md', text: DEMO_SPEC_TEXT, size: DEMO_SPEC_TEXT.length,
        signal: controller.signal,
        onProgress: (c, t) => patchItem({ progress: { current: c, total: t } }),
      });
      if (result.status === 'cancelled') {
        patchItem({ stage: 'cancelled' });
      } else {
        if (result.status === 'partial') {
          alert(`Loaded demo, but ${result.failedCount} of ${result.totalCount} chunk(s) failed after retries and were skipped.`);
        } else if (result.status === 'failed') {
          alert(`Error loading demo: ${result.message}`);
        }
        patchItem({ stage: result.status === 'failed' ? 'failed' : 'done' });
      }
    } catch (e) {
      if (e?.name !== 'AbortError') alert(`Error loading demo: ${e.message}`);
      patchItem({ stage: 'cancelled' });
    } finally {
      setTimeout(() => {
        setUploadQueue(prev => prev.filter(q => q.id !== id || ACTIVE_UPLOAD_STAGES.includes(q.stage)));
      }, 3000);
    }
  };

  const handleDeleteDoc = async (docId) => {
    try {
      await deleteDocumentFromDB(docId);
      setDocuments(prev => prev.filter(d => d.id !== docId));
      setAllChunks(prev => prev.filter(c => c.docId !== docId));
      if (activeDocId === docId) {
        const remaining = documents.filter(d => d.id !== docId);
        if (remaining.length > 0) { setActiveDocId(remaining[0].id); }
        else { setActiveDocId(''); setIsDocViewerOpen(false); }
      }
    } catch (e) { console.error('Delete error:', e); }
  };

  const handleClearAll = async () => {
    try {
      await clearAllFromDB();
      const fresh = createEmptyChat();
      setDocuments([]); setAllChunks([]); setActiveDocId('');
      setMessages([]); setIsDocViewerOpen(false);
      setChats([fresh]);
      setActiveChatId(fresh.id);
    } catch (e) { console.error('Clear error:', e); }
  };

  const handleNewChat = () => {
    // Default to the first available document, same as the app does on first
    // mount — otherwise the document switcher (which only renders when an
    // active doc exists) vanishes and there's no way to pick one for the new chat.
    const defaultDocId = documents[0]?.id || '';
    const fresh = createEmptyChat({ activeDocId: defaultDocId });
    setChats(prev => [fresh, ...prev]);
    setActiveChatId(fresh.id);
    setMessages([]);
    setActiveDocId(defaultDocId);
    setRetrievalScope('active');
    setIsDocViewerOpen(false);
  };

  const handleSwitchChat = (chatId) => {
    if (chatId === activeChatId) return;
    const target = chats.find(c => c.id === chatId);
    if (!target) return;
    setActiveChatId(chatId);
    setMessages(target.messages || []);
    setActiveDocId(target.activeDocId || '');
    setRetrievalScope(target.retrievalScope === 'all' ? 'all' : 'active');
    setIsDocViewerOpen(!!target.activeDocId);
  };

  // Deleting the active chat needs a replacement to switch to — falls back to
  // whatever chat remains, or a brand new one if that was the last chat left.
  const handleDeleteChat = (chatId, e) => {
    e.stopPropagation();
    const target = chats.find(c => c.id === chatId);
    if (!target) return;
    if (!window.confirm(`Delete "${target.title}"? This cannot be undone.`)) return;

    const remaining = chats.filter(c => c.id !== chatId);

    if (chatId !== activeChatId) {
      setChats(remaining);
      return;
    }

    if (remaining.length > 0) {
      const next = remaining[0];
      setChats(remaining);
      setActiveChatId(next.id);
      setMessages(next.messages || []);
      setActiveDocId(next.activeDocId || '');
      setRetrievalScope(next.retrievalScope === 'all' ? 'all' : 'active');
      setIsDocViewerOpen(!!next.activeDocId);
    } else {
      const defaultDocId = documents[0]?.id || '';
      const fresh = createEmptyChat({ activeDocId: defaultDocId });
      setChats([fresh]);
      setActiveChatId(fresh.id);
      setMessages([]);
      setActiveDocId(defaultDocId);
      setRetrievalScope('active');
      setIsDocViewerOpen(false);
    }
  };

  // The SDK's fetch-error message is "Error fetching from <url>: [<status> <statusText>] <reason>" —
  // strip the URL/prefix noise and keep just the actual reason Gemini gave.
  const extractApiErrorReason = (error) => {
    if (!error?.message) return null;
    const match = /\[\d+[^\]]*\]\s*(.+)$/s.exec(error.message);
    return match ? match[1].trim() : error.message;
  };

  // Every GoogleGenerativeAI* error wraps its message in "[GoogleGenerativeAI
  // Error]: ..." — that prefix alone doesn't distinguish an HTTP failure from
  // a purely local one, so strip it for display when showing a raw SDK message.
  const stripSdkErrorPrefix = (message) => (message || '').replace(/^\[GoogleGenerativeAI Error\]:\s*/, '').trim();

  // A response status (429/404/400/...) means the request reached Google and
  // got an HTTP response back — definitely not a network failure. With no
  // status, the SDK still wraps genuine network-layer failures (fetch()
  // itself rejecting — DNS, connectivity, CORS) in a message that always
  // contains "Error fetching from" (confirmed directly in the SDK source).
  // Local validation errors, like validateChatHistory rejecting a malformed
  // history, are thrown before any fetch is attempted and never contain that
  // phrase — those are a code bug, not a connectivity problem, and must not
  // be reported as one.
  const isNetworkFailure = (error) => {
    if (error?.status != null) return false;
    return /error fetching from/i.test(error?.message || '');
  };

  const buildFriendlyError = (error, modelName) => {
    const status = error?.status;
    if (status === 429) {
      return {
        message: `Rate limit reached for "${modelName}" — the free-tier daily limit has been hit. Wait a while, switch to a different model in Settings, or enable billing.`,
        isRateLimit: true, isModelNotFound: false,
      };
    }
    if (status === 404) {
      return {
        message: `"${modelName}" isn't available on your API key (404 — model not found or retired). Switch to a different model in Settings.`,
        isRateLimit: false, isModelNotFound: true,
      };
    }
    if (status === 400) {
      return {
        message: `Request rejected (400): ${extractApiErrorReason(error) || 'bad request.'}`,
        isRateLimit: false, isModelNotFound: false,
      };
    }
    if (status == null) {
      if (isNetworkFailure(error)) {
        return {
          message: 'Network error — could not reach Gemini. Check your connection and try again.',
          isRateLimit: false, isModelNotFound: false,
        };
      }
      // Thrown locally (e.g. SDK request validation) before any request was
      // sent — show what actually broke instead of a misleading network message.
      return {
        message: `Request couldn't be sent: ${stripSdkErrorPrefix(error?.message) || 'unknown error.'}`,
        isRateLimit: false, isModelNotFound: false,
      };
    }
    return {
      message: `Something went wrong generating a response (status ${status}): ${extractApiErrorReason(error) || error?.message || 'unknown error.'}`,
      isRateLimit: false, isModelNotFound: false,
    };
  };

  const handleSendMessage = useCallback(async (queryText) => {
    // setIsGenerating(true) below is async, so a second click/Enter fired in
    // the same tick could slip past an isGenerating check; the ref blocks it
    // synchronously and is the actual guard against firing two API calls.
    if (isGeneratingRef.current || allChunks.length === 0 || !apiKey) return;
    isGeneratingRef.current = true;

    // Scope is applied BEFORE similarity search, not after — with 'active'
    // scope, chunks from every other document are excluded from the
    // candidate pool entirely, so they can never be retrieved no matter how
    // well they'd otherwise match the query.
    const activeDocForScope = documents.find(d => d.id === activeDocId);
    const scopedChunks = retrievalScope === 'active' && activeDocId
      ? allChunks.filter(c => c.docId === activeDocId)
      : allChunks;
    const searchScope = retrievalScope === 'active' && activeDocForScope
      ? { mode: 'active', label: activeDocForScope.name }
      : { mode: 'all', label: `All documents (${documents.length})` };

    // The retrieved excerpts for THIS turn were correctly scoped above, but
    // that alone isn't enough: prior turns still sit in chat history, and if
    // an earlier question was asked in "All documents" mode (or with a
    // different document active), its answer can reference another file's
    // content. Dropping only the stale AI reply isn't enough either — the
    // orphaned user question text alone ("What is this Python lab
    // assignment about?") tells the model that topic exists, and it'll
    // address it unprompted. scopeHistoryToDocument drops each mismatched
    // exchange as an atomic user+AI pair.
    const scopedHistory = retrievalScope === 'active' && activeDocId
      ? scopeHistoryToDocument(messages, activeDocId)
      : messages;

    const userMsgId = `msg_${Date.now()}_user`;
    const userMsg = { id: userMsgId, sender: 'user', text: queryText };
    setMessages(prev => [...prev, userMsg]);
    setIsGenerating(true);
    const aiMsgId = `msg_${Date.now()}_ai`;
    setMessages(prev => [...prev, { id: aiMsgId, sender: 'ai', text: '', sources: [], retrying: null, failed: null, searchScope }]);
    try {
      console.log('[handleSendMessage] scope decision:', JSON.stringify({
        retrievalScope, activeDocId, activeDocName: activeDocForScope?.name,
        allChunksCount: allChunks.length,
        scopedChunksCount: scopedChunks.length,
        scopedChunksDocIds: [...new Set(scopedChunks.map(c => c.docId))],
        scopedChunksDocNames: [...new Set(scopedChunks.map(c => c.docName))],
        scopedHistoryCount: scopedHistory.length,
        scopedHistoryDocIds: [...new Set(scopedHistory.flatMap(m => (m.sources || []).map(s => s.docId)))],
      }, null, 2));
      const queryEmbedding = await getEmbedding(queryText, apiKey);
      const retrievedSources = findSimilarChunks(queryEmbedding, scopedChunks, ragConfig.topK);
      console.log('[handleSendMessage] retrievedSources (going into the prompt):', JSON.stringify(retrievedSources.map(c => ({ docId: c.docId, docName: c.docName, chunkId: c.id, similarity: c.similarity })), null, 2));
      if (retrievedSources.length > 0) { setActiveDocId(retrievedSources[0].docId); setIsDocViewerOpen(true); }
      // scopedHistory (not messages.concat(userMsg)): the current question is
      // already sent as the live prompt below, so including it again as the
      // last "history" turn would duplicate it and could leave history
      // ending in back-to-back 'user' turns, tripping the SDK's strict
      // user/model alternation check — and scopedHistory (rather than the
      // raw messages array) is what keeps prior turns about other documents
      // out of a request that's scoped to just the active one.
      await generateAnswerStream(queryText, retrievedSources, scopedHistory, apiKey, ragConfig.model,
        (streamed) => {
          setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: streamed, sources: retrievedSources, retrying: null } : m));
        },
        ({ attempt, maxAttempts }) => {
          setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, retrying: { attempt, maxAttempts } } : m));
        }
      );
    } catch (e) {
      console.error('[Generation error]', {
        model: ragConfig.model,
        status: e?.status ?? null,
        statusText: e?.statusText ?? null,
        message: e?.message,
        errorDetails: e?.errorDetails ?? null,
        name: e?.name,
        raw: e,
      });
      setMessages(prev => prev.map(m => m.id === aiMsgId
        ? { ...m, text: '', retrying: null, failed: buildFriendlyError(e, ragConfig.model), retryQuery: queryText }
        : m));
    } finally {
      setIsGenerating(false);
      isGeneratingRef.current = false;
    }
  }, [allChunks, apiKey, documents, activeDocId, retrievalScope, messages, ragConfig]);

  // handleSendMessage depends on `messages`, so its identity changes on every
  // streamed chunk — a naive useCallback([handleSendMessage]) here would
  // inherit that same instability and hand every MessageBubble a new
  // onRetryMessage prop on every throttled update, defeating their memo
  // (confirmed: this was measured live, re-rendering EVERY bubble, including
  // already-finished ones unrelated to the message currently streaming).
  // Routing the call through a ref keeps handleRetryMessage's own identity
  // permanently stable while still always invoking the latest logic.
  const handleSendMessageRef = useRef(handleSendMessage);
  handleSendMessageRef.current = handleSendMessage;
  const handleRetryMessage = useCallback((queryText) => {
    if (queryText) handleSendMessageRef.current(queryText);
  }, []);

  const handleOpenSettings = useCallback(() => setIsSettingsOpen(true), []);

  const activeDoc = documents.find(d => d.id === activeDocId);

  const headerBg = 'var(--white)';
  const headerBorder = 'var(--gray-200)';
  const btnBg = 'var(--gray-50)';
  const btnBorder = 'var(--gray-200)';
  const btnColor = 'var(--gray-700)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', background: 'var(--gray-50)', overflow: 'hidden' }}>

      {/* Dashboard Header */}
      <header style={{
        height: '64px',
        background: headerBg,
        borderBottom: `1px solid ${headerBorder}`,
        padding: '0 20px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexShrink: 0, zIndex: 10,
        boxShadow: 'var(--shadow-sm)',
        transition: 'background 0.3s ease',
      }}>
        {/* Top-left: sidebar toggle, settings, theme — icon-only, uniform size */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setIsSidebarOpen(o => !o)}
            title={isSidebarOpen ? 'Hide chat list' : 'Show chat list'}
            style={{
              width: '34px', height: '34px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: '8px',
              background: btnBg, border: `1.5px solid ${btnBorder}`,
              color: btnColor, cursor: 'pointer', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--primary-400)'; e.currentTarget.style.color = 'var(--primary-500)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = btnBorder; e.currentTarget.style.color = btnColor; }}
          >
            <Menu size={16} />
          </button>
          <button
            onClick={() => setIsSettingsOpen(true)}
            title="Settings"
            style={{
              width: '34px', height: '34px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: '8px',
              background: btnBg, border: `1.5px solid ${btnBorder}`,
              color: btnColor, cursor: 'pointer', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--primary-400)'; e.currentTarget.style.color = 'var(--primary-500)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = btnBorder; e.currentTarget.style.color = btnColor; }}
          >
            <Settings size={16} />
          </button>
          <button
            onClick={toggleTheme}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            style={{
              width: '34px', height: '34px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: '8px',
              background: btnBg, border: `1.5px solid ${btnBorder}`,
              color: btnColor, cursor: 'pointer', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--primary-400)'; e.currentTarget.style.color = 'var(--primary-500)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = btnBorder; e.currentTarget.style.color = btnColor; }}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input
            type="file" ref={fileInputRef}
            accept=".pdf,.docx,.doc,.pptx,.ppt,.pages,.odt,.xlsx,.xlsm,.xls,.csv,.txt,.md,.rtf,.json,.html,.htm,.png,.jpg,.jpeg,.webp"
            multiple
            style={{ display: 'none' }}
            onChange={e => {
              if (e.target.files?.length) handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Document switcher: which doc is active (viewer + retrieval scope) */}
          {activeDoc && (
            <div style={{ position: 'relative' }}>
              {isDocSwitcherOpen && (
                <div onClick={() => setIsDocSwitcherOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
              )}
              <button
                onClick={() => setIsDocSwitcherOpen(o => !o)}
                title="Switch active document"
                style={{
                  display: 'flex', alignItems: 'center', gap: '7px',
                  padding: '7px 10px', borderRadius: '8px',
                  background: isDocSwitcherOpen ? 'rgba(14,165,233,0.1)' : btnBg,
                  border: `1.5px solid ${isDocSwitcherOpen ? 'rgba(14,165,233,0.3)' : btnBorder}`,
                  color: btnColor, fontSize: '12px', fontWeight: 600,
                  cursor: 'pointer', transition: 'all 0.2s',
                  position: 'relative', zIndex: 41,
                }}
              >
                <FileText size={14} color="var(--primary-500)" />
                <span style={{ maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeDoc.name}</span>
                <span style={{ fontSize: '10px', background: 'var(--primary-100)', color: 'var(--primary-700)', padding: '1px 6px', borderRadius: '4px', flexShrink: 0, fontWeight: 700 }}>
                  {activeDoc.chunksCount} chunk{activeDoc.chunksCount === 1 ? '' : 's'}
                </span>
                <ChevronDown size={13} style={{ flexShrink: 0, transform: isDocSwitcherOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>

              {isDocSwitcherOpen && (
                <div style={{
                  position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 42,
                  width: '320px', maxHeight: '360px', overflowY: 'auto',
                  background: 'var(--white)',
                  border: `1px solid ${btnBorder}`, borderRadius: '12px',
                  boxShadow: '0 12px 32px rgba(0,0,0,0.18)', padding: '8px',
                }}>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '4px 8px 8px' }}>
                    Indexed Documents ({documents.length})
                  </div>
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      onClick={() => { setActiveDocId(doc.id); setIsDocViewerOpen(true); setIsDocSwitcherOpen(false); }}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                        padding: '8px 10px', borderRadius: '8px', cursor: 'pointer',
                        background: doc.id === activeDocId ? 'var(--primary-50)' : 'transparent',
                        marginBottom: '2px',
                      }}
                      onMouseEnter={e => { if (doc.id !== activeDocId) e.currentTarget.style.background = 'var(--surface-hover)'; }}
                      onMouseLeave={e => { if (doc.id !== activeDocId) e.currentTarget.style.background = 'transparent'; }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden', flex: 1 }}>
                        {doc.id === activeDocId ? <Check size={14} color="var(--primary-500)" style={{ flexShrink: 0 }} /> : <FileText size={14} color="var(--gray-400)" style={{ flexShrink: 0 }} />}
                        <div style={{ overflow: 'hidden' }}>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: doc.id === activeDocId ? 'var(--primary-700)' : 'var(--gray-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {doc.name}
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--gray-400)' }}>{doc.chunksCount} chunks</div>
                        </div>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); if (window.confirm(`Remove "${doc.name}" and its indexed vectors?`)) handleDeleteDoc(doc.id); }}
                        title={`Remove ${doc.name}`}
                        style={{ padding: '4px', borderRadius: '6px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gray-400)', display: 'flex', flexShrink: 0 }}
                        onMouseEnter={e => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.background = 'var(--error-light)'; }}
                        onMouseLeave={e => { e.currentTarget.style.color = 'var(--gray-400)'; e.currentTarget.style.background = 'none'; }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Retrieval scope: which document(s) a question searches */}
          {documents.length > 1 && (
            <div
              title="Choose which documents a question searches"
              style={{
                display: 'flex', alignItems: 'center', padding: '3px',
                background: btnBg, border: `1.5px solid ${btnBorder}`, borderRadius: '9px',
              }}
            >
              {[
                { value: 'active', label: 'This document', icon: FileText },
                { value: 'all', label: 'All documents', icon: Layers },
              ].map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setRetrievalScope(opt.value)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px',
                    padding: '5px 10px', borderRadius: '7px', border: 'none',
                    background: retrievalScope === opt.value ? 'var(--primary-100)' : 'transparent',
                    color: retrievalScope === opt.value ? 'var(--primary-700)' : btnColor,
                    boxShadow: retrievalScope === opt.value ? 'var(--shadow-xs)' : 'none',
                    fontSize: '11px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                  }}
                >
                  <opt.icon size={12} />
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Upload button + per-file progress panel — the button is separate
              from the doc switcher so browsing docs never opens the file
              picker by accident */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessing}
              title="Upload specification file(s) — multiple files supported"
              style={documents.length > 0 ? {
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '7px 10px', borderRadius: '8px',
                background: btnBg, border: `1.5px solid ${btnBorder}`,
                color: btnColor, fontSize: '12px', fontWeight: 600,
                cursor: 'pointer', transition: 'all 0.2s',
                opacity: isProcessing ? 0.5 : 1,
              } : {
                display: 'flex', alignItems: 'center', gap: '7px',
                padding: '7px 14px', borderRadius: '8px',
                background: 'var(--primary-500)',
                border: 'none', color: 'var(--on-accent)', fontSize: '12px', fontWeight: 700,
                cursor: 'pointer', opacity: isProcessing ? 0.6 : 1,
                boxShadow: '0 4px 12px rgba(106,168,176,0.35)',
              }}
            >
              <Upload size={14} />
              {documents.length > 0 ? 'Upload' : 'Upload Specification'}
            </button>

            {uploadQueue.length > 0 && (
              <div style={{
                position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 42,
                width: '300px', maxHeight: '320px', overflowY: 'auto',
                background: 'var(--white)', border: `1px solid ${btnBorder}`, borderRadius: '12px',
                boxShadow: '0 12px 32px rgba(0,0,0,0.18)', padding: '6px',
              }}>
                {uploadQueue.map(item => {
                  const active = ACTIVE_UPLOAD_STAGES.includes(item.stage);
                  return (
                    <div key={item.id} style={{
                      display: 'flex', alignItems: 'center', gap: '8px',
                      padding: '7px 8px', borderRadius: '8px',
                    }}>
                      {active ? (
                        <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--primary-500)', display: 'block', animation: 'pulse 1.5s infinite', flexShrink: 0 }} />
                      ) : item.stage === 'done' ? (
                        <Check size={13} color="var(--success)" style={{ flexShrink: 0 }} />
                      ) : item.stage === 'failed' ? (
                        <AlertCircle size={13} color="var(--error)" style={{ flexShrink: 0 }} />
                      ) : (
                        <X size={13} color="var(--gray-400)" style={{ flexShrink: 0 }} />
                      )}
                      <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{
                          fontSize: '12px', fontWeight: 600, color: 'var(--gray-800)',
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        }}>
                          {item.total > 1 ? `${item.index}/${item.total} ` : ''}{item.name}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--gray-400)' }}>
                          {uploadStageLabel(item)}
                        </div>
                      </div>
                      {active && item.stage !== 'cancelling' && (
                        <button
                          onClick={() => handleCancelUpload(item.id)}
                          title={`Cancel ${item.name}`}
                          style={{
                            padding: '4px', borderRadius: '6px', background: 'none', border: 'none',
                            cursor: 'pointer', color: 'var(--gray-400)', display: 'flex', flexShrink: 0,
                          }}
                          onMouseEnter={e => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.background = 'var(--error-light)'; }}
                          onMouseLeave={e => { e.currentTarget.style.color = 'var(--gray-400)'; e.currentTarget.style.background = 'none'; }}
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Toggle doc viewer */}
          {documents.length > 0 && (
            <button
              onClick={() => setIsDocViewerOpen(!isDocViewerOpen)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '7px 12px', borderRadius: '8px',
                background: isDocViewerOpen ? 'var(--primary-100)' : btnBg,
                border: `1.5px solid ${isDocViewerOpen ? 'var(--primary-300)' : btnBorder}`,
                color: isDocViewerOpen ? 'var(--primary-700)' : btnColor,
                fontSize: '12px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s',
              }}
            >
              <FileText size={14} />
              {isDocViewerOpen ? 'Hide Doc' : 'View Doc'}
            </button>
          )}

          {/* Separator */}
          <div style={{ width: '1px', height: '28px', background: headerBorder, flexShrink: 0 }} />

          {/* Profile + Avatar */}
          <button
            onClick={() => setIsProfileOpen(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '4px 6px', borderRadius: '10px',
              transition: 'background 0.2s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-hover)'}
            onMouseLeave={e => e.currentTarget.style.background = 'none'}
          >
            <div style={{
              width: '32px', height: '32px', borderRadius: '50%',
              background: 'var(--primary-500)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--on-accent)', fontSize: '13px', fontWeight: 700,
              boxShadow: '0 2px 8px rgba(106,168,176,0.35)',
            }}>
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--gray-800)', lineHeight: 1.1 }}>
                {user?.name || 'User'}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--gray-400)' }}>Profile</div>
            </div>
          </button>

          {/* Logout */}
          <button
            onClick={() => logout()}
            title="Logout"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--gray-400)', padding: '5px', borderRadius: '6px',
              display: 'flex', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.background = 'var(--error-light)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--gray-400)'; e.currentTarget.style.background = 'none'; }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {/* Main workspace */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'row', overflow: 'hidden' }}>
        {/* Chat sidebar: New Chat + chat history list */}
        <div style={{
          height: '100%',
          borderRight: isSidebarOpen ? `1px solid ${headerBorder}` : 'none',
          display: 'flex', flexDirection: 'column',
          transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
          width: isSidebarOpen ? '260px' : '0',
          overflow: 'hidden', flexShrink: 0,
          background: 'var(--surface-2)',
        }}>
          <div style={{ width: '260px', height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '14px' }}>
              <button
                onClick={handleNewChat}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '10px 12px', borderRadius: '10px',
                  background: 'var(--primary-500)',
                  border: 'none', color: 'var(--on-accent)', fontSize: '13px', fontWeight: 700,
                  cursor: 'pointer', boxShadow: '0 4px 12px rgba(106,168,176,0.3)',
                }}
              >
                <MessageSquarePlus size={15} />
                New Chat
              </button>
            </div>

            <div style={{ height: '1px', background: headerBorder, margin: '0 14px' }} />

            <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 8px' }}>
              <div style={{
                fontSize: '10px', fontWeight: 700, color: 'var(--gray-500)',
                textTransform: 'uppercase', letterSpacing: '0.07em',
                padding: '14px 6px 6px',
              }}>
                Recent Chats
              </div>
              {[...chats].sort((a, b) => b.updatedAt - a.updatedAt).map(chat => (
                <div
                  key={chat.id}
                  data-chat-row={chat.id}
                  title={chat.title || 'New Chat'}
                  onClick={() => handleSwitchChat(chat.id)}
                  onMouseEnter={() => setHoveredChatId(chat.id)}
                  onMouseLeave={() => setHoveredChatId(prev => (prev === chat.id ? null : prev))}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '8px',
                    padding: '9px 10px', borderRadius: '8px', cursor: 'pointer',
                    marginBottom: '2px',
                    background: chat.id === activeChatId ? 'var(--primary-100)' : 'transparent',
                  }}
                  onMouseOver={e => { if (chat.id !== activeChatId) e.currentTarget.style.background = 'var(--surface-hover)'; }}
                  onMouseOut={e => { if (chat.id !== activeChatId) e.currentTarget.style.background = 'transparent'; }}
                >
                  <MessageSquare size={14} color={chat.id === activeChatId ? 'var(--primary-500)' : 'var(--gray-500)'} style={{ flexShrink: 0 }} />
                  <span style={{
                    flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    fontSize: '13px', fontWeight: chat.id === activeChatId ? 600 : 500,
                    color: chat.id === activeChatId ? 'var(--primary-700)' : 'var(--gray-700)',
                  }}>
                    {chat.title || 'New Chat'}
                  </span>
                  {hoveredChatId === chat.id && chats.length > 0 && (
                    <button
                      onClick={(e) => handleDeleteChat(chat.id, e)}
                      title="Delete chat"
                      style={{
                        padding: '4px', borderRadius: '6px', background: 'none', border: 'none',
                        cursor: 'pointer', color: 'var(--gray-500)', display: 'flex', flexShrink: 0,
                      }}
                      onMouseEnter={e => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.background = 'var(--error-light)'; }}
                      onMouseLeave={e => { e.currentTarget.style.color = 'var(--gray-500)'; e.currentTarget.style.background = 'none'; }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Chat + Doc Viewer — wrapped so their 50/50 split is relative to
            the space remaining after the sidebar, not the whole workspace */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'row', overflow: 'hidden' }}>
          {/* Chat */}
          <div style={{
            height: '100%', display: 'flex', flexDirection: 'column',
            transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
            width: isDocViewerOpen ? '50%' : '100%',
            flexShrink: 0,
          }}>
            <ChatContainer
              messages={messages}
              onSendMessage={handleSendMessage}
              onRetryMessage={handleRetryMessage}
              isGenerating={isGenerating}
              hasDocs={allChunks.length > 0}
              hasApiKey={!!apiKey}
              onOpenSettings={handleOpenSettings}
            />
          </div>

          {/* Doc Viewer */}
          <div style={{
            height: '100%',
            borderLeft: isDocViewerOpen ? `1px solid ${headerBorder}` : 'none',
            display: 'flex', flexDirection: 'column',
            transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
            width: isDocViewerOpen ? '50%' : '0',
            overflow: 'hidden', flexShrink: 0,
          }}>
            <DocViewer document={activeDoc} />
          </div>
        </div>
      </div>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        documents={documents}
        onDeleteDoc={handleDeleteDoc}
        onClearAll={handleClearAll}
        ragConfig={ragConfig}
        onConfigChange={setRagConfig}
        onLoadDemo={handleLoadDemo}
        apiKey={apiKey}
        onApiKeyChange={setApiKey}
        failedUploads={failedUploads}
        onRetryWithAI={handleRetryWithAI}
        onDismissFailedUpload={handleDismissFailedUpload}
      />

      {/* Profile Modal */}
      {isProfileOpen && (
        <ProfileModal
          user={user}
          documents={documents}
          messages={messages}
          onClose={() => setIsProfileOpen(false)}
          updateProfile={updateProfile}
        />
      )}

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 0.6; }
          50% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}
