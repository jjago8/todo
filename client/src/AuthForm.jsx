import { useState } from 'react';

export default function AuthForm({ onSubmit }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isRegister = mode === 'register';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSubmit(mode, username.trim(), password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setPassword('');
  };

  return (
    <div className="app auth">
      <h1>할 일</h1>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={!isRegister} className={!isRegister ? 'on' : ''} onClick={() => switchMode('login')}>
          로그인
        </button>
        <button type="button" role="tab" aria-selected={isRegister} className={isRegister ? 'on' : ''} onClick={() => switchMode('register')}>
          회원가입
        </button>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <label>
          아이디
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            maxLength={20}
            required
          />
        </label>
        <label>
          비밀번호
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {isRegister && (
          <p className="muted">아이디는 2~20자(한글·영문·숫자·_), 비밀번호는 8자 이상입니다. 가입하면 같은 이름의 담당자가 만들어집니다.</p>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="primary" disabled={busy || !username.trim() || !password}>
          {isRegister ? '가입하고 시작하기' : '로그인'}
        </button>
      </form>
    </div>
  );
}
