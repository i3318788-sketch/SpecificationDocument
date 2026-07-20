import React, { useState, useMemo, useEffect, useRef, memo } from 'react';
import { Search, FileText, X, ChevronUp, ChevronDown } from 'lucide-react';

const escapeHtml = (unsafe) => {
  if (!unsafe) return '';
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

// Case-insensitive substring match offsets against the raw (unescaped) text.
const findMatches = (text, query) => {
  if (!text || !query) return [];
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const matches = [];
  let from = 0;
  while (from <= lowerText.length) {
    const idx = lowerText.indexOf(lowerQuery, from);
    if (idx === -1) break;
    matches.push({ start: idx, end: idx + lowerQuery.length });
    from = idx + lowerQuery.length;
  }
  return matches;
};

// Rebuilds the escaped/line-broken HTML, wrapping each match in a <mark>
// tagged with its index so the active one can be found and scrolled to.
const buildHighlightedHtml = (text, matches, activeIndex) => {
  const escapeSegment = (s) => escapeHtml(s).replace(/\n/g, '<br />');
  if (matches.length === 0) return escapeSegment(text);
  let html = '';
  let cursor = 0;
  matches.forEach((m, i) => {
    html += escapeSegment(text.slice(cursor, m.start));
    const isActive = i === activeIndex;
    html += `<mark data-match-index="${i}" class="${isActive ? 'doc-search-match-active' : 'doc-search-match'}">${escapeSegment(text.slice(m.start, m.end))}</mark>`;
    cursor = m.end;
  });
  html += escapeSegment(text.slice(cursor));
  return html;
};

// Its only prop is `document`, which is referentially stable while chat
// activity happens elsewhere (documents/activeDocId untouched) — memoizing
// fixes a confirmed sibling-cascade: measured 5 re-renders of this whole
// component during a chat streaming response that never touched its data.
const DocViewer = memo(function DocViewer({ document }) {
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const contentRef = useRef(null);
  const inputRef = useRef(null);

  // Debounce ~200ms so we're not re-scanning the whole document on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(rawQuery), 200);
    return () => clearTimeout(t);
  }, [rawQuery]);

  const matches = useMemo(() => {
    if (!document || !debouncedQuery.trim()) return [];
    return findMatches(document.text, debouncedQuery.trim());
  }, [document, debouncedQuery]);

  // A new search (or a document switch) always starts at the first match.
  useEffect(() => {
    setCurrentMatchIndex(0);
  }, [debouncedQuery, document?.id]);

  const highlightedContent = useMemo(() => {
    if (!document) return '';
    return buildHighlightedHtml(document.text, matches, matches.length > 0 ? currentMatchIndex : -1);
  }, [document, matches, currentMatchIndex]);

  // Scroll the active match into view whenever it changes.
  useEffect(() => {
    if (matches.length === 0 || !contentRef.current) return;
    const el = contentRef.current.querySelector(`[data-match-index="${currentMatchIndex}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [currentMatchIndex, matches, highlightedContent]);

  const goToMatch = (direction) => {
    if (matches.length === 0) return;
    setCurrentMatchIndex((prev) => {
      const next = prev + direction;
      if (next < 0) return matches.length - 1;
      if (next >= matches.length) return 0;
      return next;
    });
  };

  const handleClear = () => {
    setRawQuery('');
    setDebouncedQuery('');
    setCurrentMatchIndex(0);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      goToMatch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      handleClear();
    }
  };

  if (!document) {
    return (
      <div style={{
        flex: 1, height: '100%', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', textAlign: 'center',
        padding: '40px', background: 'var(--gray-50)',
      }}>
        <div style={{
          width: '64px', height: '64px', borderRadius: '16px',
          background: 'var(--primary-100)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          marginBottom: '16px',
        }}>
          <FileText size={28} color="var(--primary-400)" />
        </div>
        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '18px', color: 'var(--primary-900)', marginBottom: '8px' }}>
          No Document Selected
        </h2>
        <p style={{ fontSize: '13px', color: 'var(--gray-500)', maxWidth: '280px', lineHeight: 1.7 }}>
          Upload a specification file to view its contents here.
        </p>
      </div>
    );
  }

  const panelBg = 'var(--gray-50)';
  const headerBg = 'var(--white)';
  const border = 'var(--gray-200)';
  const contentBg = 'var(--white)';
  const contentText = 'var(--gray-700)';
  const searchBg = 'var(--gray-50)';
  const inputText = 'var(--gray-800)';
  const hasQuery = rawQuery.trim().length > 0;
  const hasSettled = debouncedQuery.trim() === rawQuery.trim();

  return (
    <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', background: panelBg, overflow: 'hidden' }}>

      {/* Header */}
      <div style={{
        padding: '12px 16px', background: headerBg,
        borderBottom: `1px solid ${border}`,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
        boxShadow: 'var(--shadow-xs)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden', flex: 1 }}>
          <div style={{
            width: '32px', height: '32px', borderRadius: '8px',
            background: 'var(--primary-100)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <FileText size={16} color="var(--primary-600)" />
          </div>
          <div style={{ overflow: 'hidden' }}>
            <h2 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--primary-900)', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={document.name}>
              {document.name}
            </h2>
            <p style={{ fontSize: '10px', color: 'var(--gray-400)', margin: 0 }}>
              {(document.text.length / 1000).toFixed(1)}k chars · {document.chunksCount} indexed chunks
            </p>
          </div>
        </div>

        {/* Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <div style={{ position: 'relative' }}>
            <Search size={13} color="var(--gray-400)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              ref={inputRef}
              type="text"
              value={rawQuery}
              onChange={e => setRawQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search text..."
              style={{
                width: '180px', paddingLeft: '30px', paddingRight: hasQuery ? '28px' : '10px',
                paddingTop: '7px', paddingBottom: '7px',
                background: searchBg, border: `1.5px solid ${border}`,
                borderRadius: '8px', fontSize: '12px', color: inputText,
                transition: 'all 0.2s',
              }}
              onFocus={e => e.target.style.borderColor = 'var(--primary-400)'}
              onBlur={e => e.target.style.borderColor = border}
            />
            {hasQuery && (
              <button
                onClick={handleClear}
                title="Clear search"
                style={{
                  position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)',
                  padding: '3px', borderRadius: '5px', background: 'none', border: 'none',
                  cursor: 'pointer', color: 'var(--gray-400)', display: 'flex',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {hasQuery && hasSettled && (
            <>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--gray-500)', minWidth: '46px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                {matches.length > 0 ? `${currentMatchIndex + 1} of ${matches.length}` : 'No matches'}
              </span>
              <button
                onClick={() => goToMatch(-1)}
                disabled={matches.length === 0}
                title="Previous match"
                style={{
                  width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '6px', background: searchBg, border: `1.5px solid ${border}`,
                  cursor: matches.length === 0 ? 'not-allowed' : 'pointer', color: inputText,
                  opacity: matches.length === 0 ? 0.4 : 1,
                }}
              >
                <ChevronUp size={13} />
              </button>
              <button
                onClick={() => goToMatch(1)}
                disabled={matches.length === 0}
                title="Next match"
                style={{
                  width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '6px', background: searchBg, border: `1.5px solid ${border}`,
                  cursor: matches.length === 0 ? 'not-allowed' : 'pointer', color: inputText,
                  opacity: matches.length === 0 ? 0.4 : 1,
                }}
              >
                <ChevronDown size={13} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Document Content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
        <div
          ref={contentRef}
          style={{
            maxWidth: '800px', margin: '0 auto',
            background: contentBg, border: `1px solid ${border}`,
            borderRadius: '16px', padding: '32px',
            boxShadow: 'var(--shadow-sm)',
            fontFamily: 'var(--font-body)',
            fontSize: '13px', lineHeight: 1.9,
            color: contentText,
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}
          dangerouslySetInnerHTML={{ __html: highlightedContent }}
        />
      </div>

      <style>{`
        mark.doc-search-match {
          background: var(--primary-200);
          color: inherit;
          border-radius: 2px;
          padding: 0 1px;
        }
        mark.doc-search-match-active {
          background: var(--primary-500);
          color: var(--on-accent);
          border-radius: 2px;
          padding: 0 1px;
          box-shadow: 0 0 0 1.5px var(--primary-600);
        }
      `}</style>
    </div>
  );
});

export default DocViewer;
