import React, { useState, useRef, useEffect, useCallback, memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Send, Bot, Sparkles, Copy, Check,
  AlertCircle, BookOpen, ArrowRight
} from 'lucide-react';

// Renders the model's markdown-formatted answers (bold terms, bullet lists,
// tables, short headings) using the app's own theme tokens instead of
// react-markdown's unstyled defaults.
const markdownComponents = {
  p: ({ node, ...props }) => <p style={{ margin: '0 0 0.7rem', lineHeight: 1.5 }} {...props} />,
  strong: ({ node, ...props }) => <strong style={{ fontWeight: 700 }} {...props} />,
  ul: ({ node, ...props }) => <ul style={{ margin: '0 0 0.7rem', paddingLeft: '20px', lineHeight: 1.5 }} {...props} />,
  ol: ({ node, ...props }) => <ol style={{ margin: '0 0 0.7rem', paddingLeft: '20px', lineHeight: 1.5 }} {...props} />,
  li: ({ node, ...props }) => <li style={{ marginBottom: '0.4rem' }} {...props} />,
  // More space above than below: a heading should read as attached to the
  // content it introduces, with clear air separating it from what came before.
  h1: ({ node, ...props }) => <h4 style={{ fontSize: '15px', fontWeight: 700, margin: '1.1rem 0 0.3rem' }} {...props} />,
  h2: ({ node, ...props }) => <h4 style={{ fontSize: '14px', fontWeight: 700, margin: '1.1rem 0 0.3rem' }} {...props} />,
  h3: ({ node, ...props }) => <h4 style={{ fontSize: '13.5px', fontWeight: 700, margin: '0.9rem 0 0.25rem' }} {...props} />,
  a: ({ node, ...props }) => <a style={{ color: 'var(--primary-700)', fontWeight: 600 }} target="_blank" rel="noopener noreferrer" {...props} />,
  code: ({ node, ...props }) => <code style={{ fontFamily: "'Courier New', monospace", fontSize: '0.92em', background: 'var(--surface-hover)', padding: '1px 4px', borderRadius: '4px' }} {...props} />,
  table: ({ node, ...props }) => (
    <div style={{ overflowX: 'auto', margin: '4px 0 10px' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '13px' }} {...props} />
    </div>
  ),
  th: ({ node, ...props }) => <th style={{ textAlign: 'left', padding: '6px 10px', border: '1px solid var(--gray-200)', background: 'var(--surface-hover)', fontWeight: 700 }} {...props} />,
  td: ({ node, ...props }) => <td style={{ padding: '6px 10px', border: '1px solid var(--gray-200)', verticalAlign: 'top' }} {...props} />,
};

const aiBubbleBg = 'var(--surface-2)';
const aiBubbleBorder = 'var(--gray-200)';
const aiBubbleText = 'var(--gray-900)';

