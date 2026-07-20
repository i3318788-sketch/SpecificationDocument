import { describe, it, expect } from 'vitest';
import { buildApiHistory, scopeHistoryToDocument, deriveChatTitle } from './ragEngine';

const user = (text) => ({ sender: 'user', text });
const ai = (text) => ({ sender: 'ai', text });
const failedAi = (retryQuery) => ({ sender: 'ai', text: '', failed: { message: 'boom' }, retryQuery });
const retryingAi = () => ({ sender: 'ai', text: '', retrying: { attempt: 1, maxAttempts: 4 } });
const aiWithSources = (text, docIds) => ({ sender: 'ai', text, sources: docIds.map((docId) => ({ docId })) });

describe('buildApiHistory', () => {
  it('returns an empty array for empty history', () => {
    expect(buildApiHistory([])).toEqual([]);
  });

  it('returns an empty array for non-array input', () => {
    expect(buildApiHistory(null)).toEqual([]);
    expect(buildApiHistory(undefined)).toEqual([]);
  });

  it('drops a leading model message so history starts with user', () => {
    const messages = [
      ai('Welcome! How can I help?'),
      user('What concrete grade is used?'),
      ai('Grade C30/37.'),
    ];
    const history = buildApiHistory(messages);
    expect(history[0].role).toBe('user');
    expect(history).toEqual([
      { role: 'user', parts: [{ text: 'What concrete grade is used?' }] },
      { role: 'model', parts: [{ text: 'Grade C30/37.' }] },
    ]);
  });

  it('collapses consecutive model messages to keep strict alternation', () => {
    const messages = [
      user('q1'),
      ai('a1'),
      ai('a1-duplicate-glitch'),
      user('q2'),
      ai('a2'),
    ];
    const history = buildApiHistory(messages);
    const roles = history.map((h) => h.role);
    expect(roles).toEqual(['user', 'model', 'user', 'model']);
    // The duplicate model message must not have replaced the real one.
    expect(history[1].parts[0].text).toBe('a1');
  });

  it('collapses consecutive user messages to keep strict alternation', () => {
    const messages = [user('q1'), user('q2'), ai('a2')];
    const history = buildApiHistory(messages);
    const roles = history.map((h) => h.role);
    expect(roles.every((r, i) => (i === 0 ? r === 'user' : r !== roles[i - 1]))).toBe(true);
  });

  it('excludes a failed message and does not let it break alternation', () => {
    const messages = [
      user('q1'),
      failedAi('q1'),
      user('q2'),
      ai('a2'),
    ];
    const history = buildApiHistory(messages);
    // The failed placeholder must never appear...
    expect(history.some((h) => h.parts[0].text === '')).toBe(false);
    // ...and the result must still be valid: starts with user, alternates.
    expect(history[0].role).toBe('user');
    for (let i = 1; i < history.length; i++) {
      expect(history[i].role).not.toBe(history[i - 1].role);
    }
  });

  it('excludes a retrying (in-flight) message, keeping the real turns around it', () => {
    const messages = [user('q1'), ai('a1'), user('q2'), retryingAi()];
    const history = buildApiHistory(messages);
    // The in-flight placeholder itself must never appear...
    expect(history.some((h) => h.parts[0].text === '')).toBe(false);
    // ...but q2 is a real, non-empty user turn and "user, model, user" is
    // still valid strict alternation, so it's correctly kept.
    expect(history).toEqual([
      { role: 'user', parts: [{ text: 'q1' }] },
      { role: 'model', parts: [{ text: 'a1' }] },
      { role: 'user', parts: [{ text: 'q2' }] },
    ]);
  });

  it('excludes messages with a sender other than user/ai (e.g. system/welcome)', () => {
    const messages = [
      { sender: 'system', text: 'Welcome to SpecBot!' },
      user('q1'),
      ai('a1'),
    ];
    const history = buildApiHistory(messages);
    expect(history[0]).toEqual({ role: 'user', parts: [{ text: 'q1' }] });
  });

  it('caps to the most recent maxTurns eligible messages', () => {
    const messages = [];
    for (let i = 0; i < 10; i++) {
      messages.push(user(`q${i}`));
      messages.push(ai(`a${i}`));
    }
    const history = buildApiHistory(messages, { maxTurns: 4 });
    expect(history).toHaveLength(4);
    expect(history[0]).toEqual({ role: 'user', parts: [{ text: 'q8' }] });
    expect(history[3]).toEqual({ role: 'model', parts: [{ text: 'a9' }] });
  });

  it('never produces a history whose first entry has role "model"', () => {
    // Regression case for the exact bug report: enough successful turns
    // that a naive slice(-6) on the raw array would cut off mid-pair.
    const messages = [];
    for (let i = 0; i < 4; i++) {
      messages.push(user(`q${i}`));
      messages.push(ai(`a${i}`));
    }
    messages.push(user('q4')); // 9 raw messages total, odd count
    const history = buildApiHistory(messages);
    if (history.length > 0) {
      expect(history[0].role).toBe('user');
    }
  });
});

