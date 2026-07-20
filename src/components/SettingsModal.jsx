import React, { useState } from 'react';
import {
  X, Trash2, Database, Sparkles, Check,
  Sliders, FileText, Eye, EyeOff, Settings, KeyRound, Loader2, AlertTriangle, RefreshCw
} from 'lucide-react';
import { testApiKey, listAvailableModels } from '../utils/ragEngine';

// Pinned, non-"latest" models only — an alias like gemini-flash-latest can be
// repointed by Google at any time to a preview model with a much lower free
// quota, which is what caused the 429s this list is meant to avoid. The
// gemini-2.5-* family was retired for new API keys (404 "no longer available
// to new users"); these are the Gemini 3 replacements.
const PRESET_MODELS = [
  { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (most free-tier headroom)' },
  { value: 'gemini-3-flash', label: 'Gemini 3 Flash (higher quality)' },
  { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (best quality, lowest daily free limit)' },
];

export default function SettingsModal({
  isOpen,
  onClose,
  documents,
  onDeleteDoc,
  onClearAll,
  ragConfig,
  onConfigChange,
  onLoadDemo,
  apiKey,
  onApiKeyChange,
  failedUploads,
  onRetryWithAI,
  onDismissFailedUpload,
}) {
  const [showKey, setShowKey] = useState(false);
  const [keyTest, setKeyTest] = useState({ status: 'idle', message: '' });
  const [modelList, setModelList] = useState({ status: 'idle', models: [], error: '' });

  if (!isOpen) return null;

  const isPresetModel = PRESET_MODELS.some(m => m.value === ragConfig.model);

  const handleKeyChange = (e) => {
    onApiKeyChange(e.target.value);
    setKeyTest({ status: 'idle', message: '' });
  };

  const handleTestKey = async () => {
    setKeyTest({ status: 'testing', message: '' });
    try {
      await testApiKey(apiKey);
      setKeyTest({ status: 'success', message: 'Key works' });
    } catch (e) {
      setKeyTest({ status: 'error', message: e.message || 'Key test failed' });
    }
  };

  const handleRefreshModels = async () => {
    setModelList({ status: 'loading', models: [], error: '' });
    try {
      const models = await listAvailableModels(apiKey);
      setModelList({ status: 'done', models, error: '' });
    } catch (e) {
      setModelList({ status: 'error', models: [], error: e.message || 'Could not fetch models' });
    }
  };

  const modalBg = 'var(--white)';
  const borderColor = 'var(--gray-200)';
  const headerBg = 'var(--grad-blue-soft)';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{ position: 'absolute', inset: 0, background: 'var(--backdrop)', backdropFilter: 'blur(4px)' }}
      />

      {/* Modal */}
      <div
        className="animate-message"
        style={{
          background: modalBg, borderRadius: '20px', width: '100%', maxWidth: '520px',
          boxShadow: '0 24px 64px rgba(0,0,0,0.25)',
          border: `1px solid ${borderColor}`,
          overflow: 'hidden', position: 'relative', zIndex: 10,
        }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px', borderBottom: `1px solid ${borderColor}`,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: headerBg,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'var(--primary-100)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Settings size={18} color="var(--primary-600)" />
            </div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--primary-900)', margin: 0 }}>
              System Configuration
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              width: '32px', height: '32px', borderRadius: '8px',
              background: 'var(--surface-hover)', border: `1px solid ${borderColor}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', color: 'var(--gray-500)', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--gray-100)'; e.currentTarget.style.color = 'var(--gray-800)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface-hover)'; e.currentTarget.style.color = 'var(--gray-500)'; }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '24px', maxHeight: '70vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>

          {/* API Key */}
          <div>
            <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <KeyRound size={12} />
              API Key
            </h3>
            <label className="form-label">Gemini API Key</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={handleKeyChange}
                placeholder="Paste your Gemini API key (AIza...)"
                className="form-input"
                style={{ paddingRight: '40px', width: '100%' }}
                autoComplete="off"
              />
              <button
                type="button"
                onClick={() => setShowKey(s => !s)}
                title={showKey ? 'Hide key' : 'Show key'}
                style={{
                  position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                  padding: '4px', borderRadius: '6px', background: 'none', border: 'none',
                  cursor: 'pointer', color: 'var(--gray-400)', display: 'flex',
                }}
              >
                {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <p style={{ fontSize: '11px', color: 'var(--gray-400)', marginTop: '6px' }}>
              Get a free key at{' '}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary-600)', fontWeight: 600 }}>
                aistudio.google.com
              </a>
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' }}>
              <button
                type="button"
                onClick={handleTestKey}
                disabled={!apiKey || keyTest.status === 'testing'}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  padding: '8px 16px', borderRadius: '8px',
                  background: 'var(--primary-50)', border: '1.5px solid var(--primary-200)',
                  color: 'var(--primary-700)', fontSize: '13px', fontWeight: 600,
                  cursor: (!apiKey || keyTest.status === 'testing') ? 'not-allowed' : 'pointer',
                  opacity: (!apiKey || keyTest.status === 'testing') ? 0.5 : 1,
                }}
              >
                {keyTest.status === 'testing' && <Loader2 size={14} className="spin" />}
                Test key
              </button>
              {keyTest.status === 'success' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 700, color: 'var(--success)' }}>
                  <Check size={14} /> {keyTest.message}
                </span>
              )}
              {keyTest.status === 'error' && (
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--error)' }}>
                  {keyTest.message}
                </span>
              )}
            </div>
          </div>

          {/* Divider */}
          <div style={{ height: '1px', background: 'var(--gray-100)' }} />

          {/* RAG Settings */}
          <div>
            <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Sliders size={12} />
              AI & RAG Parameters
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {/* Model */}
              <div>
                <label className="form-label">Generative Model</label>
                <select
                  value={isPresetModel ? ragConfig.model : '__custom__'}
                  onChange={(e) => {
                    const v = e.target.value;
                    onConfigChange({ ...ragConfig, model: v === '__custom__' ? '' : v });
                  }}
                  className="form-input"
                  style={{ cursor: 'pointer' }}
                >
                  {PRESET_MODELS.map(m => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                  <option value="__custom__">Custom model ID…</option>
                </select>
                {!isPresetModel && (
                  <input
                    type="text"
                    value={ragConfig.model}
                    onChange={(e) => onConfigChange({ ...ragConfig, model: e.target.value })}
                    placeholder="e.g. gemini-2.0-flash-001"
                    className="form-input"
                    style={{ marginTop: '8px' }}
                  />
                )}
              </div>

              {/* TopK */}
              <div>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Context Passages</span>
                  <span style={{ color: 'var(--primary-600)', fontWeight: 700 }}>Top {ragConfig.topK}</span>
                </label>
                <input
                  type="range" min="2" max="8"
                  value={ragConfig.topK}
                  onChange={(e) => onConfigChange({ ...ragConfig, topK: parseInt(e.target.value) })}
                  style={{ width: '100%', marginTop: '12px' }}
                />
              </div>
            </div>

            {/* Refresh available models — hardcoded preset lists go stale
                whenever Google renames/retires a model, so this asks the
                live API what this specific key can actually use. */}
            <div style={{ marginTop: '16px' }}>
              <button
                type="button"
                onClick={handleRefreshModels}
                disabled={!apiKey || modelList.status === 'loading'}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  padding: '7px 14px', borderRadius: '8px',
                  background: 'var(--surface-hover)', border: `1.5px solid ${borderColor}`,
                  color: 'var(--gray-700)', fontSize: '12px', fontWeight: 600,
                  cursor: (!apiKey || modelList.status === 'loading') ? 'not-allowed' : 'pointer',
                  opacity: (!apiKey || modelList.status === 'loading') ? 0.5 : 1,
                }}
              >
                <RefreshCw size={13} className={modelList.status === 'loading' ? 'spin' : ''} />
                {modelList.status === 'loading' ? 'Checking your key…' : 'Refresh available models'}
              </button>

              {modelList.status === 'error' && (
                <p style={{ fontSize: '11px', color: 'var(--error)', marginTop: '8px' }}>{modelList.error}</p>
              )}

              {modelList.status === 'done' && (
                <div style={{ marginTop: '10px', maxHeight: '140px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <p style={{ fontSize: '10px', color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700, marginBottom: '2px' }}>
                    {modelList.models.length} model{modelList.models.length === 1 ? '' : 's'} available to your key
                  </p>
                  {modelList.models.map(m => (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => onConfigChange({ ...ragConfig, model: m.name })}
                      title={`Use ${m.name}`}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                        padding: '6px 10px', borderRadius: '7px', textAlign: 'left',
                        background: ragConfig.model === m.name ? 'var(--primary-50)' : 'var(--gray-50)',
                        border: `1px solid ${ragConfig.model === m.name ? 'var(--primary-300)' : 'var(--gray-200)'}`,
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--gray-800)' }}>{m.name}</span>
                      {ragConfig.model === m.name && <Check size={12} color="var(--primary-600)" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Divider */}
          <div style={{ height: '1px', background: 'var(--gray-100)' }} />

          {/* Indexed Documents */}
          <div>
            <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileText size={12} />
                Indexed Files
              </span>
              <span style={{ background: 'var(--primary-100)', color: 'var(--primary-700)', padding: '2px 8px', borderRadius: '99px', fontSize: '11px', fontWeight: 700 }}>
                {documents.length}
              </span>
            </h3>

            {documents.length === 0 ? (
              <div style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                padding: '32px 16px', textAlign: 'center',
                background: 'var(--gray-50)', borderRadius: '12px',
                border: '1.5px dashed var(--gray-200)',
              }}>
                <FileText size={28} color="var(--gray-300)" style={{ marginBottom: '10px' }} />
                <p style={{ fontSize: '13px', color: 'var(--gray-500)', marginBottom: '12px' }}>
                  No specifications uploaded yet
                </p>
                <button
                  onClick={() => { onLoadDemo(); onClose(); }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '8px',
                    padding: '8px 16px', borderRadius: '8px',
                    background: 'var(--primary-50)', border: '1.5px solid var(--primary-200)',
                    color: 'var(--primary-700)', fontSize: '13px', fontWeight: 600,
                    cursor: 'pointer', transition: 'all 0.2s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--primary-100)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'var(--primary-50)'}
                >
                  <Sparkles size={14} />
                  Load Demo Specification
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '160px', overflowY: 'auto' }}>
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '10px 14px', borderRadius: '10px',
                      background: 'var(--gray-50)', border: '1px solid var(--gray-200)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
                      <FileText size={16} color="var(--primary-500)" style={{ flexShrink: 0 }} />
                      <div style={{ overflow: 'hidden' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--gray-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '220px', margin: 0 }}>
                            {doc.name}
                          </p>
                          <span style={{
                            fontSize: '9px', fontWeight: 700, textTransform: 'uppercase',
                            background: 'var(--primary-100)', color: 'var(--primary-700)',
                            padding: '1px 6px', borderRadius: '4px', flexShrink: 0,
                          }}>
                            {(doc.type || doc.name.split('.').pop() || '').toUpperCase()}
                          </span>
                        </div>
                        <p style={{ fontSize: '10px', color: 'var(--gray-400)', marginTop: '2px' }}>
                          {(doc.size / 1024).toFixed(1)} KB · {doc.chunksCount} chunks
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => onDeleteDoc(doc.id)}
                      style={{
                        padding: '5px', borderRadius: '7px', background: 'none',
                        border: 'none', cursor: 'pointer', color: 'var(--gray-400)',
                        transition: 'all 0.2s', display: 'flex',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.background = 'var(--error-light)'; }}
                      onMouseLeave={e => { e.currentTarget.style.color = 'var(--gray-400)'; e.currentTarget.style.background = 'none'; }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upload Issues */}
          {failedUploads.length > 0 && (
            <>
              <div style={{ height: '1px', background: 'var(--gray-100)' }} />
              <div>
                <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={12} color="var(--error)" />
                  Upload Issues ({failedUploads.length})
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '220px', overflowY: 'auto' }}>
                  {failedUploads.map((f) => (
                    <div
                      key={f.id}
                      style={{
                        padding: '12px 14px', borderRadius: '10px',
                        background: 'var(--error-light)', border: '1px solid var(--error)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--gray-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '200px' }}>
                            {f.name}
                          </span>
                          <span style={{
                            fontSize: '9px', fontWeight: 700, textTransform: 'uppercase',
                            background: 'rgba(239,68,68,0.22)', color: 'var(--error-text)',
                            padding: '1px 6px', borderRadius: '4px', flexShrink: 0,
                          }}>
                            {f.extension}
                          </span>
                        </div>
                        <button
                          onClick={() => onDismissFailedUpload(f.id)}
                          title="Dismiss"
                          style={{ padding: '4px', borderRadius: '6px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gray-400)', display: 'flex', flexShrink: 0 }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <p style={{ fontSize: '11px', color: 'var(--error)', marginTop: '6px', lineHeight: 1.5 }}>
                        {f.reason}
                      </p>
                      <p style={{ fontSize: '11px', color: 'var(--gray-600)', marginTop: '4px', lineHeight: 1.5 }}>
                        <strong>Try this:</strong> {f.suggestion}
                      </p>
                      {f.canRetryWithAI && (
                        <button
                          onClick={() => onRetryWithAI(f.id)}
                          disabled={f.retrying}
                          style={{
                            display: 'flex', alignItems: 'center', gap: '6px', marginTop: '10px',
                            padding: '6px 14px', borderRadius: '8px',
                            background: 'var(--surface-hover)', border: '1.5px solid var(--primary-200)',
                            color: 'var(--primary-700)', fontSize: '12px', fontWeight: 600,
                            cursor: f.retrying ? 'not-allowed' : 'pointer', opacity: f.retrying ? 0.6 : 1,
                          }}
                        >
                          {f.retrying ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                          {f.retrying ? 'Extracting with AI…' : 'Retry with AI extraction'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '16px 24px', borderTop: '1px solid var(--gray-100)',
          display: 'flex', gap: '10px', justifyContent: 'flex-end',
          background: 'var(--gray-50)',
        }}>
          {documents.length > 0 && (
            <button
              onClick={() => { onClearAll(); onClose(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '9px 16px', borderRadius: '10px',
                border: '1.5px solid var(--error)', background: 'var(--surface-hover)',
                color: 'var(--error)', fontSize: '13px', fontWeight: 600,
                cursor: 'pointer', transition: 'all 0.2s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--error-light)'}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--surface-hover)'}
            >
              <Database size={14} />
              Clear All Data
            </button>
          )}
          <button
            onClick={onClose}
            style={{
              padding: '9px 24px', borderRadius: '10px',
              background: 'var(--primary-500)',
              border: 'none', color: 'var(--on-accent)', fontSize: '13px', fontWeight: 700,
              cursor: 'pointer', boxShadow: '0 4px 12px rgba(106,168,176,0.35)',
              transition: 'all 0.2s',
            }}
          >
            Done
          </button>
        </div>
      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .spin { animation: spin 0.8s linear infinite; }
      `}</style>
    </div>
  );
}
