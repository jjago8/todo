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

  // 가입 직후 이메일 확인이 필요하면 안내 문구를 돌려준다.
  const authenticate = async (mode, email, password) => {
    if (mode === 'register') {
      const result = await api.register(email, password);
      if (result.confirmEmail) return { notice: result.message };
      setMe(result);
      return {};
    }
    setMe(await api.login(email, password));
    return {};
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
  return <Board me={me} onLogout={logout} />;
}
