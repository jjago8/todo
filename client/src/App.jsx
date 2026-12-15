import { useEffect, useState } from 'react';
import { api, onUnauthorized } from './api.js';
import AuthForm from './AuthForm.jsx';
import Board from './Board.jsx';

export default function App() {
  // undefined: 확인 중 / null: 로그아웃 상태 / 객체: 로그인한 사용자
  const [me, setMe] = useState(undefined);

  useEffect(() => {
    onUnauthorized(() => setMe(null));
    api.me().then(setMe, () => setMe(null));
  }, []);

  const authenticate = async (mode, username, password) => {
    const user = mode === 'register' ? await api.register(username, password) : await api.login(username, password);
    setMe(user);
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setMe(null);
    }
  };

  if (me === undefined) return null;
  if (me === null) return <AuthForm onSubmit={authenticate} />;
  return <Board me={me} onLogout={logout} onMeChange={setMe} />;
}
