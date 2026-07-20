import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Building2, Mail, Lock, User, Eye, EyeOff, ArrowRight, CheckCircle, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const { login, signup } = useAuth();
  const [tab, setTab] = useState('login'); // 'login' | 'signup'
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (field) => (e) => {
    setForm(p => ({ ...p, [field]: e.target.value }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (tab === 'signup') {
      if (!form.name.trim()) { setError('Please enter your full name.'); setLoading(false); return; }
      if (form.password.length < 6) { setError('Password must be at least 6 characters.'); setLoading(false); return; }
      if (form.password !== form.confirm) { setError('Passwords do not match.'); setLoading(false); return; }
      const result = signup(form.name.trim(), form.email.trim(), form.password);
      // No explicit navigation needed on success: isAuthenticated flips to
      // true and the app router swaps straight to the workspace.
      if (!result.success) {
        setError(result.error);
      }
    } else {
      const result = login(form.email.trim(), form.password);
      if (!result.success) {
        setError(result.error);
      }
    }
    setLoading(false);
  };

  const switchTab = (t) => {
    setTab(t);
    setError('');
    setForm({ name: '', email: '', password: '', confirm: '' });
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--grad-blue-soft)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '24px', position: 'relative', overflow: 'hidden',
      transition: 'background 0.3s ease',
    }}>
      {/* Background decorations */}
      <div style={{ position: 'absolute', top: '-100px', right: '-100px', width: '400px', height: '400px', borderRadius: '50%', background: 'rgba(106,168,176,0.1)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', bottom: '-150px', left: '-150px', width: '500px', height: '500px', borderRadius: '50%', background: 'rgba(106,168,176,0.06)', pointerEvents: 'none' }} />

      <div style={{ width: '100%', maxWidth: '480px', position: 'relative', zIndex: 1 }}>

        {/* Card */}
        <div style={{
          background: 'var(--white)',
          borderRadius: '24px',
          padding: '40px',
          boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
          border: '1px solid var(--gray-200)',
          transition: 'all 0.3s ease',
        }}>
          {/* Logo */}
          <div style={{ textAlign: 'center', marginBottom: '32px' }}>
            <div style={{
              width: '60px', height: '60px', borderRadius: '16px',
              background: 'var(--primary-500)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 16px',
              boxShadow: '0 8px 24px rgba(106,168,176,0.4)',
            }}>
              <Building2 size={28} color="var(--on-accent)" />
            </div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '26px', fontWeight: 800, color: 'var(--primary-900)', marginBottom: '4px' }}>
              SpecBot AI
            </h1>
            <p style={{ fontSize: '14px', color: 'var(--gray-500)' }}>
              {tab === 'login' ? 'Welcome back. Sign in to your SpecBot workspace.' : 'Create your account to start scanning building specs.'}
            </p>
          </div>

          {/* Tab Toggle */}
          <div style={{
            display: 'flex', background: 'var(--gray-100)',
            borderRadius: '12px', padding: '4px', marginBottom: '28px',
          }}>
            {['login', 'signup'].map(t => (
              <button
                key={t}
                onClick={() => switchTab(t)}
                style={{
                  flex: 1, padding: '10px', borderRadius: '9px',
                  border: 'none', cursor: 'pointer',
                  fontSize: '14px', fontWeight: 600,
                  transition: 'all 0.25s',
                  background: tab === t ? 'var(--white)' : 'transparent',
                  color: tab === t ? 'var(--primary-700)' : 'var(--gray-500)',
                  boxShadow: tab === t ? '0 2px 8px rgba(0,0,0,0.1)' : 'none',
                  textTransform: 'capitalize',
                }}
              >
                {t === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            ))}
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            
            {tab === 'signup' && (
              <div>
                <label className="form-label">Full Name</label>
                <div style={{ position: 'relative' }}>
                  <User size={16} color="var(--gray-400)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                  <input
                    id="signup-name"
                    className="form-input"
                    placeholder="Your full name"
                    value={form.name}
                    onChange={handleChange('name')}
                    style={{ paddingLeft: '42px' }}
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label className="form-label">Email Address</label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} color="var(--gray-400)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  id="auth-email"
                  className="form-input"
                  type="email"
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={handleChange('email')}
                  style={{ paddingLeft: '42px' }}
                  required
                />
              </div>
            </div>

            <div>
              <label className="form-label">Password</label>
              <div style={{ position: 'relative' }}>
                <Lock size={16} color="var(--gray-400)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  id="auth-password"
                  className="form-input"
                  type={showPw ? 'text' : 'password'}
                  placeholder={tab === 'signup' ? 'Min. 6 characters' : 'Enter password'}
                  value={form.password}
                  onChange={handleChange('password')}
                  style={{ paddingLeft: '42px', paddingRight: '44px' }}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gray-400)', display: 'flex' }}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {tab === 'signup' && (
              <div>
                <label className="form-label">Confirm Password</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} color="var(--gray-400)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                  <input
                    id="signup-confirm"
                    className="form-input"
                    type={showPw ? 'text' : 'password'}
                    placeholder="Repeat your password"
                    value={form.confirm}
                    onChange={handleChange('confirm')}
                    style={{ paddingLeft: '42px' }}
                    required
                  />
                </div>
              </div>
            )}

            {/* Error */}
            {error && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                background: 'var(--error-light)', border: '1px solid var(--error)',
                borderRadius: '10px', padding: '12px 16px',
              }}>
                <AlertCircle size={16} color="var(--error)" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '13px', color: 'var(--error)', fontWeight: 500 }}>{error}</span>
              </div>
            )}

            {tab === 'login' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary-600)', fontSize: '13px', fontWeight: 500 }}>
                  Forgot password?
                </button>
              </div>
            )}

            <button
              id="auth-submit"
              type="submit"
              disabled={loading}
              style={{
                width: '100%', padding: '14px',
                background: 'var(--primary-500)',
                border: 'none', borderRadius: '12px',
                color: 'var(--on-accent)', fontSize: '15px', fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.7 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                transition: 'all 0.3s',
                boxShadow: '0 4px 16px rgba(106,168,176,0.35)',
              }}
              onMouseEnter={e => !loading && (e.currentTarget.style.boxShadow = '0 8px 24px rgba(106,168,176,0.45)')}
              onMouseLeave={e => e.currentTarget.style.boxShadow = '0 4px 16px rgba(106,168,176,0.35)'}
            >
              {loading ? 'Processing...' : tab === 'login' ? 'Sign In' : 'Create Account'}
              {!loading && <ArrowRight size={16} />}
            </button>
          </form>

          {/* Benefits reminder */}
          {tab === 'signup' && (
            <div style={{ marginTop: '24px', paddingTop: '24px', borderTop: '1px solid var(--gray-100)' }}>
              <p style={{ fontSize: '12px', color: 'var(--gray-400)', textAlign: 'center', marginBottom: '12px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                What you get
              </p>
              {[
                'Access to AI Specification Analyzer',
                'Document upload & analysis tools',
                'Secure cloud storage for your specs',
              ].map(benefit => (
                <div key={benefit} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <CheckCircle size={14} color="var(--success)" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: '13px', color: 'var(--gray-600)' }}>{benefit}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <p style={{ textAlign: 'center', marginTop: '20px', fontSize: '12px', color: 'var(--gray-500)' }}>
          © {new Date().getFullYear()} Al-Jaber Building LLC · All rights reserved
        </p>
      </div>
    </div>
  );
}