describe('scopeHistoryToDocument', () => {
  it('returns messages unchanged when there is no active document', () => {
    const messages = [user('q1'), aiWithSources('a1', ['docA'])];
    expect(scopeHistoryToDocument(messages, null)).toEqual(messages);
    expect(scopeHistoryToDocument(messages, '')).toEqual(messages);
  });

  it('returns an empty array for non-array input', () => {
    expect(scopeHistoryToDocument(null, 'docA')).toEqual([]);
    expect(scopeHistoryToDocument(undefined, 'docA')).toEqual([]);
  });

  it('keeps an exchange whose AI answer is entirely from the active document', () => {
    const messages = [user('q1'), aiWithSources('a1', ['docA', 'docA'])];
    expect(scopeHistoryToDocument(messages, 'docA')).toEqual(messages);
  });

  it('keeps an exchange with no sources (e.g. a "not found" answer) regardless of active doc', () => {
    const messages = [user('q1'), aiWithSources('a1', [])];
    expect(scopeHistoryToDocument(messages, 'docA')).toEqual(messages);
  });

  // Regression test for the exact reported bug: a prior exchange about a
  // DIFFERENT document must be dropped as a whole pair — not just the AI
  // reply — otherwise the orphaned question text alone (e.g. "What is this
  // Python lab assignment about?") leaks the other document's topic into
  // the model's context even with its answer removed.
  it('drops BOTH the question and the answer when the answer is from a different document', () => {
    const q1 = user('What is this Python lab assignment about?');
    const a1 = aiWithSources('It is a CS101 assignment on functions.', ['docB']);
    const q2 = user('What standards are cited in this document?');
    const a2 = aiWithSources('ASTM C150 and ACI 318.', ['docA']);
    const result = scopeHistoryToDocument([q1, a1, q2, a2], 'docA');
    expect(result).toEqual([q2, a2]);
    // Explicitly confirm the orphaned question text is gone, not just the answer.
    expect(result.some((m) => m.text.includes('Python'))).toBe(false);
  });

  it('drops a mixed-source exchange (partially from another document)', () => {
    const messages = [user('q1'), aiWithSources('a1', ['docA', 'docB'])];
    expect(scopeHistoryToDocument(messages, 'docA')).toEqual([]);
  });

  it('preserves order across multiple exchanges, keeping only in-scope pairs', () => {
    const q1 = user('q1'); const a1 = aiWithSources('a1', ['docA']);
    const q2 = user('q2'); const a2 = aiWithSources('a2', ['docB']);
    const q3 = user('q3'); const a3 = aiWithSources('a3', ['docA']);
    const result = scopeHistoryToDocument([q1, a1, q2, a2, q3, a3], 'docA');
    expect(result).toEqual([q1, a1, q3, a3]);
  });

  it('scope-checks a lone AI message with no preceding user turn on its own', () => {
    const strayAi = aiWithSources('stray', ['docB']);
    expect(scopeHistoryToDocument([strayAi], 'docA')).toEqual([]);
    const okStrayAi = aiWithSources('stray', ['docA']);
    expect(scopeHistoryToDocument([okStrayAi], 'docA')).toEqual([okStrayAi]);
  });
});

describe('deriveChatTitle', () => {
  it('returns "New Chat" for an empty or non-array message list', () => {
    expect(deriveChatTitle([])).toBe('New Chat');
    expect(deriveChatTitle(null)).toBe('New Chat');
    expect(deriveChatTitle(undefined)).toBe('New Chat');
  });

  it('returns "New Chat" when there is no user message yet', () => {
    expect(deriveChatTitle([ai('hello there')])).toBe('New Chat');
  });

  it('uses the first user message verbatim when short enough', () => {
    expect(deriveChatTitle([user('What concrete grade is used?')])).toBe('What concrete grade is used?');
  });

  it('truncates long questions to maxLen with an ellipsis', () => {
    const long = 'What is the minimum compressive strength required for foundation concrete';
    const title = deriveChatTitle([user(long)]);
    expect(title.length).toBeLessThanOrEqual(31); // 30 chars + ellipsis
    expect(title.endsWith('…')).toBe(true);
    expect(long.startsWith(title.slice(0, -1))).toBe(true);
  });

  it('collapses internal whitespace/newlines before truncating', () => {
    expect(deriveChatTitle([user('hello   \n\n  world')])).toBe('hello world');
  });

  it('ignores a leading AI message and uses the first real user message', () => {
    const messages = [ai('Welcome!'), user('What is the roof pitch?')];
    expect(deriveChatTitle(messages)).toBe('What is the roof pitch?');
  });

  it('skips a user message that is empty/whitespace-only', () => {
    const messages = [user('   '), user('Real question here')];
    expect(deriveChatTitle(messages)).toBe('Real question here');
  });
});