// One message bubble, memoized. This is the fix for the confirmed hot path:
// with 2 messages in the list, streaming a 3rd re-rendered EVERY bubble on
// EVERY streamed chunk (measured: 5 chunks -> 5 re-renders each, for
// messages that never changed) — because `messages.map()` always re-runs
// its callback, and without memoization every returned element re-renders
// regardless of whether its own data changed. `.map()` preserves the object
// reference for untouched messages (only the streaming message's entry is
// replaced), so React.memo's default shallow-prop comparison is enough to
// skip re-rendering every bubble except the one actually changing.
const MessageBubble = memo(function MessageBubble({ msg, isGenerating, isCopied, onCopy, onRetryMessage, onOpenSettings }) {
  const isUser = msg.sender === 'user';
  return (
    <div
      className="animate-message"
      style={{
        display: 'flex', flexDirection: 'column', gap: '6px',
        maxWidth: '85%',
        marginLeft: isUser ? 'auto' : undefined,
        marginRight: isUser ? undefined : 'auto',
        alignItems: isUser ? 'flex-end' : 'flex-start',
      }}
    >
      {/* Bubble */}
      <div className="msg-bubble" style={{
        position: 'relative',
        padding: '14px 16px',
        borderRadius: isUser ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
        fontSize: '14px', lineHeight: 1.7,
        background: isUser ? 'var(--primary-500)' : aiBubbleBg,
        color: isUser ? 'var(--on-accent)' : aiBubbleText,
        border: isUser ? 'none' : `1px solid ${aiBubbleBorder}`,
        boxShadow: isUser
          ? '0 4px 16px rgba(106,168,176,0.35)'
          : 'var(--shadow-sm)',
      }}>
        {/* Copy button — same style/behavior for both the user's own messages and AI responses */}
        {(!msg.failed && !msg.retrying) && (
          <div style={{ position: 'absolute', right: '10px', top: '10px', display: 'flex', alignItems: 'center' }}>
            {isCopied && (
              <span style={{
                position: 'absolute', top: '-26px', right: 0,
                fontSize: '10px', fontWeight: 700,
                color: 'var(--on-accent)',
                background: 'var(--success)',
                padding: '2px 6px', borderRadius: '5px', whiteSpace: 'nowrap',
                boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
              }}>
                Copied
              </span>
            )}
            <button
              onClick={() => onCopy(msg.id, msg.text)}
              title="Copy"
              style={{
                padding: '4px', borderRadius: '6px',
                background: isUser ? 'rgba(31,41,51,0.12)' : 'var(--gray-100)',
                border: `1px solid ${isUser ? 'rgba(31,41,51,0.22)' : 'var(--gray-200)'}`,
                cursor: 'pointer', color: isUser ? 'var(--on-accent)' : 'var(--gray-400)', display: 'flex',
                transition: 'all 0.2s',
              }}
              className="copy-msg-btn"
              onMouseEnter={e => { if (!isUser) { e.currentTarget.style.background = 'var(--primary-100)'; e.currentTarget.style.color = 'var(--primary-700)'; } }}
              onMouseLeave={e => { if (!isUser) { e.currentTarget.style.background = 'var(--gray-100)'; e.currentTarget.style.color = 'var(--gray-400)'; } }}
            >
              {isCopied ? <Check size={12} color={isUser ? 'var(--on-accent)' : 'var(--success)'} /> : <Copy size={12} />}
            </button>
          </div>
        )}

        <div style={{ whiteSpace: 'pre-wrap', paddingRight: (!msg.failed && !msg.retrying) ? '24px' : undefined }}>
          {msg.failed ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px', color: msg.failed.isRateLimit ? 'var(--warning)' : 'var(--error)' }} />
                <span>{msg.failed.message}</span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {msg.failed.isModelNotFound && (
                  <button
                    onClick={onOpenSettings}
                    style={{
                      alignSelf: 'flex-start',
                      padding: '6px 14px', borderRadius: '8px',
                      background: 'var(--primary-500)', border: 'none',
                      color: 'var(--on-accent)', fontSize: '12px', fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Open Settings
                  </button>
                )}
                <button
                  onClick={() => onRetryMessage(msg.retryQuery)}
                  disabled={isGenerating}
                  style={{
                    alignSelf: 'flex-start',
                    padding: '6px 14px', borderRadius: '8px',
                    background: 'var(--primary-50)', border: '1.5px solid var(--primary-200)',
                    color: 'var(--primary-700)', fontSize: '12px', fontWeight: 600,
                    cursor: isGenerating ? 'not-allowed' : 'pointer', opacity: isGenerating ? 0.5 : 1,
                  }}
                >
                  Retry
                </button>
              </div>
            </div>
          ) : msg.retrying ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--gray-500)', fontStyle: 'italic' }}>
              {[0, 1, 2].map(i => (
                <div key={i} style={{
                  width: '6px', height: '6px', borderRadius: '50%',
                  background: 'var(--primary-400)',
                  animation: `bounce-dots 1.4s ease-in-out ${i * 0.16}s infinite`,
                }} />
              ))}
              Retrying… (attempt {msg.retrying.attempt}/{msg.retrying.maxAttempts})
            </div>
          ) : isUser ? msg.text : (
            <div className="msg-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {msg.text}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

// The message list + thinking indicator, memoized as a unit and separated
// from the input form specifically so typing doesn't touch it — measured:
// with `input` state living in the same component as this list, 15
// keystrokes triggered 90 render events (15x re-renders of every message
// bubble, the list, and the root) for zero actual content change.
const MessageList = memo(function MessageList({ messages, isGenerating, copiedId, onCopy, onRetryMessage, onOpenSettings }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          msg={msg}
          isGenerating={isGenerating}
          isCopied={copiedId === msg.id}
          onCopy={onCopy}
          onRetryMessage={onRetryMessage}
          onOpenSettings={onOpenSettings}
        />
      ))}

      {/* Thinking indicator */}
      {isGenerating && (
        <div className="animate-message" style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '85%', alignItems: 'flex-start' }}>
          <div style={{ fontSize: '10px', color: 'var(--gray-400)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Bot size={10} color="var(--primary-500)" />
            SpecBot AI · Analyzing...
          </div>
          <div style={{
            padding: '16px 20px', borderRadius: '18px 18px 18px 4px',
            background: aiBubbleBg, border: `1px solid ${aiBubbleBorder}`,
            boxShadow: 'var(--shadow-sm)',
            display: 'flex', alignItems: 'center', gap: '6px',
          }}>
            {[0, 1, 2].map(i => (
              <div key={i} style={{
                width: '8px', height: '8px', borderRadius: '50%',
                background: 'var(--primary-400)',
                animation: `bounce-dots 1.4s ease-in-out ${i * 0.16}s infinite`,
              }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

export default function ChatContainer({
  messages,
  onSendMessage,
  onRetryMessage,
  isGenerating,
  hasDocs,
  hasApiKey,
  onOpenSettings,
}) {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || isGenerating || !hasDocs || !hasApiKey) return;
    onSendMessage(input.trim());
    setInput('');
  };

  // Stable reference (empty deps) so it never breaks MessageList's memoization.
  const handleCopy = useCallback((id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const sampleQuestions = [
    "What concrete grade is specified for foundations?",
    "What are the wall insulation requirements and R-values?",
    "Are there specific plumbing pipe materials mentioned?",
    "What flooring finishes are specified for living areas?",
  ];

  const inputBorder = 'var(--gray-200)';
  const inputBg = 'var(--white)';
  const inputText = 'var(--gray-900)';

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--gray-50)', overflow: 'hidden' }}>
      {/* Message Area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        <div style={{ maxWidth: '720px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px', minHeight: '100%' }}>

          {!hasApiKey && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
              padding: '14px 18px', borderRadius: '12px',
              background: 'var(--warning-light)',
              border: '1.5px solid var(--warning-text)',
              color: 'var(--warning-text)',
            }}>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>
                Add your Gemini API key in Settings to start
              </span>
              <button
                onClick={onOpenSettings}
                style={{
                  flexShrink: 0, padding: '7px 14px', borderRadius: '8px',
                  background: 'var(--warning-text)', border: 'none', color: 'var(--on-warning)',
                  fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Open Settings
              </button>
            </div>
          )}

          {messages.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '40px 20px', margin: 'auto 0' }}>
              <div style={{
                width: '64px', height: '64px', borderRadius: '20px',
                background: 'var(--grad-blue-soft)',
                border: '1px solid var(--primary-200)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                marginBottom: '20px',
              }}>
                <Sparkles size={28} color="var(--primary-500)" />
              </div>

              <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '20px', fontWeight: 700, color: 'var(--primary-900)', marginBottom: '8px' }}>
                How can I assist you today?
              </h3>
              <p style={{ fontSize: '14px', color: 'var(--gray-500)', maxWidth: '340px', marginBottom: '32px', lineHeight: 1.7 }}>
                Ask questions about concrete mix, material brands, insulation specs, or any detail from your uploaded specification document.
              </p>

              {!hasDocs ? (
                <div style={{
                  background: 'var(--primary-50)', border: '1.5px solid var(--primary-200)',
                  borderRadius: '14px', padding: '16px 20px', maxWidth: '360px',
                  display: 'flex', alignItems: 'flex-start', gap: '12px', textAlign: 'left',
                }}>
                  <BookOpen size={18} color="var(--primary-500)" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--primary-700)', marginBottom: '4px' }}>Upload a Specification</p>
                    <p style={{ fontSize: '12px', color: 'var(--primary-600)', lineHeight: 1.6 }}>
                      Upload PDF, Word, Excel/CSV, TXT, MD, RTF, JSON, HTML, or image files using the button above to start analyzing. Multiple files can be indexed into the same session.
                    </p>
                  </div>
                </div>
              ) : (
                <div style={{ width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <p style={{ fontSize: '11px', fontWeight: 700, color: 'var(--gray-400)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '4px' }}>
                    Suggested Questions
                  </p>
                  {sampleQuestions.map((q, idx) => (
                    <button
                      key={idx}
                      onClick={() => !isGenerating && hasApiKey && onSendMessage(q)}
                      disabled={isGenerating || !hasApiKey}
                      style={{
                        width: '100%', padding: '12px 16px', textAlign: 'left',
                        background: aiBubbleBg, border: `1.5px solid ${aiBubbleBorder}`,
                        borderRadius: '12px', fontSize: '13px', color: 'var(--gray-700)',
                        cursor: (isGenerating || !hasApiKey) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        gap: '12px', transition: 'all 0.2s', fontWeight: 500,
                        opacity: (isGenerating || !hasApiKey) ? 0.5 : 1,
                      }}
                      onMouseEnter={e => { if (!isGenerating && hasApiKey) { e.currentTarget.style.borderColor = 'var(--primary-300)'; e.currentTarget.style.background = 'var(--primary-50)'; e.currentTarget.style.color = 'var(--primary-700)'; } }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = aiBubbleBorder; e.currentTarget.style.background = aiBubbleBg; e.currentTarget.style.color = 'var(--gray-700)'; }}
                    >
                      <span>{q}</span>
                      <ArrowRight size={14} style={{ flexShrink: 0, color: 'var(--primary-400)' }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <MessageList
              messages={messages}
              isGenerating={isGenerating}
              copiedId={copiedId}
              onCopy={handleCopy}
              onRetryMessage={onRetryMessage}
              onOpenSettings={onOpenSettings}
            />
          )}
          <div ref={chatEndRef} />
        </div>
      </div>

      {/* Input — floats directly over the chat background, no surrounding box/bar */}
      <div style={{ padding: '16px 20px 20px' }}>
        <form onSubmit={handleSubmit} style={{ maxWidth: '720px', margin: '0 auto', display: 'flex', gap: '10px' }}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isGenerating || !hasDocs || !hasApiKey}
            placeholder="Ask something"
            style={{
              flex: 1, padding: '12px 18px',
              background: inputBg,
              border: `1.5px solid ${inputBorder}`,
              borderRadius: '12px', fontSize: '14px',
              color: inputText, transition: 'all 0.2s',
              opacity: (!hasDocs || !hasApiKey || isGenerating) ? 0.5 : 1,
            }}
            onFocus={e => e.target.style.borderColor = 'var(--primary-400)'}
            onBlur={e => e.target.style.borderColor = inputBorder}
          />
          <button
            type="submit"
            disabled={!input.trim() || isGenerating || !hasDocs || !hasApiKey}
            style={{
              padding: '12px 18px',
              background: 'var(--primary-500)',
              border: 'none', borderRadius: '12px',
              color: 'var(--on-accent)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all 0.2s', flexShrink: 0,
              opacity: (!input.trim() || isGenerating || !hasDocs || !hasApiKey) ? 0.5 : 1,
              boxShadow: '0 4px 12px rgba(106,168,176,0.35)',
            }}
          >
            <Send size={16} />
          </button>
        </form>
      </div>

      <style>{`
        @keyframes bounce-dots {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
          40%           { transform: scale(1);   opacity: 1; }
        }
        .msg-bubble .copy-msg-btn { opacity: 0; }
        .msg-bubble:hover .copy-msg-btn,
        .msg-bubble .copy-msg-btn:focus-visible {
          opacity: 1;
        }

        /* A markdown "loose list" (blank line between bullets in the raw
           source — common in model output) wraps each item's text in its
           own <p>, stacking a full paragraph margin on top of the <li>'s
           own margin on every single bullet. This was the actual source of
           "far too loose" bullet spacing, not the <li> margin itself — the
           <li> margin alone is already enough breathing room. */
        .msg-markdown li > p { margin: 0 !important; }

        /* Sub-bullets: each nesting level was stacking its own full list +
           item margin on top of the level above it, so spacing ballooned
           with depth. Tighter, fixed spacing regardless of depth instead. */
        .msg-markdown li ul,
        .msg-markdown li ol {
          margin: 0.3rem 0 !important;
        }
        .msg-markdown li li { margin-bottom: 0.25rem !important; }

        /* No stray gap at the very top/bottom of a response — the bubble's
           own padding already provides that. */
        .msg-markdown > *:first-child { margin-top: 0 !important; }
        .msg-markdown > *:last-child { margin-bottom: 0 !important; }
      `}</style>
    </div>
  );
}
